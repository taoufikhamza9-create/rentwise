import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";

import { app } from "../src/app";
import { pool } from "../src/db";
import { signToken, type AuthUser, type Role } from "../src/auth/jwt";

// Biens, affectations, logements et baux.
// Les tests marqués « base » tournent sur TEST_DATABASE_URL (branche Neon de test, voir test/setup.ts),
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

// --- Données de test ------------------------------------------------------------

let adminA: AuthUser, adminB: AuthUser, managerA: AuthUser, managerB: AuthUser, tenantT: AuthUser, tenantU: AuthUser;
let propA: string, propB: string, unitA1: string, unitB1: string;
const users: string[] = [];

async function makeUser(role: Role, name: string): Promise<AuthUser> {
  const [row] = await sql<{ id: string }>(
    "INSERT INTO users (email, password_hash, full_name, role) VALUES ($1, 'x', $2, $3) RETURNING id",
    [`${name}-${run}@example.com`, `${name} Test`, role],
  );
  users.push(row.id);
  return { id: row.id, role };
}

before(async () => {
  if (!DB) return;
  adminA = await makeUser("ADMIN", "admin-a");
  adminB = await makeUser("ADMIN", "admin-b");
  managerA = await makeUser("MANAGER", "manager-a");
  managerB = await makeUser("MANAGER", "manager-b");
  tenantT = await makeUser("TENANT", "tenant-t");
  tenantU = await makeUser("TENANT", "tenant-u");

  [{ id: propA }] = await sql<{ id: string }>(
    "INSERT INTO properties (owner_id, name, address, city) VALUES ($1, 'Résidence A', '1 rue A', 'Casablanca') RETURNING id",
    [adminA.id],
  );
  [{ id: propB }] = await sql<{ id: string }>(
    "INSERT INTO properties (owner_id, name, address, city) VALUES ($1, 'Résidence B', '2 rue B', 'Rabat') RETURNING id",
    [adminB.id],
  );
  await sql("INSERT INTO property_managers (property_id, user_id) VALUES ($1, $2)", [propA, managerA.id]);
  [{ id: unitA1 }] = await sql<{ id: string }>(
    "INSERT INTO units (property_id, label) VALUES ($1, 'A1') RETURNING id",
    [propA],
  );
  [{ id: unitB1 }] = await sql<{ id: string }>(
    "INSERT INTO units (property_id, label) VALUES ($1, 'B1') RETURNING id",
    [propB],
  );
});

