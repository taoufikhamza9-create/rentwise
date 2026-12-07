import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";

import { app } from "../src/app";
import { pool } from "../src/db";
import { signToken, type AuthUser, type Role } from "../src/auth/jwt";

// Checklist du locataire : POST /api/tickets/:id/checklist { done_steps, needs_visit }.
// 1) Sans base : rôle et validation du corps, vérifiés avant toute requête SQL.
// 2) Avec base (TEST_DATABASE_URL, branche Neon de test) : statut, cloisonnement, écriture, historique,
//    notifications. Flask n'est pas appelé (test/setup.ts) : la checklist vient du repli (FALLBACK).
const DB = Boolean(process.env.TEST_DATABASE_URL);
const withDb = { skip: DB ? false : "TEST_DATABASE_URL absent" };

const server = app.listen(0);
const base = `http://localhost:${(server.address() as AddressInfo).port}`;
const run = randomUUID().slice(0, 8);

function api(method: string, path: string, who: AuthUser | null, body?: unknown) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (who) headers.Authorization = `Bearer ${signToken(who)}`;
  return fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}
async function sql<T = Record<string, unknown>>(query: string, params: unknown[] = []): Promise<T[]> {
  return (await pool.query(query, params)).rows as T[];
}
const checklistOf = (ticketId: string) => `/api/tickets/${ticketId}/checklist`;

// --- 1) Sans base ---------------------------------------------------------------------------

const someId = "00000000-0000-4000-8000-000000000099";
const someTenant: AuthUser = { id: "00000000-0000-4000-8000-000000000002", role: "TENANT" };
const someStaff: AuthUser[] = [
  { id: "00000000-0000-4000-8000-000000000001", role: "ADMIN" },
  { id: "00000000-0000-4000-8000-000000000003", role: "MANAGER" },
];

test("checklist : sans jeton 401, personnel 403 (seul le locataire la remplit)", async () => {
  assert.equal((await api("POST", checklistOf(someId), null, {})).status, 401);
  for (const who of someStaff) {
    const res = await api("POST", checklistOf(someId), who, { done_steps: [1], needs_visit: true });
    assert.equal(res.status, 403, who.role);
  }
});

test("checklist : id mal formé 404 ; corps invalide 400 (avant toute requête SQL)", async () => {
  assert.equal((await api("POST", checklistOf("abc"), someTenant, { done_steps: [], needs_visit: false })).status, 404);
  for (const bad of [
    {},
    { done_steps: [1] }, // needs_visit manquant
    { done_steps: [1], needs_visit: "oui" },
    { done_steps: "1,2", needs_visit: true },
    { done_steps: [0], needs_visit: true },
    { done_steps: [1.5], needs_visit: true },
    { done_steps: [1, 1], needs_visit: true }, // doublon
  ]) {
    const res = await api("POST", checklistOf(someId), someTenant, bad);
    assert.equal(res.status, 400, JSON.stringify(bad));
    assert.equal((await res.json()).error.code, "VALIDATION_ERROR");
  }
});

// --- 2) Avec base ---------------------------------------------------------------------------

let adminA: AuthUser, adminB: AuthUser, managerA: AuthUser, managerB: AuthUser, tenantT: AuthUser, tenantU: AuthUser;
let leaseT: string, leaseU: string;
const users: string[] = [];

async function makeUser(role: Role, name: string): Promise<AuthUser> {
  const [row] = await sql<{ id: string }>(
    "INSERT INTO users (email, password_hash, full_name, role) VALUES ($1, 'x', $2, $3) RETURNING id",
    [`${name}-${run}@example.com`, `${name} Test`, role],
  );
  users.push(row.id);
  return { id: row.id, role };
}

