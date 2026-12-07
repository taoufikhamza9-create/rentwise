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
import { formatSlot } from "../ai/statusUpdate";
import { statusUpdateFromTemplate } from "../ai/fallback/templates";
import { createStatusDraft } from "../tickets/statusUpdates";
import { notifyTicketStaff, notifyUser, staffTicketLink, tenantTicketLink } from "../notifications/notify";

// Tickets de maintenance et leur cycle de vie (P1), sur la migration 004.
// - Cloisonnement (option B) : filtre dans le WHERE de chaque requête. On joint
//   tickets t → leases l → units u → properties p. Personnel : PROPERTY_SCOPE ($1 = id, $2 = rôle).
//   Locataire : l.tenant_id = $1 (tous ses baux, historique compris). Rien trouvé : 404.
// - Le locataire crée un ticket seulement sur son bail ACTIVE (vue leases_with_status).
// - Les passages de statut viennent de ticketTransitions.ts, et chacun écrit une ligne ticket_events.
// - L'IA (gravité, checklist) est appelée avant la transaction, et son échec ne bloque jamais : repli par règles.
// - Messages de suivi (décision n° 6) : après un passage de statut, une affectation ou une note du personnel,
//   un brouillon est créé (IA ou gabarit), relu, modifié et publié par le personnel ; la publication notifie
//   le locataire. Le locataire ne voit que les messages publiés.
// - Notifications : créées dans la transaction de l'action (src/notifications/notify.ts).
export const ticketsRouter = Router();

// Un :id d'URL mal formé : 404 avant toute requête SQL (PR #15). Même chose pour :updateId.
ticketsRouter.param("id", validateId);
ticketsRouter.param("updateId", validateId);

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

interface LockedTicket {
  id: string;
  reference: string;
  title: string;
  status: TicketStatus;
  severity: Severity;
  technician_name: string | null;
  scheduled_for: Date | null;
}

// Verrouille le ticket pour la durée de la transaction (SELECT ... FOR UPDATE) :
// deux changements en même temps passent l'un après l'autre, et le second voit le nouveau statut.
async function lockTicket(client: PoolClient, user: AuthUser, ticketId: string) {
  const { rows } = await client.query(
    `SELECT t.id, t.reference, t.title, t.status, t.severity, t.technician_name, t.scheduled_for
       FROM tickets t ${TICKET_JOINS}
      WHERE ${TICKET_SCOPE} AND t.id = $3
      FOR UPDATE OF t`,
    [...scopeParams(user), ticketId],
  );
  if (!rows[0]) throw notFound("Ticket");
  return rows[0] as LockedTicket;
}

