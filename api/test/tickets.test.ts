import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";

import { app } from "../src/app";
import { pool } from "../src/db";
import { signToken, type AuthUser, type Role } from "../src/auth/jwt";

// Tickets et cycle de vie.
// Les tests marqués withDb tournent sur TEST_DATABASE_URL (branche Neon de test, voir test/setup.ts),
// avec leurs propres données fictives, supprimées à la fin. Sans TEST_DATABASE_URL, ils sont sautés.
// Flask n'est pas appelé (test/setup.ts vide AI_SERVICE_URL) : gravité et checklist viennent du repli.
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

// --- Données de test ------------------------------------------------------------

let adminA: AuthUser, adminB: AuthUser, managerA: AuthUser, managerB: AuthUser;
let tenantT: AuthUser, tenantU: AuthUser, tenantP: AuthUser;
let leaseT: string, leaseU: string, leaseP: string;
const users: string[] = [];

async function makeUser(role: Role, name: string): Promise<AuthUser> {
  const [row] = await sql<{ id: string }>(
    "INSERT INTO users (email, password_hash, full_name, role) VALUES ($1, 'x', $2, $3) RETURNING id",
    [`${name}-${run}@example.com`, `${name} Test`, role],
  );
  users.push(row.id);
  return { id: row.id, role };
}