async function makeLease(ownerId: string, label: string, tenantId: string): Promise<string> {
  const [{ id: propertyId }] = await sql<{ id: string }>(
    "INSERT INTO properties (owner_id, name, address, city) VALUES ($1, $2, '1 rue Test', 'Rabat') RETURNING id",
    [ownerId, `Résidence ${label}`],
  );
  const [{ id: unitId }] = await sql<{ id: string }>(
    "INSERT INTO units (property_id, label) VALUES ($1, $2) RETURNING id",
    [propertyId, label],
  );
  const [{ id }] = await sql<{ id: string }>(
    `INSERT INTO leases (unit_id, tenant_id, start_date, end_date, status, monthly_rent, due_day)
     VALUES ($1, $2, '2025-01-01', '2030-12-31', 'ACTIVE', 4500, 5) RETURNING id`,
    [unitId, tenantId],
  );
  return id;
}

before(async () => {
  if (!DB) return;
  adminA = await makeUser("ADMIN", "cl-admin-a");
  adminB = await makeUser("ADMIN", "cl-admin-b");
  managerA = await makeUser("MANAGER", "cl-manager-a"); // affecté au bien d'adminA
  managerB = await makeUser("MANAGER", "cl-manager-b"); // affecté à rien
  tenantT = await makeUser("TENANT", "cl-tenant-t"); // bail chez adminA
  tenantU = await makeUser("TENANT", "cl-tenant-u"); // bail chez adminB
  leaseT = await makeLease(adminA.id, `CL-A-${run}`, tenantT.id);
  leaseU = await makeLease(adminB.id, `CL-B-${run}`, tenantU.id);
  await sql("INSERT INTO property_managers (property_id, user_id) SELECT id, $2 FROM properties WHERE owner_id = $1", [
    adminA.id,
    managerA.id,
  ]);
});

after(async () => {
  try {
    if (DB && users.length) {
      const leaseIds = [leaseT, leaseU].filter(Boolean);
      // checklists, ticket_events et status_updates partent avec leur ticket ; notifications avec l'utilisateur.
      await sql("DELETE FROM tickets WHERE lease_id = ANY($1)", [leaseIds]);
      await sql("DELETE FROM leases WHERE id = ANY($1)", [leaseIds]);
      await sql("DELETE FROM properties WHERE owner_id = ANY($1)", [users]);
      await sql("DELETE FROM users WHERE id = ANY($1)", [users]);
    }
  } finally {
    server.close();
    await pool.end();
  }
});

interface Step {
  order: number;
  text: string;
  done: boolean;
}

// Un ticket sans danger (pas URGENT), créé par le locataire comme dans l'application.
async function newTicket(who: AuthUser, title: string): Promise<{ id: string; steps: Step[] }> {
  const res = await api("POST", "/api/tickets", who, {
    category: "PLUMBING",
    title,
    description: "Le robinet de la salle de bain goutte un peu.",
    location: "Salle de bain",
  });
  assert.equal(res.status, 201);
  const body = await res.json();
  assert.notEqual(body.ticket.severity, "URGENT");
  return { id: body.ticket.id, steps: body.checklist.steps };
}

const toTroubleshooting = (who: AuthUser, ticketId: string) =>
  api("POST", `/api/tickets/${ticketId}/transition`, who, { to: "TROUBLESHOOTING" });

async function notificationTitles(who: AuthUser): Promise<string[]> {
  const res = await api("GET", "/api/notifications", who);
  assert.equal(res.status, 200);
  return (await res.json()).notifications.map((n: { title: string }) => n.title);
}

test("checklist : seulement en TROUBLESHOOTING (OPEN → 409)", withDb, async () => {
  const ticket = await newTicket(tenantT, "Robinet qui goutte (statut)");
  const res = await api("POST", checklistOf(ticket.id), tenantT, { done_steps: [1], needs_visit: true });
  assert.equal(res.status, 409);
  const [row] = await sql<{ completed_at: string | null }>("SELECT completed_at FROM ticket_checklists WHERE ticket_id = $1", [
    ticket.id,
  ]);
  assert.equal(row.completed_at, null);
});

