import { Router } from "express";
import type { PoolClient } from "pg";
import { pool } from "../db";
import { requireAuth } from "../auth/requireAuth";
import { requireRole } from "../auth/requireRole";
import { PROPERTY_SCOPE, scopeParams } from "../auth/scope";
import type { AuthUser } from "../auth/jwt";
import { UUID_REGEX, validateId } from "../middleware/validateId";
import { CATEGORIES, SEVERITIES, STATUSES, type Category, type Severity, type TicketStatus } from "../ai/contract";
import { assessSeverity, buildChecklist } from "../ai/client";
import { FINAL_STATUSES, allowedTransitions, findTransition } from "../tickets/ticketTransitions";
import { HttpError, id, inTransaction, notFound, optionalText, readBody, text } from "./helpers";

// Tickets de maintenance et leur cycle de vie (P1), sur la migration 004.
// - Cloisonnement (option B) : filtre dans le WHERE de chaque requête. On joint
//   tickets t → leases l → units u → properties p. Personnel : PROPERTY_SCOPE ($1 = id, $2 = rôle).
//   Locataire : l.tenant_id = $1 (tous ses baux, historique compris). Rien trouvé : 404.
// - Le locataire crée un ticket seulement sur son bail ACTIVE (vue leases_with_status).
// - Les passages de statut viennent de ticketTransitions.ts, et chacun écrit une ligne ticket_events.
// - L'IA (gravité, checklist) est appelée avant la transaction, et son échec ne bloque jamais : repli par règles.
export const ticketsRouter = Router();

// Un :id d'URL mal formé : 404 avant toute requête SQL (PR #15).
ticketsRouter.param("id", validateId);

const staff = requireRole("ADMIN", "MANAGER");
const everyone = requireRole("ADMIN", "MANAGER", "TENANT");
const tenantOnly = requireRole("TENANT");

const TICKET_SCOPE = `(${PROPERTY_SCOPE} OR ($2 = 'TENANT' AND l.tenant_id = $1))`;

// Jointures communes : du ticket jusqu'au bien, pour appliquer TICKET_SCOPE.
const TICKET_JOINS = `
    JOIN leases l ON l.id = t.lease_id
    JOIN units u ON u.id = l.unit_id
    JOIN properties p ON p.id = u.property_id`;

const TICKET_SELECT = `
  SELECT t.id, t.reference, t.status, t.severity, t.severity_rationale, t.severity_source, t.risk_signals,
         t.category, t.title, t.description, t.location, t.photo_url, t.needs_visit,
         t.technician_name, t.technician_phone, t.scheduled_for, t.created_at, t.updated_at,
         t.lease_id, t.tenant_id, tn.full_name AS tenant_name,
         u.id AS unit_id, u.label AS unit_label, p.id AS property_id, p.name AS property_name
    FROM tickets t ${TICKET_JOINS}
    JOIN users tn ON tn.id = t.tenant_id`;

const invalid = (message: string) => new HttpError(400, "VALIDATION_ERROR", message);
const conflict = (message: string) => new HttpError(409, "CONFLICT", message);

// --- Lecture du corps -------------------------------------------------------------

// Valeur obligatoire parmi une liste (catégorie, gravité, statut).
function oneOf<T extends string>(value: unknown, field: string, values: readonly T[]): T {
  if (typeof value !== "string" || !values.includes(value as T)) {
    throw invalid(`${field} doit être l'un de : ${values.join(", ")}`);
  }
  return value as T;
}

// Filtre facultatif d'une liste (?status=...) : absent = null.
function optionalFilter<T extends string>(value: unknown, field: string, values: readonly T[]): T | null {
  return value === undefined ? null : oneOf(value, field, values);
}

// Créneau : date et heure ISO 8601 avec fuseau (ex. 2026-12-09T10:00:00+01:00), pour ne pas se tromper d'heure.
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
function optionalDateTime(value: unknown, field: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || !DATE_TIME.test(value) || Number.isNaN(Date.parse(value))) {
    throw invalid(`${field} doit être une date et heure ISO avec fuseau, ex. 2026-12-09T10:00:00+01:00`);
  }
  return value;
}

// --- Accès à la base ----------------------------------------------------------------

async function findTicket(user: AuthUser, ticketId: string) {
  const { rows } = await pool.query(`${TICKET_SELECT} WHERE ${TICKET_SCOPE} AND t.id = $3`, [
    ...scopeParams(user),
    ticketId,
  ]);
  if (!rows[0]) throw notFound("Ticket");
  return rows[0];
}

