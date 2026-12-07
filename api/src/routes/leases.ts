import { Router } from "express";
import type { PoolClient } from "pg";
import { pool } from "../db";
import { requireAuth } from "../auth/requireAuth";
import { requireRole } from "../auth/requireRole";
import { PROPERTY_SCOPE, scopeParams } from "../auth/scope";
import type { AuthUser } from "../auth/jwt";
import { validateId } from "../middleware/validateId";
import {
  HttpError,
  amount,
  audit,
  date,
  id,
  inTransaction,
  integer,
  notFound,
  optionalText,
  pgCode,
  readBody,
} from "./helpers";

// Baux (J3, P2).
// - Lectures sur la vue leases_with_status (EXPIRED calculé à la lecture, PR #12).
// - Personnel : bail visible si son bien passe PROPERTY_SCOPE ($1 = id, $2 = rôle).
//   Locataire (choix A) : bail visible si l.tenant_id = $1, tous ses baux, historique compris.
// - Toute action sur un bail écrit audit_logs dans la même transaction.
export const leasesRouter = Router();

// Un id d'URL mal formé : 404 avant toute requête SQL (PR #15).
leasesRouter.param("id", validateId);

// Écritures sur les baux : ADMIN seulement (doc du J1). Le MANAGER garde la lecture.
const adminOnly = requireRole("ADMIN");
const everyone = requireRole("ADMIN", "MANAGER", "TENANT");

// Personnel par le bien, locataire par son bail. Une seule condition pour les trois rôles.
const LEASE_SCOPE = `(${PROPERTY_SCOPE} OR ($2 = 'TENANT' AND l.tenant_id = $1))`;

// Dates en texte AAAA-MM-JJ : sinon pg les transforme en Date JavaScript à minuit heure locale,
// et le JSON peut afficher la veille. Montant en nombre : pg renvoie numeric sous forme de texte.
const LEASE_SELECT = `
  SELECT l.id, l.status,
         l.start_date::text AS start_date, l.end_date::text AS end_date,
         l.monthly_rent::float8 AS monthly_rent, l.due_day, l.grace_days, l.notes, l.created_at,
         u.id AS unit_id, u.label AS unit_label,
         p.id AS property_id, p.name AS property_name,
         t.id AS tenant_id, t.full_name AS tenant_name, t.email AS tenant_email
    FROM leases_with_status l
    JOIN units u ON u.id = l.unit_id
    JOIN properties p ON p.id = u.property_id
    JOIN users t ON t.id = l.tenant_id`;

async function findLease(user: AuthUser, leaseId: string) {
  const { rows } = await pool.query(`${LEASE_SELECT} WHERE ${LEASE_SCOPE} AND l.id = $3`, [
    ...scopeParams(user),
    leaseId,
  ]);
  if (!rows[0]) throw notFound("Bail");
  return rows[0];
}

// GET /api/leases : les baux visibles. Le locataire reçoit tous les siens (page « mon bail »).
leasesRouter.get("/api/leases", requireAuth, everyone, async (req, res) => {
  const { rows } = await pool.query(
    `${LEASE_SELECT} WHERE ${LEASE_SCOPE} ORDER BY l.start_date DESC, p.name, u.label`,
    scopeParams(req.user!),
  );
  res.json({ leases: rows });
});

// GET /api/leases/:id
leasesRouter.get("/api/leases/:id", requireAuth, everyone, async (req, res) => {
  res.json({ lease: await findLease(req.user!, req.params.id as string) });
});

// POST /api/leases  { unit_id, tenant_id, start_date, end_date, monthly_rent, due_day, grace_days?, notes? }
// Créé en PENDING (« créé, pas encore confirmé »). INSERT ... SELECT : le logement doit être dans un bien
// de l'appelant et tenant_id doit être un locataire actif, sinon 404 et rien n'est créé.
leasesRouter.post("/api/leases", requireAuth, adminOnly, async (req, res) => {
  const body = readBody(req);
  const unitId = id(body, "unit_id", "Logement");
  const tenantId = id(body, "tenant_id", "Locataire");
  const startDate = date(body, "start_date");
  const endDate = date(body, "end_date");
  if (endDate <= startDate) {
    throw new HttpError(400, "VALIDATION_ERROR", "end_date doit être après start_date");
  }
  const monthlyRent = amount(body, "monthly_rent");
  const dueDay = integer(body, "due_day", 1, 28);
  const graceDays = body.grace_days === undefined ? 5 : integer(body, "grace_days", 0, 60);
  const notes = optionalText(body, "notes");

  const leaseId = await inTransaction(async (client) => {
    // Types donnés ($5::date…) : dans un INSERT ... SELECT, PostgreSQL ne les déduit pas des colonnes.
    const { rows } = await client.query(
      `INSERT INTO leases (unit_id, tenant_id, start_date, end_date, monthly_rent, due_day, grace_days, notes)
       SELECT u.id, t.id, $5::date, $6::date, $7::numeric, $8::smallint, $9::smallint, $10::text
         FROM units u
         JOIN properties p ON p.id = u.property_id,
              users t
        WHERE ${PROPERTY_SCOPE} AND u.id = $3
          AND t.id = $4 AND t.role = 'TENANT' AND t.is_active
       RETURNING id`,
      [...scopeParams(req.user!), unitId, tenantId, startDate, endDate, monthlyRent, dueDay, graceDays, notes],
    );
    if (!rows[0]) throw notFound("Logement ou locataire");
    await audit(client, req.user!.id, "LEASE", rows[0].id, "CREATE", {
      unit_id: unitId,
      tenant_id: tenantId,
      start_date: startDate,
      end_date: endDate,
      monthly_rent: monthlyRent,
    });
    return rows[0].id as string;
  });
  res.status(201).json({ lease: await findLease(req.user!, leaseId) });
});

