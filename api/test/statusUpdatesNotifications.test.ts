import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";

import { app } from "../src/app";
import { pool } from "../src/db";
import { signToken, type AuthUser, type Role } from "../src/auth/jwt";
import type { AiConfig } from "../src/ai/client";
import { draftStatusUpdate, formatSlot } from "../src/ai/statusUpdate";

// Messages de suivi (brouillon → relecture → publication) et notifications in-app.
// 1) Sans base : le brouillon de l'IA contre un faux Flask (repli, horaire inventé).
// 2) Avec base (TEST_DATABASE_URL, branche Neon de test) : routes, cloisonnement, déclencheurs.
//    Flask n'est pas appelé (test/setup.ts) : les brouillons viennent du gabarit (FALLBACK).
const DB = Boolean(process.env.TEST_DATABASE_URL);
const withDb = { skip: DB ? false : "TEST_DATABASE_URL absent" };

// --- 1) Brouillon de l'IA, contre un faux Flask ------------------------------------------

type Handler = (req: IncomingMessage, res: ServerResponse) => void;
let handler: Handler = (_req, res) => res.end();
const fake = createServer((req, res) => handler(req, res));
fake.listen(0);
// Délai large (5 s) : une 1re requête lente (PC Windows) ne doit pas faire passer une réponse valide en repli.
const aiConfig = (): AiConfig => ({
  url: `http://localhost:${(fake.address() as AddressInfo).port}`,
  key: "test-key",
  timeoutMs: 5000,
});
const json = (body: unknown, status = 200): Handler => (_req, res) => {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
};

const scheduled = {
  reference: "RW-0042",
  title: "Fuite sous l'évier",
  from_status: "TROUBLESHOOTING" as const,
  to_status: "SCHEDULED" as const,
  technician_name: "Youssef (plombier)",
  scheduled_for: "mercredi 9 décembre à 10:00",
};

test("brouillon : réponse valide de l'IA gardée (source AI)", async () => {
  handler = json({ title: "Intervention planifiée", message: "Youssef (plombier) passera mercredi 9 décembre à 10 h." });
  const d = await draftStatusUpdate(scheduled, aiConfig());
  assert.equal(d.source, "AI");
  assert.equal(d.title, "Intervention planifiée");
});

test("brouillon : sans créneau, un message de l'IA qui donne une heure est refusé (gabarit)", async () => {
  handler = json({ title: "Intervention planifiée", message: "Le technicien passera demain à 14h, merci d'être présent." });
  const input = { ...scheduled, scheduled_for: null };
  const d = await draftStatusUpdate(input, aiConfig());
  assert.equal(d.source, "FALLBACK");
  assert.doesNotMatch(d.message, /14/);
});

test("brouillon : erreur, JSON hors contrat ou IA non configurée → gabarit, jamais d'exception", async () => {
  for (const h of [json({ error: { code: "AI_ERROR", message: "x" } }, 502), json({ title: "x" }), ((_q, r) => r.end("??")) as Handler]) {
    handler = h;
    assert.equal((await draftStatusUpdate(scheduled, aiConfig())).source, "FALLBACK");
  }
  const offline = await draftStatusUpdate(scheduled, { url: null, key: null, timeoutMs: 300 });
  assert.equal(offline.source, "FALLBACK");
  assert.match(offline.message, /RW-0042/);
  assert.match(offline.message, /Youssef/);
});

// Le Maroc est revenu à GMT (UTC+0) le 20 septembre 2026 : 10:00Z = 10:00 au Maroc,
// quelle que soit la version des données de fuseau de la machine (voir formatSlot).
test("créneau mis en forme à l'heure du Maroc", () => {
  assert.equal(formatSlot("2026-12-09T10:00:00Z"), "mercredi 9 décembre à 10:00");
  assert.equal(formatSlot(null), null);
});

// --- 2) Routes, avec base -------------------------------------------------------------------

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
  adminA = await makeUser("ADMIN", "su-admin-a");
  adminB = await makeUser("ADMIN", "su-admin-b");
  managerA = await makeUser("MANAGER", "su-manager-a"); // affecté aux biens d'adminA
  managerB = await makeUser("MANAGER", "su-manager-b"); // affecté à rien
  tenantT = await makeUser("TENANT", "su-tenant-t"); // bail chez adminA
  tenantU = await makeUser("TENANT", "su-tenant-u"); // bail chez adminB
  leaseT = await makeLease(adminA.id, `SU-A-${run}`, tenantT.id);
  leaseU = await makeLease(adminB.id, `SU-B-${run}`, tenantU.id);
  await sql("INSERT INTO property_managers (property_id, user_id) SELECT id, $2 FROM properties WHERE owner_id = $1", [
    adminA.id,
    managerA.id,
  ]);
});