// Verrouille le ticket pour la durée de la transaction (SELECT ... FOR UPDATE) :
// deux changements en même temps passent l'un après l'autre, et le second voit le nouveau statut.
async function lockTicket(client: PoolClient, user: AuthUser, ticketId: string) {
  const { rows } = await client.query(
    `SELECT t.id, t.status, t.severity, t.technician_name, t.scheduled_for
       FROM tickets t ${TICKET_JOINS}
      WHERE ${TICKET_SCOPE} AND t.id = $3
      FOR UPDATE OF t`,
    [...scopeParams(user), ticketId],
  );
  if (!rows[0]) throw notFound("Ticket");
  return rows[0] as { id: string; status: TicketStatus; severity: Severity; technician_name: string | null; scheduled_for: Date | null };
}

async function addEvent(
  client: PoolClient,
  ticketId: string,
  actorId: string,
  type: "STATUS_CHANGE" | "SEVERITY_CHANGE" | "ASSIGNMENT",
  fromStatus: TicketStatus | null,
  toStatus: TicketStatus | null,
  data: Record<string, unknown>,
) {
  await client.query(
    `INSERT INTO ticket_events (ticket_id, actor_id, type, from_status, to_status, data)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [ticketId, actorId, type, fromStatus, toStatus, JSON.stringify(data)],
  );
}

// Garde seulement les champs renseignés (pour le champ data de ticket_events).
const defined = (obj: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined && v !== null));

// --- Routes --------------------------------------------------------------------------

// GET /api/tickets?status=&severity=&category=&property_id=
// Même route pour tous : tout le parc pour l'admin, ses biens pour le gestionnaire, ses tickets pour le locataire.
ticketsRouter.get("/api/tickets", requireAuth, everyone, async (req, res) => {
  const status = optionalFilter(req.query.status, "status", STATUSES);
  const severity = optionalFilter(req.query.severity, "severity", SEVERITIES);
  const category = optionalFilter(req.query.category, "category", CATEGORIES);
  const propertyId = req.query.property_id;
  if (propertyId !== undefined && (typeof propertyId !== "string" || !UUID_REGEX.test(propertyId))) {
    throw invalid("property_id doit être un identifiant valide");
  }
  const { rows } = await pool.query(
    `${TICKET_SELECT}
      WHERE ${TICKET_SCOPE}
        AND ($3::ticket_status IS NULL OR t.status = $3::ticket_status)
        AND ($4::severity IS NULL OR t.severity = $4::severity)
        AND ($5::ticket_category IS NULL OR t.category = $5::ticket_category)
        AND ($6::uuid IS NULL OR p.id = $6::uuid)
      ORDER BY t.created_at DESC`,
    [...scopeParams(req.user!), status, severity, category, propertyId ?? null],
  );
  res.json({ tickets: rows });
});

// POST /api/tickets  { category, title, description, location?, lease_id? } (TENANT)
// lease_id est facultatif : sans lui, on prend le bail ACTIVE du locataire (le cas normal : il n'en a qu'un).
// 1) gravité (IA + règles) puis checklist, AVANT la transaction : on ne garde pas une connexion pendant 8 s ;
// 2) dans une transaction : ticket (INSERT ... SELECT sur le bail actif), checklist, événement de création.
ticketsRouter.post("/api/tickets", requireAuth, tenantOnly, async (req, res) => {
  const user = req.user!;
  const body = readBody(req);
  const category = oneOf<Category>(body.category, "category", CATEGORIES);
  const title = text(body, "title", 120);
  const description = text(body, "description", 2000);
  const location = optionalText(body, "location", 100);
  const leaseId = body.lease_id === undefined || body.lease_id === null ? null : id(body, "lease_id", "Bail");

  // Le bail : un des siens (l.tenant_id = $1), sinon 404. Pas actif : 409 avec la raison, pour l'écran.
  const { rows: leases } = await pool.query(
    `SELECT l.id, l.status FROM leases_with_status l
      WHERE l.tenant_id = $1 AND ($2::uuid IS NULL OR l.id = $2::uuid)
      ORDER BY (l.status = 'ACTIVE') DESC`,
    [user.id, leaseId],
  );
  if (leaseId && !leases[0]) throw notFound("Bail");
  const active = leases.filter((l) => l.status === "ACTIVE");
  if (active.length === 0) throw conflict("Un ticket se crée seulement sur un bail actif");
  if (active.length > 1) throw invalid("Vous avez plusieurs baux actifs : précisez lease_id");
  const lease = active[0];

  const assessment = await assessSeverity({ title, description, category, location });
  const checklist = await buildChecklist({ title, description, category, severity: assessment.severity });

  const ticketId = await inTransaction(async (client) => {
    // INSERT ... SELECT avec le filtre (règle du projet) : bail de l'appelant ET toujours actif. 0 ligne = 409.
    const { rows } = await client.query(
      `INSERT INTO tickets (unit_id, lease_id, tenant_id, category, title, description, location,
                            severity, severity_rationale, severity_source, risk_signals)
       SELECT l.unit_id, l.id, l.tenant_id, $3::ticket_category, $4::text, $5::text, $6::text,
              $7::severity, $8::text, $9::ai_source, $10::jsonb
         FROM leases_with_status l
        WHERE l.tenant_id = $1 AND l.id = $2 AND l.status = 'ACTIVE'
       RETURNING id`,
      [
        user.id,
        lease.id,
        category,
        title,
        description,
        location,
        assessment.severity,
        assessment.rationale,
        assessment.source,
        JSON.stringify(assessment.risk_signals),
      ],
    );
    if (!rows[0]) throw conflict("Un ticket se crée seulement sur un bail actif");
    const newId = rows[0].id as string;

    await client.query(
      `INSERT INTO ticket_checklists (ticket_id, source, safety_warning, steps) VALUES ($1, $2, $3, $4)`,
      [newId, checklist.source, checklist.safety_warning, JSON.stringify(checklist.steps)],
    );
    // La création compte comme un passage (aucun → OPEN) : l'historique commence ici.
    await addEvent(client, newId, user.id, "STATUS_CHANGE", null, "OPEN", {
      severity: assessment.severity,
      severity_source: assessment.source,
      checklist_source: checklist.source,
    });
    return newId;
  });

  res.status(201).json(await ticketDetail(user, ticketId));
});

// GET /api/tickets/:id : le ticket, sa checklist, son historique et les passages permis pour l'appelant.
ticketsRouter.get("/api/tickets/:id", requireAuth, everyone, async (req, res) => {
  res.json(await ticketDetail(req.user!, req.params.id as string));
});

async function ticketDetail(user: AuthUser, ticketId: string) {
  const ticket = await findTicket(user, ticketId);
  // Le ticket vient de passer le filtre : sa checklist et son historique sont visibles par l'appelant.
  const { rows: checklists } = await pool.query(
    `SELECT source, safety_warning, steps, completed_at FROM ticket_checklists WHERE ticket_id = $1`,
    [ticket.id],
  );
  const { rows: events } = await pool.query(
    `SELECT e.id, e.type, e.from_status, e.to_status, e.data, e.created_at, e.actor_id, a.full_name AS actor_name
       FROM ticket_events e LEFT JOIN users a ON a.id = e.actor_id
      WHERE e.ticket_id = $1 ORDER BY e.created_at, e.id`,
    [ticket.id],
  );
  return {
    ticket,
    checklist: checklists[0] ?? null,
    events,
    allowed_transitions: allowedTransitions(ticket.status, user.role),
  };
}

// POST /api/tickets/:id/transition  { to, note?, technician_name?, technician_phone?, scheduled_for? }
// Passage refusé par la machine à états (ticketTransitions.ts) pour ce statut ou ce rôle : 409 INVALID_TRANSITION.
// Vers SCHEDULED : technicien et créneau obligatoires (dans le corps, ou déjà sur le ticket).
// IN_PROGRESS → RESOLVED : note de résolution obligatoire.
ticketsRouter.post("/api/tickets/:id/transition", requireAuth, everyone, async (req, res) => {
  const user = req.user!;
  const body = readBody(req);
  const to = oneOf<TicketStatus>(body.to, "to", STATUSES);
  const note = optionalText(body, "note", 1000);

  await inTransaction(async (client) => {
    const ticket = await lockTicket(client, user, req.params.id as string);
    const transition = findTransition(ticket.status, to, user.role);
    if (!transition) {
      throw new HttpError(409, "INVALID_TRANSITION", `Passage ${ticket.status} → ${to} non permis pour votre rôle`);
    }

    // Technicien et créneau : lus seulement pour un passage vers SCHEDULED (personnel).
    let technicianName: string | null = null;
    let technicianPhone: string | null = null;
    let scheduledFor: string | null = null;
    if (transition.requires === "assignment") {
      technicianName = optionalText(body, "technician_name", 100);
      technicianPhone = optionalText(body, "technician_phone", 30);
      scheduledFor = optionalDateTime(body.scheduled_for, "scheduled_for");
      if (!(technicianName ?? ticket.technician_name) || !(scheduledFor ?? ticket.scheduled_for)) {
        throw invalid("Pour planifier : technician_name et scheduled_for sont obligatoires");
      }
    }
    if (transition.requires === "note" && !note) throw invalid("Une note de résolution est obligatoire");

    // UPDATE avec le filtre dans le WHERE (règle du projet), et le statut lu juste avant.
    const { rowCount } = await client.query(
      `UPDATE tickets t
          SET status = $4,
              technician_name = COALESCE($6, t.technician_name),
              technician_phone = COALESCE($7, t.technician_phone),
              scheduled_for = COALESCE($8::timestamptz, t.scheduled_for),
              updated_at = now()
         FROM leases l
         JOIN units u ON u.id = l.unit_id
         JOIN properties p ON p.id = u.property_id
        WHERE l.id = t.lease_id AND ${TICKET_SCOPE} AND t.id = $3 AND t.status = $5`,
      [...scopeParams(user), ticket.id, to, ticket.status, technicianName, technicianPhone, scheduledFor],
    );
    if (rowCount !== 1) throw notFound("Ticket");

    // CLAUDE.md : tout passage de statut écrit une ligne ticket_events.
    await addEvent(
      client,
      ticket.id,
      user.id,
      "STATUS_CHANGE",
      ticket.status,
      to,
      defined({ note, technician_name: technicianName, technician_phone: technicianPhone, scheduled_for: scheduledFor }),
    );
  });

  res.json(await ticketDetail(user, req.params.id as string));
});

// PATCH /api/tickets/:id/severity  { severity, reason } (ADMIN, MANAGER)
// Le personnel corrige la gravité : ce n'est pas un passage de statut, c'est un événement SEVERITY_CHANGE.
// severity_source devient STAFF. Impossible sur un ticket CLOSED ou CANCELLED.
ticketsRouter.patch("/api/tickets/:id/severity", requireAuth, staff, async (req, res) => {
  const user = req.user!;
  const body = readBody(req);
  const severity = oneOf<Severity>(body.severity, "severity", SEVERITIES);
  const reason = text(body, "reason", 300);

  await inTransaction(async (client) => {
    const ticket = await lockTicket(client, user, req.params.id as string);
    if (FINAL_STATUSES.includes(ticket.status)) throw conflict("Ticket clôturé ou annulé : plus de modification");

    await client.query(
      `UPDATE tickets t
          SET severity = $4, severity_rationale = $5, severity_source = 'STAFF', updated_at = now()
         FROM leases l
         JOIN units u ON u.id = l.unit_id
         JOIN properties p ON p.id = u.property_id
        WHERE l.id = t.lease_id AND ${TICKET_SCOPE} AND t.id = $3`,
      [...scopeParams(user), ticket.id, severity, reason],
    );
    await addEvent(client, ticket.id, user.id, "SEVERITY_CHANGE", null, null, {
      from: ticket.severity,
      to: severity,
      reason,
    });
  });

  res.json(await ticketDetail(user, req.params.id as string));
});

// PATCH /api/tickets/:id/assignment  { technician_name?, technician_phone?, scheduled_for? } (ADMIN, MANAGER)
// Changer de technicien ou de créneau sans changer de statut : événement ASSIGNMENT.
// Un champ absent ne change pas ; null l'efface. Impossible sur un ticket CLOSED ou CANCELLED.
ticketsRouter.patch("/api/tickets/:id/assignment", requireAuth, staff, async (req, res) => {
  const user = req.user!;
  const body = readBody(req);
  const has = (field: string) => body[field] !== undefined;
  if (!has("technician_name") && !has("technician_phone") && !has("scheduled_for")) {
    throw invalid("Rien à modifier : technician_name, technician_phone ou scheduled_for");
  }
  const technicianName = optionalText(body, "technician_name", 100);
  const technicianPhone = optionalText(body, "technician_phone", 30);
  const scheduledFor = optionalDateTime(body.scheduled_for, "scheduled_for");
  // Ce qui change, pour l'historique (ticket_events.data).
  const changes: Record<string, string | null> = {};
  if (has("technician_name")) changes.technician_name = technicianName;
  if (has("technician_phone")) changes.technician_phone = technicianPhone;
  if (has("scheduled_for")) changes.scheduled_for = scheduledFor;

  await inTransaction(async (client) => {
    const ticket = await lockTicket(client, user, req.params.id as string);
    if (FINAL_STATUSES.includes(ticket.status)) throw conflict("Ticket clôturé ou annulé : plus de modification");

    await client.query(
      `UPDATE tickets t
          SET technician_name  = CASE WHEN $4::boolean THEN $5 ELSE t.technician_name END,
              technician_phone = CASE WHEN $6::boolean THEN $7 ELSE t.technician_phone END,
              scheduled_for    = CASE WHEN $8::boolean THEN $9::timestamptz ELSE t.scheduled_for END,
              updated_at = now()
         FROM leases l
         JOIN units u ON u.id = l.unit_id
         JOIN properties p ON p.id = u.property_id
        WHERE l.id = t.lease_id AND ${TICKET_SCOPE} AND t.id = $3`,
      [
        ...scopeParams(user),
        ticket.id,
        has("technician_name"),
        technicianName,
        has("technician_phone"),
        technicianPhone,
        has("scheduled_for"),
        scheduledFor,
      ],
    );
    await addEvent(client, ticket.id, user.id, "ASSIGNMENT", null, null, changes);
  });

  res.json(await ticketDetail(user, req.params.id as string));
});
