import { Router } from "express";
import { pool } from "../db";
import { requireAuth } from "../auth/requireAuth";
import { requireRole } from "../auth/requireRole";
import { PROPERTY_SCOPE, scopeParams } from "../auth/scope";
import type { AuthUser } from "../auth/jwt";
import { validateId } from "../middleware/validateId";
import { HttpError, amount, audit, date, inTransaction, notFound, optionalText, pgCode, readBody } from "./helpers";
import { TENANT_RENTS_LINK, formatDay, formatMoney, notifyLeaseTenant } from "../notifications/notify";

// Loyers et paiements (P1), sur la migration 003.
// - Statut jamais stocké (décision 3) : les lectures passent par la vue rent_periods_with_status.
// - Cloisonnement (option B) : le filtre est dans le WHERE de chaque requête. On joint
//   rent_periods → leases l → units u → properties p. Personnel : PROPERTY_SCOPE ($1 = id, $2 = rôle).
//   Locataire (choix A) : l.tenant_id = $1, tous ses baux, historique compris. Rien trouvé : 404.
// - Écritures réservées à ADMIN et MANAGER, avec une ligne audit_logs dans la même transaction.
export const rentsRouter = Router();

// Un :id d'URL mal formé : 404 avant toute requête SQL (PR #15).
rentsRouter.param("id", validateId);

const staff = requireRole("ADMIN", "MANAGER");
const everyone = requireRole("ADMIN", "MANAGER", "TENANT");

// Même condition que les baux : personnel par le bien, locataire par son bail.
const RENT_SCOPE = `(${PROPERTY_SCOPE} OR ($2 = 'TENANT' AND l.tenant_id = $1))`;

// Dates en texte AAAA-MM-JJ et montants en nombre (même raison que pour les baux :
// pg renverrait une date JavaScript, qui peut afficher la veille, et un numeric en texte).
const RENT_SELECT = `
  SELECT r.id, r.lease_id, r.status,
         r.period_month::text AS period_month, r.due_date::text AS due_date,
         r.amount_due::float8 AS amount_due, r.amount_paid::float8 AS amount_paid,
         r.note, r.created_at,
         u.id AS unit_id, u.label AS unit_label,
         p.id AS property_id, p.name AS property_name,
         t.id AS tenant_id, t.full_name AS tenant_name
    FROM rent_periods_with_status r
    JOIN leases l ON l.id = r.lease_id
    JOIN units u ON u.id = l.unit_id
    JOIN properties p ON p.id = u.property_id
    JOIN users t ON t.id = l.tenant_id`;

const STATUSES = ["UPCOMING", "DUE", "PAID", "PARTIALLY_PAID", "OVERDUE"];

const invalid = (message: string) => new HttpError(400, "VALIDATION_ERROR", message);
const conflict = (message: string) => new HttpError(409, "CONFLICT", message);