test("checklist : un autre locataire reçoit 404 et rien n'est écrit", withDb, async () => {
  const ticket = await newTicket(tenantT, "Robinet qui goutte (cloisonnement)");
  assert.equal((await toTroubleshooting(tenantT, ticket.id)).status, 200);

  const res = await api("POST", checklistOf(ticket.id), tenantU, { done_steps: [1], needs_visit: true });
  assert.equal(res.status, 404);
  const [row] = await sql<{ completed_at: string | null; needs_visit: boolean | null }>(
    `SELECT c.completed_at, t.needs_visit FROM ticket_checklists c JOIN tickets t ON t.id = c.ticket_id WHERE t.id = $1`,
    [ticket.id],
  );
  assert.equal(row.completed_at, null);
  assert.equal(row.needs_visit, null);
});

test("checklist : étape inconnue 400 ; puis résultat enregistré, historique, personnel prévenu", withDb, async () => {
  const ticket = await newTicket(tenantT, "Robinet qui goutte (visite)");
  assert.ok(ticket.steps.length >= 2);
  assert.equal((await toTroubleshooting(tenantT, ticket.id)).status, 200);

  const unknown = await api("POST", checklistOf(ticket.id), tenantT, { done_steps: [99], needs_visit: true });
  assert.equal(unknown.status, 400);

  const res = await api("POST", checklistOf(ticket.id), tenantT, { done_steps: [1], needs_visit: true });
  assert.equal(res.status, 200);
  const detail = await res.json();
  assert.equal(detail.ticket.needs_visit, true);
  assert.equal(detail.ticket.status, "TROUBLESHOOTING"); // pas de changement de statut ici
  assert.ok(detail.checklist.completed_at);
  assert.deepEqual(
    detail.checklist.steps.map((s: Step) => s.done),
    ticket.steps.map((s) => s.order === 1),
  );
  // Le texte des étapes ne change pas : seul « done » est mis à jour.
  assert.deepEqual(
    detail.checklist.steps.map((s: Step) => s.text),
    ticket.steps.map((s) => s.text),
  );

  const results = detail.events.filter((e: { type: string }) => e.type === "CHECKLIST_RESULT");
  assert.equal(results.length, 1);
  assert.deepEqual(results[0].data, { done_steps: [1], steps_total: ticket.steps.length, needs_visit: true });

  // Personnel du bien prévenu ; le personnel d'un autre bien, non.
  for (const who of [adminA, managerA]) {
    assert.ok((await notificationTitles(who)).some((t) => t.startsWith("Visite demandée")), who.role);
  }
  for (const who of [adminB, managerB]) {
    assert.ok(!(await notificationTitles(who)).some((t) => t.startsWith("Visite demandée")), who.role);
  }

  // Une seule réponse : la deuxième est refusée.
  const again = await api("POST", checklistOf(ticket.id), tenantT, { done_steps: [], needs_visit: false });
  assert.equal(again.status, 409);

  // Suite normale : le personnel planifie la visite.
  const scheduled = await api("POST", `/api/tickets/${ticket.id}/transition`, managerA, {
    to: "SCHEDULED",
    technician_name: "Plomberie Test (fictif)",
    scheduled_for: "2030-01-15T10:00:00+00:00",
  });
  assert.equal(scheduled.status, 200);
});

test("checklist : sans visite, le locataire peut ensuite passer son ticket en RESOLVED", withDb, async () => {
  const ticket = await newTicket(tenantT, "Robinet qui goutte (réglé)");
  assert.equal((await toTroubleshooting(tenantT, ticket.id)).status, 200);

  const allDone = ticket.steps.map((s) => s.order);
  const res = await api("POST", checklistOf(ticket.id), tenantT, { done_steps: allDone, needs_visit: false });
  assert.equal(res.status, 200);
  const detail = await res.json();
  assert.equal(detail.ticket.needs_visit, false);
  assert.ok(detail.checklist.steps.every((s: Step) => s.done));

  const resolved = await api("POST", `/api/tickets/${ticket.id}/transition`, tenantT, { to: "RESOLVED" });
  assert.equal(resolved.status, 200);
  assert.equal((await resolved.json()).ticket.status, "RESOLVED");
});