after(async () => {
  try {
    if (DB && users.length) {
      // Ordre imposé par les clés étrangères : journal, baux, biens (logements et affectations en cascade), comptes.
      await sql("DELETE FROM audit_logs WHERE actor_id = ANY($1)", [users]);
      await sql(
        `DELETE FROM leases WHERE unit_id IN (
           SELECT u.id FROM units u JOIN properties p ON p.id = u.property_id WHERE p.owner_id = ANY($1))`,
        [users],
      );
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
const someManager: AuthUser = { id: "00000000-0000-4000-8000-000000000003", role: "MANAGER" };

test("MANAGER : lecture seule, 403 sur l'ajout de logement et sur la création, l'activation, la résiliation de bail", async () => {
  const lease = "00000000-0000-4000-8000-000000000010";
  for (const path of [
    `/api/properties/${lease}/units`,
    "/api/leases",
    `/api/leases/${lease}/activate`,
    `/api/leases/${lease}/terminate`,
  ]) {
    const res = await api("POST", path, someManager, {});
    assert.equal(res.status, 403, path);
    assert.equal((await res.json()).error.code, "FORBIDDEN");
  }
});

test("sans jeton : 401 ; locataire sur les biens : 403", async () => {
  assert.equal((await api("GET", "/api/properties", null)).status, 401);
  assert.equal((await api("GET", "/api/properties", someTenant)).status, 403);
  assert.equal((await api("POST", "/api/leases", someTenant, {})).status, 403);
});

test("champs manquants ou invalides : 400 au format du projet", async () => {
  const res = await api("POST", "/api/properties", someAdmin, { name: "Sans adresse" });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error.code, "VALIDATION_ERROR");

  const lease = {
    unit_id: someAdmin.id, tenant_id: someTenant.id, start_date: "2026-01-01", end_date: "2027-01-01",
    monthly_rent: 4500, due_day: 5,
  };
  for (const bad of [
    { end_date: "2025-12-31" },   // fin avant début
    { start_date: "2026-02-30" }, // date qui n'existe pas
    { due_day: 31 },              // 1 à 28
    { monthly_rent: 0 },
    { monthly_rent: 10.123 },     // 2 décimales au plus
  ]) {
    assert.equal((await api("POST", "/api/leases", someAdmin, { ...lease, ...bad })).status, 400, JSON.stringify(bad));
  }
});

test("id mal formé dans le corps : 404, jamais 500", async () => {
  const res = await api("POST", "/api/leases", someAdmin, {
    unit_id: "pas-un-uuid", tenant_id: someTenant.id, start_date: "2026-01-01", end_date: "2027-01-01",
    monthly_rent: 4500, due_day: 5,
  });
  assert.equal(res.status, 404);
});

test("id d'URL mal formé : 404, jamais 500 (validateId)", async () => {
  for (const path of [
    "/api/properties/abc",
    "/api/leases/abc",
    "/api/leases/abc/activate",
    `/api/properties/${someAdmin.id}/managers/abc`,
  ]) {
    const method = path.endsWith("activate") ? "POST" : path.includes("managers") ? "DELETE" : "GET";
    const res = await api(method, path, someAdmin);
    assert.equal(res.status, 404, path);
    assert.equal((await res.json()).error.code, "NOT_FOUND");
  }
});

// --- Biens ------------------------------------------------------------------------

test("liste des biens : chacun ne voit que les siens", withDb, async () => {
  const list = async (who: AuthUser) => ids((await (await api("GET", "/api/properties", who)).json()).properties);

  const a = await list(adminA);
  assert.ok(a.includes(propA) && !a.includes(propB));
  const m = await list(managerA);
  assert.ok(m.includes(propA) && !m.includes(propB));
  const other = await list(managerB);
  assert.ok(!other.includes(propA) && !other.includes(propB));
});

test("bien d'un autre utilisateur : 404", withDb, async () => {
  for (const who of [adminB, managerB]) {
    assert.equal((await api("GET", `/api/properties/${propA}`, who)).status, 404);
  }
  const res = await api("GET", `/api/properties/${propA}`, adminA);
  assert.equal(res.status, 200);
  const { property } = await res.json();
  assert.deepEqual(ids(property.units), [unitA1]);
  assert.deepEqual(ids(property.managers), [managerA.id]);
});

test("création de bien : ADMIN seulement, propriétaire pris dans le jeton", withDb, async () => {
  const body = { name: "Résidence C", address: "3 rue C", city: "Fès" };
  assert.equal((await api("POST", "/api/properties", managerA, body)).status, 403);

  const res = await api("POST", "/api/properties", adminA, { ...body, owner_id: adminB.id }); // owner_id ignoré
  assert.equal(res.status, 201);
  const { property } = await res.json();
  const [row] = await sql<{ owner_id: string }>("SELECT owner_id FROM properties WHERE id = $1", [property.id]);
  assert.equal(row.owner_id, adminA.id);
  const logs = await sql("SELECT 1 FROM audit_logs WHERE entity_id = $1 AND action = 'CREATE'", [property.id]);
  assert.equal(logs.length, 1);
});

test("modification d'un bien : un autre ADMIN reçoit 404 et rien ne change", withDb, async () => {
  assert.equal((await api("PATCH", `/api/properties/${propA}`, adminB, { name: "Piraté" })).status, 404);
  const [row] = await sql<{ name: string }>("SELECT name FROM properties WHERE id = $1", [propA]);
  assert.equal(row.name, "Résidence A");

  const res = await api("PATCH", `/api/properties/${propA}`, adminA, { city: "Marrakech" });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).property.city, "Marrakech");
});

// --- Affectation des gestionnaires ------------------------------------------------

test("affectation d'un gestionnaire : seul le propriétaire, et seulement un MANAGER", withDb, async () => {
  const assign = (who: AuthUser, userId: string) =>
    api("POST", `/api/properties/${propA}/managers`, who, { user_id: userId });

  assert.equal((await assign(adminB, managerB.id)).status, 404); // bien d'un autre
  assert.equal((await assign(adminA, tenantT.id)).status, 404); // pas un gestionnaire
  assert.equal((await assign(adminA, "abc")).status, 404); // id mal formé
  assert.equal((await assign(managerA, managerB.id)).status, 403); // MANAGER n'affecte pas

  assert.equal((await assign(adminA, managerB.id)).status, 201);
  assert.equal((await assign(adminA, managerB.id)).status, 201); // rejouer ne casse rien
  assert.equal((await api("GET", `/api/properties/${propA}`, managerB)).status, 200);

  const path = `/api/properties/${propA}/managers/${managerB.id}`;
  assert.equal((await api("DELETE", path, adminB)).status, 404);
  assert.equal((await api("DELETE", path, adminA)).status, 204);
  assert.equal((await api("GET", `/api/properties/${propA}`, managerB)).status, 404);
});

// --- Logements --------------------------------------------------------------------

test("ajout d'un logement : ADMIN seulement, 404 hors de ses biens, 409 si le libellé existe", withDb, async () => {
  assert.equal((await api("POST", `/api/properties/${propA}/units`, managerA, { label: "X9" })).status, 403);
  assert.equal((await api("POST", `/api/properties/${propA}/units`, adminB, { label: "X9" })).status, 404);
  assert.equal((await sql("SELECT 1 FROM units WHERE property_id = $1 AND label = 'X9'", [propA])).length, 0);

  const res = await api("POST", `/api/properties/${propA}/units`, adminA, { label: "A2", floor: 1 });
  assert.equal(res.status, 201);
  assert.equal((await res.json()).unit.property_id, propA);
  assert.equal((await api("POST", `/api/properties/${propA}/units`, adminA, { label: "A2" })).status, 409);
});

// --- Baux ---------------------------------------------------------------------------

let leaseT: string; // bail de tenantT sur A1

const LEASE = { start_date: "2026-01-01", end_date: "2028-06-30", monthly_rent: 4500.5, due_day: 5 };

test("création de bail : logement et locataire vérifiés, créé en PENDING", withDb, async () => {
  const create = (who: AuthUser, body: object) => api("POST", "/api/leases", who, { ...LEASE, ...body });

  assert.equal((await create(managerA, { unit_id: unitA1, tenant_id: tenantT.id })).status, 403); // MANAGER : lecture seule
  assert.equal((await create(adminA, { unit_id: unitB1, tenant_id: tenantT.id })).status, 404); // logement d'un autre
  assert.equal((await create(adminA, { unit_id: unitA1, tenant_id: managerB.id })).status, 404); // pas un locataire

  const res = await create(adminA, { unit_id: unitA1, tenant_id: tenantT.id });
  assert.equal(res.status, 201);
  const { lease } = await res.json();
  assert.equal(lease.status, "PENDING");
  assert.equal(lease.start_date, "2026-01-01"); // date en texte, sans décalage d'heure
  assert.equal(lease.monthly_rent, 4500.5); // nombre, pas texte
  assert.equal(lease.unit_label, "A1");
  leaseT = lease.id;

  const logs = await sql("SELECT 1 FROM audit_logs WHERE entity_type = 'LEASE' AND entity_id = $1 AND action = 'CREATE'", [leaseT]);
  assert.equal(logs.length, 1);
});

test("lecture des baux : le locataire voit les siens, les autres reçoivent 404", withDb, async () => {
  const mine = ids((await (await api("GET", "/api/leases", tenantT)).json()).leases);
  assert.deepEqual(mine, [leaseT]);
  const others = ids((await (await api("GET", "/api/leases", tenantU)).json()).leases);
  assert.ok(!others.includes(leaseT));

  for (const who of [tenantU, adminB, managerB]) {
    assert.equal((await api("GET", `/api/leases/${leaseT}`, who)).status, 404);
  }
  for (const who of [tenantT, managerA, adminA]) {
    assert.equal((await api("GET", `/api/leases/${leaseT}`, who)).status, 200);
  }
});

let leaseU: string; // deuxième bail sur A1, pour tenantU

test("activation : PENDING → ACTIVE, refusée si le logement a déjà un bail en cours", withDb, async () => {
  const activate = (who: AuthUser, leaseId: string) => api("POST", `/api/leases/${leaseId}/activate`, who);

  assert.equal((await activate(tenantT, leaseT)).status, 403);
  assert.equal((await activate(managerA, leaseT)).status, 403); // MANAGER : lecture seule
  assert.equal((await activate(adminB, leaseT)).status, 404);

  const res = await activate(adminA, leaseT);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).lease.status, "ACTIVE");
  assert.equal((await activate(adminA, leaseT)).status, 409); // déjà actif

  const second = await api("POST", "/api/leases", adminA, { ...LEASE, unit_id: unitA1, tenant_id: tenantU.id });
  leaseU = (await second.json()).lease.id;
  assert.equal((await activate(adminA, leaseU)).status, 409); // A1 a déjà un bail en cours
  const [row] = await sql<{ status: string }>("SELECT status FROM leases WHERE id = $1", [leaseT]);
  assert.equal(row.status, "ACTIVE"); // le bail en cours n'a pas été expiré à sa place
});