// « 2026-12-01 » → « décembre 2026 », pour les notifications.
const formatMonth = (isoDate: string) =>
  new Date(`${isoDate}T12:00:00Z`).toLocaleDateString("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });

// Montant en centimes entiers : on compare de l'argent sans erreur d'arrondi de JavaScript.
const cents = (value: number | string) => Math.round(Number(value) * 100);

async function findRentPeriod(user: AuthUser, rentPeriodId: string) {
  const { rows } = await pool.query(`${RENT_SELECT} WHERE ${RENT_SCOPE} AND r.id = $3`, [
    ...scopeParams(user),
    rentPeriodId,
  ]);
  if (!rows[0]) throw notFound("Loyer");
  return rows[0];
}

// GET /api/rent-periods?status=OVERDUE : tous les loyers visibles (tableau de bord, « mes loyers »).
// Filtre facultatif par statut calculé. Les plus récents d'abord.
rentsRouter.get("/api/rent-periods", requireAuth, everyone, async (req, res) => {
  const status = req.query.status;
  if (status !== undefined && (typeof status !== "string" || !STATUSES.includes(status))) {
    throw invalid(`status doit être l'un de : ${STATUSES.join(", ")}`);
  }
  const { rows } = await pool.query(
    `${RENT_SELECT}
      WHERE ${RENT_SCOPE} AND ($3::rent_status IS NULL OR r.status = $3::rent_status)
      ORDER BY r.period_month DESC, p.name, u.label`,
    [...scopeParams(req.user!), status ?? null],
  );
  res.json({ rent_periods: rows });
});

// GET /api/leases/:id/rent-periods : l'historique des loyers d'un bail.
// Bail invisible pour l'appelant : 404 (et pas une liste vide, qui révélerait qu'il existe).
rentsRouter.get("/api/leases/:id/rent-periods", requireAuth, everyone, async (req, res) => {
  const user = req.user!;
  const lease = await pool.query(
    `SELECT 1 FROM leases l
       JOIN units u ON u.id = l.unit_id
       JOIN properties p ON p.id = u.property_id
      WHERE ${RENT_SCOPE} AND l.id = $3`,
    [...scopeParams(user), req.params.id],
  );
  if (!lease.rows[0]) throw notFound("Bail");

  const { rows } = await pool.query(
    `${RENT_SELECT} WHERE ${RENT_SCOPE} AND r.lease_id = $3 ORDER BY r.period_month DESC`,
    [...scopeParams(user), req.params.id],
  );
  res.json({ rent_periods: rows });
});

// POST /api/leases/:id/rent-periods  { period_month: "2026-12", amount_due?, note? }
// Un mois à la fois, par ADMIN ou MANAGER (choix de Rachiid, 6 décembre 2026) : jamais de mois futur.
// due_date = jour d'échéance du bail (due_day) dans ce mois ; amount_due = loyer du bail par défaut.
rentsRouter.post("/api/leases/:id/rent-periods", requireAuth, staff, async (req, res) => {
  const user = req.user!;
  const body = readBody(req);
  if (typeof body.period_month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(body.period_month)) {
    throw invalid("period_month doit être un mois AAAA-MM");
  }
  const periodMonth = `${body.period_month}-01`;
  const amountDue = body.amount_due === undefined ? null : amount(body, "amount_due");
  const note = optionalText(body, "note");

  const rentPeriodId = await inTransaction(async (client) => {
    // 1) Le bail, avec le filtre du personnel : 404 s'il n'est pas dans un bien de l'appelant.
    //    Les autres refus (409) disent pourquoi, pour que l'écran puisse l'afficher.
    const { rows: leases } = await client.query(
      `SELECT l.status,
              $3::date < date_trunc('month', l.start_date)::date OR $3::date > l.end_date AS outside_lease,
              $3::date > date_trunc('month', CURRENT_DATE)::date AS future
         FROM leases_with_status l
         JOIN units u ON u.id = l.unit_id
         JOIN properties p ON p.id = u.property_id
        WHERE ${PROPERTY_SCOPE} AND l.id = $4`,
      [...scopeParams(user), periodMonth, req.params.id],
    );
    const lease = leases[0];
    if (!lease) throw notFound("Bail");
    if (lease.status !== "ACTIVE" && lease.status !== "EXPIRED") {
      throw conflict("Un loyer se crée seulement sur un bail activé (ACTIVE, ou EXPIRED pour un ancien mois)");
    }
    if (lease.outside_lease) throw conflict("Ce mois est en dehors des dates du bail");
    if (lease.future) throw conflict("Un loyer ne se crée pas à l'avance : au plus le mois en cours");

    // 2) INSERT ... SELECT avec le même filtre (règle du projet) : 0 ligne = 404, rien n'est écrit.
    let inserted;
    try {
      inserted = await client.query(
        `INSERT INTO rent_periods (lease_id, period_month, due_date, amount_due, note)
         SELECT l.id, $4::date, $4::date + (l.due_day - 1), COALESCE($5::numeric, l.monthly_rent), $6::text
           FROM leases l
           JOIN units u ON u.id = l.unit_id
           JOIN properties p ON p.id = u.property_id
          WHERE ${PROPERTY_SCOPE} AND l.id = $3
         RETURNING id, amount_due::float8 AS amount_due, due_date::text AS due_date`,
        [...scopeParams(user), req.params.id, periodMonth, amountDue, note],
      );
    } catch (err) {
      if (pgCode(err) === "23505") throw conflict("Le loyer de ce mois existe déjà pour ce bail");
      throw err;
    }
    const created = inserted.rows[0];
    if (!created) throw notFound("Bail");

    await audit(client, user.id, "LEASE", req.params.id as string, "RENT_PERIOD_CREATE", {
      rent_period_id: created.id,
      period_month: periodMonth,
      amount_due: created.amount_due,
    });
    // Le locataire est prévenu que le loyer du mois est à payer (notification RENT_DUE).
    await notifyLeaseTenant(client, req.params.id as string, {
      type: "RENT_DUE",
      title: "Nouveau loyer à payer",
      body: `Loyer de ${formatMonth(periodMonth)} : ${formatMoney(created.amount_due)}, à payer au plus tard le ${formatDay(created.due_date)}.`,
      link: TENANT_RENTS_LINK,
    });
    return created.id as string;
  });
  res.status(201).json({ rent_period: await findRentPeriod(user, rentPeriodId) });
});

// GET /api/rent-periods/:id : un loyer et ses paiements.
rentsRouter.get("/api/rent-periods/:id", requireAuth, everyone, async (req, res) => {
  const rentPeriod = await findRentPeriod(req.user!, req.params.id as string);
  // Le loyer vient de passer le filtre : ses paiements sont visibles par l'appelant.
  const { rows: payments } = await pool.query(
    `SELECT id, rent_period_id, amount::float8 AS amount, paid_on::text AS paid_on, reference, note,
            recorded_by, created_at
       FROM payments WHERE rent_period_id = $1 ORDER BY paid_on, created_at`,
    [rentPeriod.id],
  );
  res.json({ rent_period: rentPeriod, payments });
});

// PATCH /api/rent-periods/:id  { amount_due?, note? } : correction d'un loyer (ADMIN, MANAGER).
// Un loyer ne se supprime pas (pas de cascade, migration 003) : il se corrige.
rentsRouter.patch("/api/rent-periods/:id", requireAuth, staff, async (req, res) => {
  const user = req.user!;
  const body = readBody(req);
  const hasAmount = body.amount_due !== undefined;
  const hasNote = body.note !== undefined;
  if (!hasAmount && !hasNote) throw invalid("Rien à modifier : amount_due ou note");
  const amountDue = hasAmount ? amount(body, "amount_due") : null;
  const note = hasNote ? optionalText(body, "note") : null;

  await inTransaction(async (client) => {
    // UPDATE avec le filtre dans le WHERE (règle du projet) : 0 ligne = 404.
    // Le montant dû ne descend pas sous ce qui est déjà payé.
    const { rows } = await client.query(
      `UPDATE rent_periods r
          SET amount_due = COALESCE($4::numeric, r.amount_due),
              note = CASE WHEN $5::boolean THEN $6::text ELSE r.note END
         FROM leases l
         JOIN units u ON u.id = l.unit_id
         JOIN properties p ON p.id = u.property_id
        WHERE l.id = r.lease_id AND ${PROPERTY_SCOPE} AND r.id = $3
          AND COALESCE($4::numeric, r.amount_due) >= r.amount_paid
       RETURNING r.id, r.lease_id`,
      [...scopeParams(user), req.params.id, amountDue, hasNote, note],
    );
    if (!rows[0]) {
      // 0 ligne : soit le loyer n'est pas visible (404), soit le montant est trop bas (409).
      await findRentPeriodForStaff(user, req.params.id as string);
      throw conflict("Le montant dû ne peut pas être inférieur à ce qui est déjà payé");
    }
    await audit(client, user.id, "LEASE", rows[0].lease_id, "RENT_PERIOD_UPDATE", {
      rent_period_id: rows[0].id,
      ...(hasAmount ? { amount_due: amountDue } : {}),
      ...(hasNote ? { note } : {}),
    });
  });
  res.json({ rent_period: await findRentPeriod(user, req.params.id as string) });
});

// 404 si le loyer n'est pas dans un bien du personnel appelant.
async function findRentPeriodForStaff(user: AuthUser, rentPeriodId: string) {
  const { rows } = await pool.query(
    `SELECT 1 FROM rent_periods r
       JOIN leases l ON l.id = r.lease_id
       JOIN units u ON u.id = l.unit_id
       JOIN properties p ON p.id = u.property_id
      WHERE ${PROPERTY_SCOPE} AND r.id = $3`,
    [...scopeParams(user), rentPeriodId],
  );
  if (!rows[0]) throw notFound("Loyer");
}

// POST /api/rent-periods/:id/payments  { amount, paid_on, reference?, note? } (ADMIN, MANAGER)
// Dans une seule transaction :
//   1) verrouiller le loyer (SELECT ... FOR UPDATE) : deux paiements en même temps passent l'un après l'autre ;
//   2) INSERT ... SELECT du paiement avec le filtre ; recorded_by = req.user.id, jamais le corps ;
//   3) amount_paid = SUM(payments.amount) ;
//   4) une ligne audit_logs (PAYMENT).
rentsRouter.post("/api/rent-periods/:id/payments", requireAuth, staff, async (req, res) => {
  const user = req.user!;
  const body = readBody(req);
  const paymentAmount = amount(body, "amount");
  const paidOn = date(body, "paid_on");
  const reference = optionalText(body, "reference", 100);
  const note = optionalText(body, "note");

  const paymentId = await inTransaction(async (client) => {
    const { rows: locked } = await client.query(
      `SELECT r.id, r.lease_id, r.period_month::text AS period_month, r.amount_due, r.amount_paid,
              $4::date > CURRENT_DATE AS future
         FROM rent_periods r
         JOIN leases l ON l.id = r.lease_id
         JOIN units u ON u.id = l.unit_id
         JOIN properties p ON p.id = u.property_id
        WHERE ${PROPERTY_SCOPE} AND r.id = $3
        FOR UPDATE OF r`,
      [...scopeParams(user), req.params.id, paidOn],
    );
    const period = locked[0];
    if (!period) throw notFound("Loyer");
    if (period.future) throw invalid("paid_on ne peut pas être dans le futur");
    const remaining = cents(period.amount_due) - cents(period.amount_paid);
    if (cents(paymentAmount) > remaining) {
      throw conflict(`Le paiement dépasse le reste à payer (${(remaining / 100).toFixed(2)})`);
    }

    const { rows } = await client.query(
      `INSERT INTO payments (rent_period_id, amount, paid_on, reference, note, recorded_by)
       SELECT r.id, $4::numeric, $5::date, $6::text, $7::text, $1
         FROM rent_periods r
         JOIN leases l ON l.id = r.lease_id
         JOIN units u ON u.id = l.unit_id
         JOIN properties p ON p.id = u.property_id
        WHERE ${PROPERTY_SCOPE} AND r.id = $3
       RETURNING id`,
      [...scopeParams(user), req.params.id, paymentAmount, paidOn, reference, note],
    );
    if (!rows[0]) throw notFound("Loyer");

    await client.query(
      `UPDATE rent_periods
          SET amount_paid = (SELECT COALESCE(SUM(amount), 0) FROM payments WHERE rent_period_id = $1)
        WHERE id = $1`,
      [req.params.id],
    );
    await audit(client, user.id, "PAYMENT", rows[0].id, "CREATE", {
      rent_period_id: req.params.id,
      amount: paymentAmount,
      paid_on: paidOn,
    });
    // Le locataire reçoit une confirmation (notification RENT_PAID), avec le reste à payer s'il y en a un.
    const left = remaining - cents(paymentAmount);
    await notifyLeaseTenant(client, period.lease_id, {
      type: "RENT_PAID",
      title: left === 0 ? "Loyer payé" : "Paiement partiel enregistré",
      body:
        `Paiement de ${formatMoney(paymentAmount)} reçu pour le loyer de ${formatMonth(period.period_month)}.` +
        (left === 0 ? " Ce loyer est entièrement payé." : ` Reste à payer : ${formatMoney(left / 100)}.`),
      link: TENANT_RENTS_LINK,
    });
    return rows[0].id as string;
  });

  const { rows } = await pool.query(
    `SELECT id, rent_period_id, amount::float8 AS amount, paid_on::text AS paid_on, reference, note,
            recorded_by, created_at
       FROM payments WHERE id = $1`,
    [paymentId],
  );
  res.status(201).json({ payment: rows[0], rent_period: await findRentPeriod(user, req.params.id as string) });
});