async function makeLease(ownerId: string, label: string, tenantId: string, status: string): Promise<string> {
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
     VALUES ($1, $2, '2025-01-01', '2030-12-31', $3, 4500, 5) RETURNING id`,
    [unitId, tenantId, status],
  );
  return id;
}

before(async () => {
  if (!DB) return;
  adminA = await makeUser("ADMIN", "admin-a");
  adminB = await makeUser("ADMIN", "admin-b");
  managerA = await makeUser("MANAGER", "manager-a");
  managerB = await makeUser("MANAGER", "manager-b");
  tenantT = await makeUser("TENANT", "tenant-t"); // bail actif chez adminA
  tenantU = await makeUser("TENANT", "tenant-u"); // bail actif chez adminB
  tenantP = await makeUser("TENANT", "tenant-p"); // bail seulement PENDING

  leaseT = await makeLease(adminA.id, `A1-${run}`, tenantT.id, "ACTIVE");
  leaseP = await makeLease(adminA.id, `A2-${run}`, tenantP.id, "PENDING");
  leaseU = await makeLease(adminB.id, `B1-${run}`, tenantU.id, "ACTIVE");
  // managerA gère les biens d'adminA ; managerB n'est affecté à rien.
  await sql(
    `INSERT INTO property_managers (property_id, user_id)
     SELECT id, $2 FROM properties WHERE owner_id = $1`,
    [adminA.id, managerA.id],
  );
});

after(async () => {
  try {
    if (DB && users.length) {
      const leaseIds = [leaseT, leaseP, leaseU].filter(Boolean);
      // ticket_checklists et ticket_events partent avec leur ticket (ON DELETE CASCADE).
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

const ids = (list: Array<{ id: string }>) => list.map((x) => x.id);

// --- Sans base : rôle et validation, vérifiés avant toute requête SQL ---------------

const someAdmin: AuthUser = { id: "00000000-0000-4000-8000-000000000001", role: "ADMIN" };
const someTenant: AuthUser = { id: "00000000-0000-4000-8000-000000000002", role: "TENANT" };
const someId = "00000000-0000-4000-8000-000000000003";

test("sans jeton : 401 ; le personnel ne crée pas de ticket, le locataire ne corrige rien : 403", async () => {
  assert.equal((await api("GET", "/api/tickets", null)).status, 401);
  assert.equal((await api("POST", "/api/tickets", someAdmin, {})).status, 403);
  assert.equal((await api("PATCH", `/api/tickets/${someId}/severity`, someTenant, {})).status, 403);
  assert.equal((await api("PATCH", `/api/tickets/${someId}/assignment`, someTenant, {})).status, 403);
});

test("id d'URL mal formé : 404, jamais 500 (validateId)", async () => {
  for (const [method, path] of [
    ["GET", "/api/tickets/abc"],
    ["POST", "/api/tickets/abc/transition"],
    ["PATCH", "/api/tickets/abc/severity"],
  ]) {
    const res = await api(method, path, someAdmin, method === "GET" ? undefined : {});
    assert.equal(res.status, 404);
    assert.equal((await res.json()).error.code, "NOT_FOUND");
  }
});

test("champs invalides : 400 au format du projet", async () => {
  const good = { category: "PLUMBING", title: "Fuite", description: "Le robinet fuit" };
  for (const bad of [{}, { ...good, category: "GARDEN" }, { ...good, title: "" }, { ...good, description: 3 }]) {
    const res = await api("POST", "/api/tickets", someTenant, bad);
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error.code, "VALIDATION_ERROR");
  }
  assert.equal((await api("GET", "/api/tickets?status=DONE", someAdmin)).status, 400);
  // Filtre property_id mal formé : 400, jamais 500 (relecture d'Anas : 36 « a » passaient l'ancienne regex).
  for (const bad of ["a".repeat(36), "-".repeat(36), "abc"]) {
    assert.equal((await api("GET", `/api/tickets?property_id=${bad}`, someAdmin)).status, 400);
  }
  assert.equal((await api("POST", `/api/tickets/${someId}/transition`, someAdmin, { to: "DONE" })).status, 400);
  assert.equal((await api("PATCH", `/api/tickets/${someId}/severity`, someAdmin, { severity: "HIGH" })).status, 400);
  assert.equal((await api("PATCH", `/api/tickets/${someId}/assignment`, someAdmin, {})).status, 400);
  const badSlot = { scheduled_for: "2026-12-09 10:00" }; // sans fuseau
  assert.equal((await api("PATCH", `/api/tickets/${someId}/assignment`, someAdmin, badSlot)).status, 400);
});

// --- Création ---------------------------------------------------------------------

let leakTicket: string; // ticket « normal » de tenantT, suit tout le cycle de vie
let gasTicket: string; // ticket URGENT de tenantT

test("création : gravité et checklist par le repli, référence, événement de création", withDb, async () => {
  const res = await api("POST", "/api/tickets", tenantT, {
    category: "PLUMBING",
    title: "Fuite sous l'évier",
    description: "De l'eau coule sous l'évier de la cuisine",
    location: "Cuisine",
  });
  assert.equal(res.status, 201);
  const { ticket, checklist, events, allowed_transitions } = await res.json();
  leakTicket = ticket.id;
  assert.match(ticket.reference, /^RW-\d{4,}$/);
  assert.equal(ticket.status, "OPEN");
  assert.equal(ticket.lease_id, leaseT); // bail actif trouvé sans lease_id
  assert.equal(ticket.tenant_id, tenantT.id);
  assert.equal(ticket.severity, "HIGH"); // « fuite » → HIGH
  assert.equal(ticket.severity_source, "FALLBACK");
  assert.deepEqual(ticket.risk_signals, ["WATER_LEAK"]);
  assert.equal(checklist.source, "FALLBACK");
  assert.ok(checklist.steps.length >= 2);
  assert.deepEqual(checklist.steps.map((s: { order: number }) => s.order), checklist.steps.map((_: unknown, i: number) => i + 1));
  assert.ok(checklist.steps.every((s: { done: boolean }) => s.done === false));
  assert.equal(events.length, 1);
  assert.equal(events[0].type, "STATUS_CHANGE");
  assert.equal(events[0].from_status, null);
  assert.equal(events[0].to_status, "OPEN");
  assert.deepEqual(allowed_transitions, ["TROUBLESHOOTING", "CANCELLED"]);
});

test("création : un danger (gaz) donne URGENT et la consigne de sécurité fixe", withDb, async () => {
  const res = await api("POST", "/api/tickets", tenantT, {
    category: "APPLIANCE",
    title: "Odeur de gaz",
    description: "Ça sent le gaz près de la cuisinière",
  });
  assert.equal(res.status, 201);
  const { ticket } = await res.json();
  gasTicket = ticket.id;
  assert.equal(ticket.severity, "URGENT");
  assert.ok(ticket.risk_signals.includes("GAS_SMELL"));
});

test("création : bail d'un autre → 404 ; pas de bail actif → 409 ; rien n'est écrit", withDb, async () => {
  const body = { category: "GENERAL", title: "Ampoule", description: "Ampoule grillée dans l'entrée" };
  assert.equal((await api("POST", "/api/tickets", tenantT, { ...body, lease_id: leaseU })).status, 404);
  assert.equal((await api("POST", "/api/tickets", tenantT, { ...body, lease_id: "pas-un-uuid" })).status, 404);
  const res = await api("POST", "/api/tickets", tenantP, body); // bail PENDING seulement
  assert.equal(res.status, 409);
  assert.equal((await api("POST", "/api/tickets", tenantP, { ...body, lease_id: leaseP })).status, 409);
  assert.equal((await sql("SELECT 1 FROM tickets WHERE lease_id = ANY($1)", [[leaseU, leaseP]])).length, 0);
});

// --- Lectures -----------------------------------------------------------------------

test("liste : chacun voit ses tickets, un autre utilisateur ne voit rien", withDb, async () => {
  for (const who of [adminA, managerA, tenantT]) {
    const res = await api("GET", "/api/tickets", who);
    assert.equal(res.status, 200);
    const mine = ids((await res.json()).tickets);
    assert.ok(mine.includes(leakTicket) && mine.includes(gasTicket));
  }
  for (const who of [adminB, managerB, tenantU]) {
    const list = ids((await (await api("GET", "/api/tickets", who)).json()).tickets);
    assert.ok(!list.includes(leakTicket) && !list.includes(gasTicket));
  }
  const urgent = await (await api("GET", "/api/tickets?severity=URGENT", adminA)).json();
  assert.deepEqual(ids(urgent.tickets), [gasTicket]);
});

test("détail : un autre utilisateur reçoit 404", withDb, async () => {
  assert.equal((await api("GET", `/api/tickets/${leakTicket}`, managerA)).status, 200);
  for (const who of [adminB, managerB, tenantU]) {
    assert.equal((await api("GET", `/api/tickets/${leakTicket}`, who)).status, 404);
  }
});

// --- Cycle de vie ---------------------------------------------------------------------

const move = (ticketId: string, who: AuthUser, body: object) =>
  api("POST", `/api/tickets/${ticketId}/transition`, who, body);

test("passage : un autre utilisateur reçoit 404 et le statut ne change pas", withDb, async () => {
  for (const who of [adminB, managerB, tenantU]) {
    assert.equal((await move(leakTicket, who, { to: "CANCELLED" })).status, 404);
  }
  const [row] = await sql<{ status: string }>("SELECT status FROM tickets WHERE id = $1", [leakTicket]);
  assert.equal(row.status, "OPEN");
});

test("cycle de vie complet, avec un événement par passage", withDb, async () => {
  // Le locataire ouvre la checklist.
  assert.equal((await move(leakTicket, tenantT, { to: "TROUBLESHOOTING" })).status, 200);

  // Le locataire ne planifie pas : 409 INVALID_TRANSITION.
  let res = await move(leakTicket, tenantT, { to: "SCHEDULED" });
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error.code, "INVALID_TRANSITION");

  // Planifier demande technicien et créneau.
  assert.equal((await move(leakTicket, managerA, { to: "SCHEDULED" })).status, 400);
  res = await move(leakTicket, managerA, {
    to: "SCHEDULED",
    technician_name: "Youssef (plombier)",
    technician_phone: "0600000000",
    scheduled_for: "2026-12-09T10:00:00+01:00",
  });
  assert.equal(res.status, 200);
  let detail = await res.json();
  assert.equal(detail.ticket.status, "SCHEDULED");
  assert.equal(detail.ticket.technician_name, "Youssef (plombier)");
  assert.equal(new Date(detail.ticket.scheduled_for).toISOString(), "2026-12-09T09:00:00.000Z");

  // Le locataire ne peut plus annuler une fois planifié.
  assert.equal((await move(leakTicket, tenantT, { to: "CANCELLED" })).status, 409);

  assert.equal((await move(leakTicket, adminA, { to: "IN_PROGRESS" })).status, 200);
  assert.equal((await move(leakTicket, managerA, { to: "RESOLVED" })).status, 400); // note obligatoire
  assert.equal((await move(leakTicket, managerA, { to: "RESOLVED", note: "Joint du siphon changé" })).status, 200);
  res = await move(leakTicket, managerA, { to: "CLOSED" });
  assert.equal(res.status, 200);
  detail = await res.json();
  assert.deepEqual(detail.allowed_transitions, []); // CLOSED est définitif

  assert.equal((await move(leakTicket, adminA, { to: "IN_PROGRESS" })).status, 409);

  const steps = detail.events
    .filter((e: { type: string }) => e.type === "STATUS_CHANGE")
    .map((e: { to_status: string }) => e.to_status);
  assert.deepEqual(steps, ["OPEN", "TROUBLESHOOTING", "SCHEDULED", "IN_PROGRESS", "RESOLVED", "CLOSED"]);
  const resolved = detail.events.find((e: { to_status: string }) => e.to_status === "RESOLVED");
  assert.equal(resolved.data.note, "Joint du siphon changé");
  assert.equal(resolved.actor_id, managerA.id);
});

// --- Gravité et affectation -------------------------------------------------------------

test("gravité : le personnel corrige (STAFF + événement), un autre reçoit 404, ticket clos → 409", withDb, async () => {
  const fix = (ticketId: string, who: AuthUser) =>
    api("PATCH", `/api/tickets/${ticketId}/severity`, who, { severity: "HIGH", reason: "Robinet fermé, plus d'odeur" });
  for (const who of [adminB, managerB]) assert.equal((await fix(gasTicket, who)).status, 404);

  const res = await fix(gasTicket, managerA);
  assert.equal(res.status, 200);
  const { ticket, events } = await res.json();
  assert.equal(ticket.severity, "HIGH");
  assert.equal(ticket.severity_source, "STAFF");
  const last = events.at(-1);
  assert.equal(last.type, "SEVERITY_CHANGE");
  assert.deepEqual(last.data, { from: "URGENT", to: "HIGH", reason: "Robinet fermé, plus d'odeur" });

  assert.equal((await fix(leakTicket, adminA)).status, 409); // CLOSED
});

test("affectation : le personnel change le créneau (événement ASSIGNMENT), un autre reçoit 404", withDb, async () => {
  const body = { technician_name: "Karim (électricien)", scheduled_for: "2026-12-10T14:00:00Z" };
  for (const who of [adminB, managerB]) {
    assert.equal((await api("PATCH", `/api/tickets/${gasTicket}/assignment`, who, body)).status, 404);
  }
  const res = await api("PATCH", `/api/tickets/${gasTicket}/assignment`, adminA, body);
  assert.equal(res.status, 200);
  const { ticket, events } = await res.json();
  assert.equal(ticket.technician_name, "Karim (électricien)");
  assert.equal(ticket.status, "OPEN"); // pas un passage de statut
  assert.equal(events.at(-1).type, "ASSIGNMENT");
  assert.deepEqual(Object.keys(events.at(-1).data).sort(), ["scheduled_for", "technician_name"]);
});

test("annulation : le locataire annule son ticket OPEN, puis plus rien n'est possible", withDb, async () => {
  assert.equal((await move(gasTicket, tenantU, { to: "CANCELLED" })).status, 404);
  const res = await move(gasTicket, tenantT, { to: "CANCELLED" });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).ticket.status, "CANCELLED");
  assert.equal((await move(gasTicket, adminA, { to: "SCHEDULED", technician_name: "X" })).status, 409);
  assert.equal((await api("PATCH", `/api/tickets/${gasTicket}/assignment`, adminA, { technician_name: "Y" })).status, 409);
});