test("activation : l'ancien bail fini du logement passe à EXPIRED dans la même transaction", withDb, async () => {
  const [{ id: unitA3 }] = await sql<{ id: string }>(
    "INSERT INTO units (property_id, label) VALUES ($1, 'A3') RETURNING id",
    [propA],
  );
  // Ancien bail resté ACTIVE dans la colonne, fini en 2025 : la vue l'affiche déjà EXPIRED.
  const [{ id: oldLease }] = await sql<{ id: string }>(
    `INSERT INTO leases (unit_id, tenant_id, start_date, end_date, status, monthly_rent, due_day)
     VALUES ($1, $2, '2024-01-01', '2025-01-01', 'ACTIVE', 3000, 5) RETURNING id`,
    [unitA3, tenantU.id],
  );
  assert.equal((await (await api("GET", `/api/leases/${oldLease}`, adminA)).json()).lease.status, "EXPIRED");

  const created = await api("POST", "/api/leases", adminA, { ...LEASE, unit_id: unitA3, tenant_id: tenantT.id });
  const newLease = (await created.json()).lease.id;
  const res = await api("POST", `/api/leases/${newLease}/activate`, adminA);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).lease.status, "ACTIVE");

  const [old] = await sql<{ status: string }>("SELECT status FROM leases WHERE id = $1", [oldLease]);
  assert.equal(old.status, "EXPIRED"); // écrit dans la colonne, l'index unique est libéré
  const logs = await sql("SELECT 1 FROM audit_logs WHERE entity_id = $1 AND action = 'EXPIRE'", [oldLease]);
  assert.equal(logs.length, 1);
});