async function addEvent(
  client: PoolClient,
  ticketId: string,
  actorId: string,
  type: "STATUS_CHANGE" | "SEVERITY_CHANGE" | "ASSIGNMENT" | "NOTE" | "CHECKLIST_RESULT",
  fromStatus: TicketStatus | null,
  toStatus: TicketStatus | null,
  data: Record<string, unknown>,
): Promise<string> {
  const { rows } = await client.query(
    `INSERT INTO ticket_events (ticket_id, actor_id, type, from_status, to_status, data)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id`,
    [ticketId, actorId, type, fromStatus, toStatus, JSON.stringify(data)],
  );
  return rows[0].id as string;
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
       RETURNING id, reference`,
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

    // Le personnel du bien est prévenu ; un ticket URGENT a son propre type (alerte en rouge dans le front).
    const urgent = assessment.severity === "URGENT";
    await notifyTicketStaff(client, newId, {
      type: urgent ? "TICKET_URGENT" : "TICKET_NEW",
      title: urgent ? `Ticket URGENT ${rows[0].reference}` : `Nouveau ticket ${rows[0].reference}`,
      body: `« ${title} » (gravité ${assessment.severity}) : ${assessment.rationale}`,
      link: staffTicketLink(newId),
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
    updates: await listUpdates(user, ticket.id),
    allowed_transitions: allowedTransitions(ticket.status, user.role),
  };
}

// Messages de suivi d'un ticket déjà trouvé avec le filtre : tous pour le personnel (brouillons compris),
// seulement les publiés pour le locataire. Le plus récent d'abord.
async function listUpdates(user: AuthUser, ticketId: string) {
  const { rows } = await pool.query(
    `SELECT ${UPDATE_COLUMNS} FROM status_updates s
      WHERE s.ticket_id = $1 AND ($2 <> 'TENANT' OR s.is_published)
      ORDER BY s.created_at DESC, s.id`,
    [ticketId, user.role],
  );
  return rows;
}

const UPDATE_COLUMNS = `s.id, s.ticket_id, s.event_id, s.title, s.body, s.source, s.is_published,
       s.published_at, s.published_by, s.created_by, s.created_at, s.updated_at`;

// Statut lisible dans une notification.
const STATUS_LABELS: Record<TicketStatus, string> = {
  OPEN: "ouvert",
  TROUBLESHOOTING: "en vérification",
  SCHEDULED: "planifié",
  IN_PROGRESS: "en cours",
  RESOLVED: "résolu",
  CLOSED: "clôturé",
  CANCELLED: "annulé",
};

// POST /api/tickets/:id/transition  { to, note?, technician_name?, technician_phone?, scheduled_for? }
// Passage refusé par la machine à états (ticketTransitions.ts) pour ce statut ou ce rôle : 409 INVALID_TRANSITION.
// Vers SCHEDULED : technicien et créneau obligatoires (dans le corps, ou déjà sur le ticket).
// IN_PROGRESS → RESOLVED : note de résolution obligatoire.
ticketsRouter.post("/api/tickets/:id/transition", requireAuth, everyone, async (req, res) => {
  const user = req.user!;
  const body = readBody(req);
  const to = oneOf<TicketStatus>(body.to, "to", STATUSES);
  const note = optionalText(body, "note", 1000);

  const done = await inTransaction(async (client) => {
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
    const { rows: updated } = await client.query(
      `UPDATE tickets t
          SET status = $4,
              technician_name = COALESCE($6, t.technician_name),
              technician_phone = COALESCE($7, t.technician_phone),
              scheduled_for = COALESCE($8::timestamptz, t.scheduled_for),
              updated_at = now()
         FROM leases l
         JOIN units u ON u.id = l.unit_id
         JOIN properties p ON p.id = u.property_id
        WHERE l.id = t.lease_id AND ${TICKET_SCOPE} AND t.id = $3 AND t.status = $5
       RETURNING t.technician_name, t.scheduled_for, t.tenant_id`,
      [...scopeParams(user), ticket.id, to, ticket.status, technicianName, technicianPhone, scheduledFor],
    );
    if (updated.length !== 1) throw notFound("Ticket");
    const after = updated[0];

    // CLAUDE.md : tout passage de statut écrit une ligne ticket_events.
    const eventId = await addEvent(
      client,
      ticket.id,
      user.id,
      "STATUS_CHANGE",
      ticket.status,
      to,
      defined({ note, technician_name: technicianName, technician_phone: technicianPhone, scheduled_for: scheduledFor }),
    );

    // Notifications dans la même transaction.
    if (user.role === "TENANT") {
      // Le locataire a agi lui-même (vérifications, « c'est réglé », annulation) : le personnel est prévenu.
      await notifyTicketStaff(client, ticket.id, {
        type: "TICKET_UPDATE",
        title: `Ticket ${ticket.reference} ${STATUS_LABELS[to]}`,
        body: `Le locataire a passé « ${ticket.title} » en ${STATUS_LABELS[to]}.${note ? ` Note : ${note}` : ""}`,
        link: staffTicketLink(ticket.id),
      });
    } else if (to === "CANCELLED") {
      // Annulation par le personnel : pas de brouillon (doc du J1), le locataire est prévenu tout de suite,
      // avec le gabarit (texte fixe, rien d'inventé).
      const message = statusUpdateFromTemplate({ reference: ticket.reference, title: ticket.title, to_status: to, note });
      await notifyUser(client, after.tenant_id, {
        type: "TICKET_UPDATE",
        title: message.title,
        body: message.message,
        link: tenantTicketLink(ticket.id),
      });
    }
    return { ticket, after, eventId };
  });

  // Brouillon de message de suivi, après la transaction (voir src/tickets/statusUpdates.ts) :
  // seulement quand le personnel agit (le locataire sait déjà ce qu'il vient de faire),
  // et jamais vers CANCELLED (le locataire est déjà prévenu, ci-dessus).
  if (user.role !== "TENANT" && to !== "CANCELLED") {
    await createStatusDraft(done.ticket.id, done.eventId, user.id, {
      reference: done.ticket.reference,
      title: done.ticket.title,
      from_status: done.ticket.status,
      to_status: to,
      technician_name: done.after.technician_name,
      scheduled_for: formatSlot(done.after.scheduled_for),
      note,
    });
  }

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

  const done = await inTransaction(async (client) => {
    const ticket = await lockTicket(client, user, req.params.id as string);
    if (FINAL_STATUSES.includes(ticket.status)) throw conflict("Ticket clôturé ou annulé : plus de modification");

    const { rows: updated } = await client.query(
      `UPDATE tickets t
          SET technician_name  = CASE WHEN $4::boolean THEN $5 ELSE t.technician_name END,
              technician_phone = CASE WHEN $6::boolean THEN $7 ELSE t.technician_phone END,
              scheduled_for    = CASE WHEN $8::boolean THEN $9::timestamptz ELSE t.scheduled_for END,
              updated_at = now()
         FROM leases l
         JOIN units u ON u.id = l.unit_id
         JOIN properties p ON p.id = u.property_id
        WHERE l.id = t.lease_id AND ${TICKET_SCOPE} AND t.id = $3
       RETURNING t.technician_name, t.scheduled_for`,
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
    const eventId = await addEvent(client, ticket.id, user.id, "ASSIGNMENT", null, null, changes);
    return { ticket, after: updated[0], eventId };
  });

  // Doc du J1 : changer de technicien ou de créneau déclenche aussi un brouillon de message de suivi.
  await createStatusDraft(done.ticket.id, done.eventId, user.id, {
    reference: done.ticket.reference,
    title: done.ticket.title,
    from_status: null,
    to_status: done.ticket.status,
    technician_name: done.after.technician_name,
    scheduled_for: formatSlot(done.after.scheduled_for),
  });

  res.json(await ticketDetail(user, req.params.id as string));
});

// POST /api/tickets/:id/notes  { note } (ADMIN, MANAGER)
// Note libre du personnel (« pièce commandée, arrivée jeudi ») : événement NOTE dans l'historique,
// puis brouillon de message de suivi qui reprend la note. Impossible sur un ticket CLOSED ou CANCELLED.
ticketsRouter.post("/api/tickets/:id/notes", requireAuth, staff, async (req, res) => {
  const user = req.user!;
  const note = text(readBody(req), "note", 1000);

  const done = await inTransaction(async (client) => {
    const ticket = await lockTicket(client, user, req.params.id as string);
    if (FINAL_STATUSES.includes(ticket.status)) throw conflict("Ticket clôturé ou annulé : plus de modification");
    const eventId = await addEvent(client, ticket.id, user.id, "NOTE", null, null, { note });
    return { ticket, eventId };
  });

  await createStatusDraft(done.ticket.id, done.eventId, user.id, {
    reference: done.ticket.reference,
    title: done.ticket.title,
    from_status: null,
    to_status: done.ticket.status,
    technician_name: done.ticket.technician_name,
    scheduled_for: formatSlot(done.ticket.scheduled_for),
    note,
  });

  res.status(201).json(await ticketDetail(user, req.params.id as string));
});

// --- Checklist du locataire (P2) ----------------------------------------------------------

// Numéros d'étapes cochées : entiers, sans doublon. Vérifiés ensuite contre la checklist du ticket.
function doneSteps(value: unknown): number[] {
  if (!Array.isArray(value) || !value.every((n) => Number.isInteger(n) && n >= 1)) {
    throw invalid("done_steps doit être une liste de numéros d'étapes, ex. [1, 3]");
  }
  if (new Set(value).size !== value.length) throw invalid("done_steps contient un numéro en double");
  return value as number[];
}

// POST /api/tickets/:id/checklist  { done_steps: [1, 3], needs_visit: true } (TENANT)
// Le locataire rend le résultat de la checklist : étapes faites, et s'il faut une visite.
// - Seulement en TROUBLESHOOTING (il a ouvert la checklist : OPEN → TROUBLESHOOTING), sinon 409.
// - Une seule réponse : la checklist est alors terminée (completed_at), une deuxième réponse donne 409.
// - Aucun changement de statut ici : les passages restent dans ticketTransitions.ts (CLAUDE.md).
//   Ensuite, le locataire passe lui-même en RESOLVED, ou le personnel planifie la visite (SCHEDULED).
// - Événement CHECKLIST_RESULT dans l'historique, et le personnel du bien est prévenu (visite demandée ou non).
ticketsRouter.post("/api/tickets/:id/checklist", requireAuth, tenantOnly, async (req, res) => {
  const user = req.user!;
  const body = readBody(req);
  const done = doneSteps(body.done_steps);
  if (typeof body.needs_visit !== "boolean") throw invalid("needs_visit doit valoir true ou false");
  const needsVisit = body.needs_visit;

  await inTransaction(async (client) => {
    // Le ticket du locataire (TICKET_SCOPE : l.tenant_id = $1), verrouillé : un autre locataire reçoit 404.
    const ticket = await lockTicket(client, user, req.params.id as string);
    if (ticket.status !== "TROUBLESHOOTING") {
      throw conflict("La checklist se remplit seulement pendant les vérifications (statut TROUBLESHOOTING)");
    }

    const { rows: checklists } = await client.query(
      `SELECT c.steps, c.completed_at FROM ticket_checklists c WHERE c.ticket_id = $1`,
      [ticket.id],
    );
    const checklist = checklists[0] as { steps: Array<{ order: number; text: string; done: boolean }>; completed_at: Date | null } | undefined;
    if (!checklist) throw notFound("Checklist");
    if (checklist.completed_at) throw conflict("La checklist a déjà été remplie");

    const orders = new Set(checklist.steps.map((s) => s.order));
    const unknown = done.filter((n) => !orders.has(n));
    if (unknown.length) throw invalid(`Étape inconnue : ${unknown.join(", ")}`);
    const steps = checklist.steps.map((s) => ({ ...s, done: done.includes(s.order) }));

    // UPDATE avec le filtre dans le WHERE (règle du projet) : checklist et ticket de l'appelant seulement.
    await client.query(
      `UPDATE ticket_checklists c
          SET steps = $4::jsonb, completed_at = now()
         FROM tickets t ${TICKET_JOINS}
        WHERE c.ticket_id = t.id AND ${TICKET_SCOPE} AND t.id = $3 AND c.completed_at IS NULL`,
      [...scopeParams(user), ticket.id, JSON.stringify(steps)],
    );
    await client.query(
      `UPDATE tickets t
          SET needs_visit = $4, updated_at = now()
         FROM leases l
         JOIN units u ON u.id = l.unit_id
         JOIN properties p ON p.id = u.property_id
        WHERE l.id = t.lease_id AND ${TICKET_SCOPE} AND t.id = $3`,
      [...scopeParams(user), ticket.id, needsVisit],
    );

    await addEvent(client, ticket.id, user.id, "CHECKLIST_RESULT", null, null, {
      done_steps: done,
      steps_total: steps.length,
      needs_visit: needsVisit,
    });

    // Le personnel du bien est prévenu : une visite demandée est ce qu'il doit traiter en premier.
    await notifyTicketStaff(client, ticket.id, {
      type: "TICKET_UPDATE",
      title: needsVisit ? `Visite demandée ${ticket.reference}` : `Vérifications faites ${ticket.reference}`,
      body: needsVisit
        ? `Le locataire a fait ${done.length} vérification(s) sur ${steps.length} pour « ${ticket.title} » : une visite est nécessaire.`
        : `Le locataire a fait ${done.length} vérification(s) sur ${steps.length} pour « ${ticket.title} » : pas de visite demandée.`,
      link: staffTicketLink(ticket.id),
    });
  });

  res.json(await ticketDetail(user, req.params.id as string));
});

// --- Messages de suivi -------------------------------------------------------------------

// GET /api/tickets/:id/updates : tous pour le personnel, publiés seulement pour le locataire.
// Ticket hors de portée : 404 (findTicket applique TICKET_SCOPE).
ticketsRouter.get("/api/tickets/:id/updates", requireAuth, everyone, async (req, res) => {
  const ticket = await findTicket(req.user!, req.params.id as string);
  res.json({ updates: await listUpdates(req.user!, ticket.id) });
});

// Verrouille un message de suivi d'un ticket de l'appelant (personnel) : 404 sinon.
// Le filtre du bien (TICKET_SCOPE) est dans le WHERE, comme pour les tickets.
async function lockUpdate(client: PoolClient, user: AuthUser, ticketId: string, updateId: string) {
  const { rows } = await client.query(
    `SELECT s.id, s.is_published, t.tenant_id, t.reference
       FROM status_updates s
       JOIN tickets t ON t.id = s.ticket_id ${TICKET_JOINS}
      WHERE ${TICKET_SCOPE} AND t.id = $3 AND s.id = $4
      FOR UPDATE OF s`,
    [...scopeParams(user), ticketId, updateId],
  );
  if (!rows[0]) throw notFound("Message de suivi");
  return rows[0] as { id: string; is_published: boolean; tenant_id: string; reference: string };
}

// PATCH /api/tickets/:id/updates/:updateId  { title?, body? } (ADMIN, MANAGER)
// Modifier un brouillon avant publication. Un message déjà publié ne change plus (409) :
// le locataire l'a peut-être déjà lu. La source devient STAFF (le texte n'est plus celui de l'IA).
ticketsRouter.patch("/api/tickets/:id/updates/:updateId", requireAuth, staff, async (req, res) => {
  const user = req.user!;
  const body = readBody(req);
  const title = optionalText(body, "title", 60);
  const message = optionalText(body, "body", 500);
  if (!title && !message) throw invalid("Rien à modifier : title ou body");

  const row = await inTransaction(async (client) => {
    const update = await lockUpdate(client, user, req.params.id as string, req.params.updateId as string);
    if (update.is_published) throw conflict("Message déjà publié : il ne se modifie plus");
    const { rows } = await client.query(
      `UPDATE status_updates s
          SET title = COALESCE($5, s.title), body = COALESCE($6, s.body), source = 'STAFF', updated_at = now()
         FROM tickets t ${TICKET_JOINS}
        WHERE t.id = s.ticket_id AND ${TICKET_SCOPE} AND t.id = $3 AND s.id = $4
       RETURNING ${UPDATE_COLUMNS}`,
      [...scopeParams(user), req.params.id, update.id, title, message],
    );
    if (!rows[0]) throw notFound("Message de suivi");
    return rows[0];
  });
  res.json({ update: row });
});

// POST /api/tickets/:id/updates/:updateId/publish (ADMIN, MANAGER)
// Publie le brouillon : le locataire le voit, et reçoit une notification avec le même texte.
// Déjà publié : 409 (pas de deuxième notification).
ticketsRouter.post("/api/tickets/:id/updates/:updateId/publish", requireAuth, staff, async (req, res) => {
  const user = req.user!;
  const row = await inTransaction(async (client) => {
    const update = await lockUpdate(client, user, req.params.id as string, req.params.updateId as string);
    if (update.is_published) throw conflict("Message déjà publié");
    const { rows } = await client.query(
      `UPDATE status_updates s
          SET is_published = true, published_at = now(), published_by = $1, updated_at = now()
         FROM tickets t ${TICKET_JOINS}
        WHERE t.id = s.ticket_id AND ${TICKET_SCOPE} AND t.id = $3 AND s.id = $4
       RETURNING ${UPDATE_COLUMNS}`,
      [...scopeParams(user), req.params.id, update.id],
    );
    if (!rows[0]) throw notFound("Message de suivi");
    await notifyUser(client, update.tenant_id, {
      type: "TICKET_UPDATE",
      title: `${update.reference} : ${rows[0].title}`,
      body: rows[0].body,
      link: tenantTicketLink(req.params.id as string),
    });
    return rows[0];
  });
  res.json({ update: row });
});
