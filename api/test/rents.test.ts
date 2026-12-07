import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";

import { app } from "../src/app";
import { pool } from "../src/db";
import { signToken, type AuthUser, type Role } from "../src/auth/jwt";

// Loyers et paiements.
// Les tests marqués withDb tournent sur TEST_DATABASE_URL (branche Neon de test, voir test/setup.ts),
// avec leurs propres données fictives, supprimées à la fin. Sans TEST_DATABASE_URL, ils sont sautés.
const DB = Boolean(process.env.TEST_DATABASE_URL);
const withDb = { skip: DB ? false : "TEST_DATABASE_URL absent" };

const server = app.listen(0);
const base = `http://localhost:${(server.address() as AddressInfo).port}`;
const run = randomUUID().slice(0, 8); // évite les collisions d'e-mails entre deux lancements

function api(method: string, path: string, who: AuthUser | null, body?: unknown) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (who) headers.Authorization = `Bearer ${signToken(who)}`;
  return fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}

async function sql<T = Record<string, unknown>>(query: string, params: unknown[] = []): Promise<T[]> {
  return (await pool.query(query, params)).rows as T[];
}

// Mois relatifs à aujourd'hui (AAAA-MM), pour que les tests restent justes quel que soit le jour.
function month(offset: number): string {
  const d = new Date();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + offset);
  return d.toISOString().slice(0, 7);
}
const LAST_MONTH = month(-1); // échéance + délai de grâce passés : OVERDUE si pas tout payé
const NEXT_MONTH = month(1);

// --- Données de test ------------------------------------------------------------

let adminA: AuthUser, adminB: AuthUser, managerA: AuthUser, managerB: AuthUser, tenantT: AuthUser, tenantU: AuthUser;
let leaseT: string, leaseU: string, leasePending: string;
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
    "INSERT INTO properties (owner_id, name, address, city) VALUES ($1, $2, '1 rue Test', 'Casablanca') RETURNING id",
    [ownerId, `Résidence ${label}`],
  );
  const [{ id: unitId }] = await sql<{ id: string }>(
    "INSERT INTO units (property_id, label) VALUES ($1, $2) RETURNING id",
    [propertyId, label],
  );
  const [{ id }] = await sql<{ id: string }>(
    `INSERT INTO leases (unit_id, tenant_id, start_date, end_date, status, monthly_rent, due_day, grace_days)
     VALUES ($1, $2, '2025-01-01', '2030-12-31', $3, 4500, 5, 5) RETURNING id`,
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
  tenantT = await makeUser("TENANT", "tenant-t");
  tenantU = await makeUser("TENANT", "tenant-u");

  leaseT = await makeLease(adminA.id, `A1-${run}`, tenantT.id, "ACTIVE");
  leasePending = await makeLease(adminA.id, `A2-${run}`, tenantT.id, "PENDING");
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
      // Ordre imposé par les clés étrangères (pas de cascade sur loyers et paiements, migration 003).
      const leaseIds = [leaseT, leasePending, leaseU].filter(Boolean);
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
    await pool.end();
  }
});

const ids = (list: Array<{ id: string }>) => list.map((x) => x.id);

// --- Sans base : rôle et validation, vérifiés avant toute requête SQL ---------------

const someAdmin: AuthUser = { id: "00000000-0000-4000-8000-000000000001", role: "ADMIN" };
const someTenant: AuthUser = { id: "00000000-0000-4000-8000-000000000002", role: "TENANT" };
const someId = "00000000-0000-4000-8000-000000000003";

test("sans jeton : 401 ; le locataire n'écrit rien : 403", async () => {
  assert.equal((await api("GET", "/api/rent-periods", null)).status, 401);
  assert.equal((await api("POST", `/api/leases/${someId}/rent-periods`, someTenant, {})).status, 403);
  assert.equal((await api("POST", `/api/rent-periods/${someId}/payments`, someTenant, {})).status, 403);
  assert.equal((await api("PATCH", `/api/rent-periods/${someId}`, someTenant, { note: "x" })).status, 403);
});

test("id d'URL mal formé : 404, jamais 500 (validateId)", async () => {
  for (const path of ["/api/rent-periods/abc", "/api/leases/abc/rent-periods"]) {
    const res = await api("GET", path, someAdmin);
    assert.equal(res.status, 404);
    assert.equal((await res.json()).error.code, "NOT_FOUND");
  }
});