after(async () => {
  try {
    if (DB && users.length) {
      const leaseIds = [leaseT, leaseU].filter(Boolean);
      // status_updates, ticket_events et checklists partent avec leur ticket ; notifications avec l'utilisateur.
      await sql("DELETE FROM tickets WHERE lease_id = ANY($1)", [leaseIds]);
      await sql(
        "DELETE FROM payments WHERE rent_period_id IN (SELECT id FROM rent_periods WHERE lease_id = ANY($1))",
        [leaseIds],
      );
      await sql("DELETE FROM rent_periods WHERE lease_id = ANY($1)", [leaseIds]);
      await sql("DELETE FROM audit_logs WHERE actor_id = ANY($1)", [users]);
      await sql("DELETE FROM leases WHERE id = ANY($1)", [leaseIds]);
      await sql("DELETE FROM properties WHERE owner_id = ANY($1)", [users]);
      await sql("DELETE FROM users WHERE id = ANY($1)", [users]);
    }
  } finally {
    server.close();
    fake.close();
    await pool.end();
  }
});

interface Notification {
  id: string;
  type: string;
  title: string;
  body: string;
  link: string | null;
  read_at: string | null;
}
async function notificationsOf(who: AuthUser): Promise<Notification[]> {
  const res = await api("GET", "/api/notifications", who);
  assert.equal(res.status, 200);
  return (await res.json()).notifications;
}

// --- Sans base : rôle et :id ------------------------------------------------------------------

const someAdmin: AuthUser = { id: "00000000-0000-4000-8000-000000000001", role: "ADMIN" };
const someTenant: AuthUser = { id: "00000000-0000-4000-8000-000000000002", role: "TENANT" };
const someId = "00000000-0000-4000-8000-000000000003";

test("sans jeton : 401 ; le locataire ne modifie ni ne publie : 403 ; :id mal formé : 404", async () => {
  assert.equal((await api("GET", "/api/notifications", null)).status, 401);
  assert.equal((await api("PATCH", `/api/tickets/${someId}/updates/${someId}`, someTenant, { title: "x" })).status, 403);
  assert.equal((await api("POST", `/api/tickets/${someId}/updates/${someId}/publish`, someTenant)).status, 403);
  assert.equal((await api("POST", `/api/tickets/${someId}/notes`, someTenant, { note: "x" })).status, 403);
  assert.equal((await api("POST", `/api/tickets/${someId}/updates/abc/publish`, someAdmin)).status, 404);
  assert.equal((await api("PATCH", "/api/notifications/abc/read", someTenant)).status, 404);
});

// --- Tickets : notifications du personnel ------------------------------------------------------

let leakTicket: string;
let gasTicket: string;

test("nouveau ticket : le personnel du bien est notifié (URGENT à part), personne d'autre", withDb, async () => {
  let res = await api("POST", "/api/tickets", tenantT, {
    category: "APPLIANCE",
    title: "Odeur de gaz",
    description: "Ça sent le gaz près de la cuisinière",
  });
  assert.equal(res.status, 201);
  gasTicket = (await res.json()).ticket.id;
  res = await api("POST", "/api/tickets", tenantT, {
    category: "PLUMBING",
    title: "Fuite sous l'évier",
    description: "De l'eau coule sous l'évier de la cuisine",
  });
  leakTicket = (await res.json()).ticket.id;

  for (const who of [adminA, managerA]) {
    const list = await notificationsOf(who);
    const urgent = list.find((n) => n.link === `/manage/tickets/${gasTicket}`);
    const normal = list.find((n) => n.link === `/manage/tickets/${leakTicket}`);
    assert.equal(urgent?.type, "TICKET_URGENT");
    assert.match(urgent!.title, /URGENT RW-\d{4,}/);
    assert.equal(normal?.type, "TICKET_NEW");
  }
  for (const who of [adminB, managerB, tenantT, tenantU]) {
    assert.equal((await notificationsOf(who)).length, 0);
  }
});

test("le locataire passe son ticket en vérification : personnel notifié, pas de brouillon", withDb, async () => {
  assert.equal((await api("POST", `/api/tickets/${leakTicket}/transition`, tenantT, { to: "TROUBLESHOOTING" })).status, 200);
  const list = await notificationsOf(managerA);
  assert.ok(list.some((n) => n.type === "TICKET_UPDATE" && n.title.includes("en vérification")));
  const { updates } = await (await api("GET", `/api/tickets/${leakTicket}/updates`, adminA)).json();
  assert.equal(updates.length, 0);
});