test("résiliation : bail en cours → TERMINATED, puis le logement peut reprendre un bail", withDb, async () => {
  const terminate = (who: AuthUser) => api("POST", `/api/leases/${leaseT}/terminate`, who);

  assert.equal((await terminate(tenantT)).status, 403);
  assert.equal((await terminate(managerA)).status, 403); // MANAGER : lecture seule
  assert.equal((await terminate(adminB)).status, 404);
  const res = await terminate(adminA);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).lease.status, "TERMINATED");
  assert.equal((await terminate(adminA)).status, 409); // déjà terminé

  assert.equal((await api("POST", `/api/leases/${leaseU}/activate`, adminA)).status, 200);
});

// --- Listes pour les formulaires ------------------------------------------------------

test("listes de personnes : rôles autorisés", async () => {
  assert.equal((await api("GET", "/api/managers", someTenant)).status, 403);
  assert.equal((await api("GET", "/api/managers", { ...someAdmin, role: "MANAGER" })).status, 403);
  assert.equal((await api("GET", "/api/tenants", someTenant)).status, 403);
  assert.equal((await api("GET", "/api/tenants", { ...someAdmin, role: "MANAGER" })).status, 403);
});

test("listes de personnes : seulement le bon rôle, sans données sensibles", withDb, async () => {
  const managers = (await (await api("GET", "/api/managers", adminA)).json()).managers;
  assert.ok(ids(managers).includes(managerA.id));
  assert.ok(!ids(managers).includes(tenantT.id) && !ids(managers).includes(adminA.id));
  assert.deepEqual(Object.keys(managers[0]).sort(), ["email", "full_name", "id"]);

  const tenants = (await (await api("GET", "/api/tenants", adminA)).json()).tenants;
  assert.ok(ids(tenants).includes(tenantT.id) && ids(tenants).includes(tenantU.id));
  assert.ok(!ids(tenants).includes(managerA.id));
});