test("champs invalides : 400 au format du projet", async () => {
  for (const bad of [{}, { period_month: "2026-13" }, { period_month: "2026-12-01" }]) {
    const res = await api("POST", `/api/leases/${someId}/rent-periods`, someAdmin, bad);
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error.code, "VALIDATION_ERROR");
  }
  const pay = (body: object) => api("POST", `/api/rent-periods/${someId}/payments`, someAdmin, body);
  assert.equal((await pay({ amount: 0, paid_on: "2026-12-01" })).status, 400);
  assert.equal((await pay({ amount: 100, paid_on: "2026-02-30" })).status, 400);
  assert.equal((await api("GET", "/api/rent-periods?status=LATE", someAdmin)).status, 400);
  assert.equal((await api("PATCH", `/api/rent-periods/${someId}`, someAdmin, {})).status, 400);
});

// --- Création d'un loyer --------------------------------------------------------------

let rentT: string; // loyer du mois dernier sur le bail de tenantT

test("création de loyer : un autre utilisateur reçoit 404 et rien n'est écrit", withDb, async () => {
  for (const who of [adminB, managerB]) {
    const res = await api("POST", `/api/leases/${leaseT}/rent-periods`, who, { period_month: LAST_MONTH });
    assert.equal(res.status, 404);
  }
  assert.equal((await sql("SELECT 1 FROM rent_periods WHERE lease_id = $1", [leaseT])).length, 0);
});

test("création de loyer : un mois à la fois, échéance et montant pris dans le bail", withDb, async () => {
  const res = await api("POST", `/api/leases/${leaseT}/rent-periods`, managerA, { period_month: LAST_MONTH });
  assert.equal(res.status, 201);
  const { rent_period } = await res.json();
  assert.equal(rent_period.period_month, `${LAST_MONTH}-01`);
  assert.equal(rent_period.due_date, `${LAST_MONTH}-05`); // due_day = 5
  assert.equal(rent_period.amount_due, 4500); // nombre, loyer du bail
  assert.equal(rent_period.amount_paid, 0);
  assert.equal(rent_period.status, "OVERDUE"); // calculé à la lecture : échéance + 5 jours passés
  assert.equal(rent_period.tenant_id, tenantT.id);
  rentT = rent_period.id;

  const logs = await sql(
    "SELECT 1 FROM audit_logs WHERE entity_type = 'LEASE' AND entity_id = $1 AND action = 'RENT_PERIOD_CREATE'",
    [leaseT],
  );
  assert.equal(logs.length, 1);
});

test("création de loyer : doublon, mois futur, hors bail ou bail en attente → 409", withDb, async () => {
  const create = (leaseId: string, period_month: string) =>
    api("POST", `/api/leases/${leaseId}/rent-periods`, adminA, { period_month });
  assert.equal((await create(leaseT, LAST_MONTH)).status, 409); // déjà créé
  assert.equal((await create(leaseT, NEXT_MONTH)).status, 409); // jamais d'avance
  assert.equal((await create(leaseT, "2024-12")).status, 409); // avant le début du bail
  assert.equal((await create(leasePending, LAST_MONTH)).status, 409); // bail PENDING
});

// --- Lectures ---------------------------------------------------------------------------

test("lecture des loyers : le locataire voit les siens, un autre utilisateur reçoit 404", withDb, async () => {
  const mine = await api("GET", `/api/leases/${leaseT}/rent-periods`, tenantT);
  assert.equal(mine.status, 200);
  assert.deepEqual(ids((await mine.json()).rent_periods), [rentT]);
  assert.equal((await api("GET", `/api/rent-periods/${rentT}`, tenantT)).status, 200);

  for (const who of [tenantU, adminB, managerB]) {
    assert.equal((await api("GET", `/api/leases/${leaseT}/rent-periods`, who)).status, 404);
    assert.equal((await api("GET", `/api/rent-periods/${rentT}`, who)).status, 404);
    const list = await (await api("GET", "/api/rent-periods", who)).json();
    assert.ok(!ids(list.rent_periods).includes(rentT));
  }
});

test("liste filtrée par statut calculé", withDb, async () => {
  const overdue = await (await api("GET", "/api/rent-periods?status=OVERDUE", adminA)).json();
  assert.ok(ids(overdue.rent_periods).includes(rentT));
  const paid = await (await api("GET", "/api/rent-periods?status=PAID", adminA)).json();
  assert.ok(!ids(paid.rent_periods).includes(rentT));
});