// --- Messages de suivi -------------------------------------------------------------------------

let draftId: string;

test("le personnel planifie : brouillon créé (gabarit), invisible pour le locataire", withDb, async () => {
  const res = await api("POST", `/api/tickets/${leakTicket}/transition`, managerA, {
    to: "SCHEDULED",
    technician_name: "Youssef (plombier)",
    scheduled_for: "2026-12-09T10:00:00+00:00",
  });
  assert.equal(res.status, 200);
  const detail = await res.json();
  assert.equal(detail.updates.length, 1); // le personnel voit le brouillon dans le détail
  const draft = detail.updates[0];
  draftId = draft.id;
  assert.equal(draft.is_published, false);
  assert.equal(draft.source, "FALLBACK");
  assert.match(draft.body, /mercredi 9 décembre à 10:00/);
  assert.match(draft.body, /Youssef \(plombier\)/);
  // Lié à l'événement du passage.
  const [event] = await sql<{ to_status: string }>("SELECT to_status FROM ticket_events WHERE id = $1", [draft.event_id]);
  assert.equal(event.to_status, "SCHEDULED");

  // Le locataire ne voit pas le brouillon, ni dans la liste ni dans le détail, et n'est pas notifié.
  assert.deepEqual((await (await api("GET", `/api/tickets/${leakTicket}/updates`, tenantT)).json()).updates, []);
  assert.deepEqual((await (await api("GET", `/api/tickets/${leakTicket}`, tenantT)).json()).updates, []);
  assert.equal((await notificationsOf(tenantT)).length, 0);
});

test("messages de suivi : un autre utilisateur reçoit 404 (lire, modifier, publier)", withDb, async () => {
  for (const who of [adminB, managerB, tenantU]) {
    assert.equal((await api("GET", `/api/tickets/${leakTicket}/updates`, who)).status, 404);
  }
  for (const who of [adminB, managerB]) {
    assert.equal((await api("PATCH", `/api/tickets/${leakTicket}/updates/${draftId}`, who, { title: "Pirate" })).status, 404);
    assert.equal((await api("POST", `/api/tickets/${leakTicket}/updates/${draftId}/publish`, who)).status, 404);
  }
  // Le bon message, mais par l'URL d'un autre ticket : 404.
  assert.equal((await api("POST", `/api/tickets/${gasTicket}/updates/${draftId}/publish`, adminA)).status, 404);
  const [row] = await sql<{ title: string; is_published: boolean }>(
    "SELECT title, is_published FROM status_updates WHERE id = $1",
    [draftId],
  );
  assert.notEqual(row.title, "Pirate");
  assert.equal(row.is_published, false);
});

test("modifier le brouillon : source STAFF ; corps vide : 400", withDb, async () => {
  assert.equal((await api("PATCH", `/api/tickets/${leakTicket}/updates/${draftId}`, adminA, {})).status, 400);
  const res = await api("PATCH", `/api/tickets/${leakTicket}/updates/${draftId}`, adminA, {
    body: "Youssef (plombier) passera mercredi 9 décembre à 10:00. Merci de laisser l'accès à la cuisine.",
  });
  assert.equal(res.status, 200);
  const { update } = await res.json();
  assert.equal(update.source, "STAFF");
  assert.match(update.body, /accès à la cuisine/);
  assert.equal(update.title, "Intervention planifiée"); // champ absent : inchangé
});

test("publier : le locataire le voit et reçoit une notification ; republier ou modifier : 409", withDb, async () => {
  const res = await api("POST", `/api/tickets/${leakTicket}/updates/${draftId}/publish`, managerA);
  assert.equal(res.status, 200);
  const { update } = await res.json();
  assert.equal(update.is_published, true);
  assert.equal(update.published_by, managerA.id);

  const seen = (await (await api("GET", `/api/tickets/${leakTicket}/updates`, tenantT)).json()).updates;
  assert.deepEqual(seen.map((u: { id: string }) => u.id), [draftId]);
  const [n] = await notificationsOf(tenantT);
  assert.equal(n.type, "TICKET_UPDATE");
  assert.match(n.title, /Intervention planifiée/);
  assert.match(n.body, /accès à la cuisine/);
  assert.equal(n.link, `/portal/tickets/${leakTicket}`);

  assert.equal((await api("POST", `/api/tickets/${leakTicket}/updates/${draftId}/publish`, adminA)).status, 409);
  assert.equal((await api("PATCH", `/api/tickets/${leakTicket}/updates/${draftId}`, adminA, { title: "Autre" })).status, 409);
  assert.equal((await notificationsOf(tenantT)).length, 1); // pas de 2e notification
});