// Verrouille le bail (FOR UPDATE) pour une action, avec le même filtre que les lectures du personnel.
// « ended » : la date de fin est passée (le bail s'affiche EXPIRED dans la vue).
async function lockLease(client: PoolClient, user: AuthUser, leaseId: string) {
  const { rows } = await client.query(
    `SELECT l.id, l.unit_id, l.status, l.end_date < CURRENT_DATE AS ended
       FROM leases l
       JOIN units u ON u.id = l.unit_id
       JOIN properties p ON p.id = u.property_id
      WHERE ${PROPERTY_SCOPE} AND l.id = $3
      FOR UPDATE OF l`,
    [...scopeParams(user), leaseId],
  );
  if (!rows[0]) throw notFound("Bail");
  return rows[0] as { id: string; unit_id: string; status: string; ended: boolean };
}

const conflict = (message: string) => new HttpError(409, "CONFLICT", message);

// POST /api/leases/:id/activate : PENDING → ACTIVE (action manuelle d'ADMIN ou MANAGER).
// Dans une transaction : l'ancien bail ACTIVE du logement dont la date de fin est passée devient EXPIRED
// (l'index one_active_lease_per_unit porte sur la colonne stockée), puis le nouveau devient ACTIVE.
// Un ancien bail encore en cours n'est jamais expiré à sa place : 409, il faut d'abord le résilier.
leasesRouter.post("/api/leases/:id/activate", requireAuth, adminOnly, async (req, res) => {
  const user = req.user!;
  await inTransaction(async (client) => {
    const lease = await lockLease(client, user, req.params.id as string);
    if (lease.status !== "PENDING") throw conflict("Seul un bail en attente (PENDING) peut être activé");
    if (lease.ended) throw conflict("La date de fin de ce bail est déjà passée");

    const expired = await client.query(
      `UPDATE leases SET status = 'EXPIRED'
        WHERE unit_id = $1 AND status = 'ACTIVE' AND end_date < CURRENT_DATE
        RETURNING id`,
      [lease.unit_id],
    );
    for (const old of expired.rows) {
      await audit(client, user.id, "LEASE", old.id, "EXPIRE", { replaced_by: lease.id });
    }

    try {
      await client.query("UPDATE leases SET status = 'ACTIVE' WHERE id = $1", [lease.id]);
    } catch (err) {
      if (pgCode(err) === "23505") {
        throw conflict("Ce logement a déjà un bail actif en cours : résiliez-le avant d'en activer un autre");
      }
      throw err;
    }
    await audit(client, user.id, "LEASE", lease.id, "ACTIVATE", { expired: expired.rows.map((r) => r.id) });
  });
  res.json({ lease: await findLease(user, req.params.id as string) });
});

// POST /api/leases/:id/terminate : résiliation d'un bail en attente ou en cours (ADMIN ou MANAGER).
// Un bail déjà terminé (EXPIRED, TERMINATED, ou date de fin passée) ne change plus : 409.
leasesRouter.post("/api/leases/:id/terminate", requireAuth, adminOnly, async (req, res) => {
  const user = req.user!;
  await inTransaction(async (client) => {
    const lease = await lockLease(client, user, req.params.id as string);
    const running = lease.status === "PENDING" || (lease.status === "ACTIVE" && !lease.ended);
    if (!running) throw conflict("Ce bail est déjà terminé");

    await client.query("UPDATE leases SET status = 'TERMINATED' WHERE id = $1", [lease.id]);
    await audit(client, user.id, "LEASE", lease.id, "TERMINATE", { previous_status: lease.status });
  });
  res.json({ lease: await findLease(user, req.params.id as string) });
});