// --- Paiements ----------------------------------------------------------------------------

test("paiement : un autre utilisateur reçoit 404 et rien n'est écrit", withDb, async () => {
  for (const who of [adminB, managerB]) {
    const res = await api("POST", `/api/rent-periods/${rentT}/payments`, who, { amount: 100, paid_on: `${LAST_MONTH}-10` });
    assert.equal(res.status, 404);
  }
  assert.equal((await sql("SELECT 1 FROM payments WHERE rent_period_id = $1", [rentT])).length, 0);
});

test("paiement partiel puis complet : amount_paid recalculé, statut à jour, audit PAYMENT", withDb, async () => {
  const pay = (amount: number, paid_on = `${LAST_MONTH}-10`) =>
    api("POST", `/api/rent-periods/${rentT}/payments`, managerA, { amount, paid_on, reference: "VIR-001" });

  const first = await pay(1000.5);
  assert.equal(first.status, 201);
  const body = await first.json();
  assert.equal(body.payment.amount, 1000.5);
  assert.equal(body.payment.recorded_by, managerA.id); // pris dans le jeton, jamais dans le corps
  assert.equal(body.rent_period.amount_paid, 1000.5);
  assert.equal(body.rent_period.status, "OVERDUE"); // un acompte après le délai reste en retard

  assert.equal((await pay(3500)).status, 409); // dépasse le reste à payer (3499.50)
  const tomorrow = new Date(Date.now() + 86_400_000 * 2).toISOString().slice(0, 10);
  assert.equal((await pay(10, tomorrow)).status, 400); // date future

  const last = await pay(3499.5);
  assert.equal(last.status, 201);
  assert.equal((await last.json()).rent_period.status, "PAID");

  const detail = await (await api("GET", `/api/rent-periods/${rentT}`, tenantT)).json();
  assert.equal(detail.payments.length, 2);
  assert.equal(detail.rent_period.amount_paid, 4500);

  const logs = await sql(
    `SELECT 1 FROM audit_logs a JOIN payments pay ON pay.id = a.entity_id
      WHERE a.entity_type = 'PAYMENT' AND a.action = 'CREATE' AND pay.rent_period_id = $1`,
    [rentT],
  );
  assert.equal(logs.length, 2);
});

// --- Correction ---------------------------------------------------------------------------

test("correction d'un loyer : un autre utilisateur reçoit 404, montant jamais sous le payé", withDb, async () => {
  for (const who of [adminB, managerB]) {
    assert.equal((await api("PATCH", `/api/rent-periods/${rentT}`, who, { note: "piraté" })).status, 404);
  }
  const [row] = await sql<{ note: string | null }>("SELECT note FROM rent_periods WHERE id = $1", [rentT]);
  assert.equal(row.note, null);

  assert.equal((await api("PATCH", `/api/rent-periods/${rentT}`, adminA, { amount_due: 4000 })).status, 409);

  const res = await api("PATCH", `/api/rent-periods/${rentT}`, adminA, { note: "Payé en deux fois" });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).rent_period.note, "Payé en deux fois");
  const logs = await sql(
    "SELECT 1 FROM audit_logs WHERE entity_id = $1 AND action = 'RENT_PERIOD_UPDATE'",
    [leaseT],
  );
  assert.equal(logs.length, 1);
});

test("deux paiements en même temps : le verrou FOR UPDATE empêche de payer deux fois", withDb, async () => {
  const created = await api("POST", `/api/leases/${leaseT}/rent-periods`, adminA, { period_month: month(0) });
  assert.equal(created.status, 201);
  const { rent_period } = await created.json();
  const today = new Date().toISOString().slice(0, 10);
  const pay = () => api("POST", `/api/rent-periods/${rent_period.id}/payments`, adminA, { amount: 3000, paid_on: today });

  // 3000 + 3000 dépasse 4500 : un seul des deux paiements simultanés doit passer.
  const statuses = (await Promise.all([pay(), pay()])).map((r) => r.status).sort();
  assert.deepEqual(statuses, [201, 409]);
  const [row] = await sql<{ amount_paid: string }>("SELECT amount_paid FROM rent_periods WHERE id = $1", [rent_period.id]);
  assert.equal(Number(row.amount_paid), 3000);
});

test("le bail d'un autre bien n'est pas touché", withDb, async () => {
  assert.equal((await sql("SELECT 1 FROM rent_periods WHERE lease_id = $1", [leaseU])).length, 0);
});