test("changer de créneau ou ajouter une note : un nouveau brouillon ; autre utilisateur : 404", withDb, async () => {
  let res = await api("PATCH", `/api/tickets/${leakTicket}/assignment`, adminA, { scheduled_for: "2026-12-10T15:30:00+00:00" });
  assert.equal(res.status, 200);
  let { updates } = await res.json();
  assert.equal(updates.length, 2);
  assert.match(updates[0].body, /jeudi 10 décembre à 15:30/);

  for (const who of [adminB, managerB]) {
    assert.equal((await api("POST", `/api/tickets/${leakTicket}/notes`, who, { note: "x" })).status, 404);
  }
  assert.equal((await api("POST", `/api/tickets/${leakTicket}/notes`, adminA, {})).status, 400);
  res = await api("POST", `/api/tickets/${leakTicket}/notes`, managerA, { note: "Pièce commandée, arrivée prévue jeudi." });
  assert.equal(res.status, 201);
  const detail = await res.json();
  updates = detail.updates;
  assert.equal(updates.length, 3);
  assert.match(updates[0].body, /Pièce commandée/);
  assert.ok(detail.events.some((e: { type: string }) => e.type === "NOTE"));
});

test("le personnel annule : le locataire est notifié tout de suite, sans brouillon", withDb, async () => {
  const res = await api("POST", `/api/tickets/${gasTicket}/transition`, adminA, { to: "CANCELLED", note: "Doublon" });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).updates.length, 0);
  const cancelled = (await notificationsOf(tenantT)).find((n) => n.link === `/portal/tickets/${gasTicket}`);
  assert.equal(cancelled?.title, "Demande annulée");
  assert.match(cancelled!.body, /Doublon/);
});

// --- Loyers ----------------------------------------------------------------------------------------

test("loyer créé puis payé : le locataire reçoit RENT_DUE puis RENT_PAID ; personne d'autre", withDb, async () => {
  const month = new Date().toISOString().slice(0, 7);
  let res = await api("POST", `/api/leases/${leaseT}/rent-periods`, managerA, { period_month: month });
  assert.equal(res.status, 201);
  const period = (await res.json()).rent_period;
  let [n] = await notificationsOf(tenantT);
  assert.equal(n.type, "RENT_DUE");
  assert.match(n.body, /4\s500,00 MAD/);

  const today = new Date().toISOString().slice(0, 10);
  res = await api("POST", `/api/rent-periods/${period.id}/payments`, adminA, { amount: 1500, paid_on: today });
  assert.equal(res.status, 201);
  [n] = await notificationsOf(tenantT);
  assert.equal(n.type, "RENT_PAID");
  assert.equal(n.title, "Paiement partiel enregistré");
  assert.match(n.body, /Reste à payer : 3\s000,00 MAD/);

  await api("POST", `/api/rent-periods/${period.id}/payments`, adminA, { amount: 3000, paid_on: today });
  [n] = await notificationsOf(tenantT);
  assert.equal(n.title, "Loyer payé");
  assert.equal((await notificationsOf(tenantU)).length, 0);
});

// --- Routes des notifications ----------------------------------------------------------------------

test("notifications : marquer lue ; celle d'un autre utilisateur : 404 ; tout marquer lu", withDb, async () => {
  let res = await api("GET", "/api/notifications?unread=true", tenantT);
  const body = await res.json();
  assert.ok(body.unread_count >= 4);
  assert.equal(body.notifications.length, body.unread_count);
  const first: Notification = body.notifications[0];

  assert.equal((await api("GET", "/api/notifications?unread=oui", tenantT)).status, 400);
  for (const who of [tenantU, adminA, managerB]) {
    assert.equal((await api("PATCH", `/api/notifications/${first.id}/read`, who)).status, 404);
  }
  res = await api("PATCH", `/api/notifications/${first.id}/read`, tenantT);
  assert.equal(res.status, 200);
  assert.ok((await res.json()).notification.read_at);

  // read-all d'un autre utilisateur ne touche pas aux notifications de tenantT.
  await api("POST", "/api/notifications/read-all", tenantU);
  res = await api("GET", "/api/notifications", tenantT);
  assert.equal((await res.json()).unread_count, body.unread_count - 1);

  res = await api("POST", "/api/notifications/read-all", tenantT);
  assert.equal((await res.json()).updated, body.unread_count - 1);
  assert.equal((await (await api("GET", "/api/notifications?unread=true", tenantT)).json()).notifications.length, 0);
});
