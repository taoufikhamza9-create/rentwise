import { test, after, mock } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

import { app } from "../src/app";
import { env } from "../src/env";
import { pool } from "../src/db";

// Pas de vraie base pendant les tests : pool.query est remplacé par un faux
// qui connaît un seul compte (fictif).
const user = {
  id: "11111111-1111-1111-1111-111111111111",
  email: "tenant@example.com",
  password_hash: bcrypt.hashSync("bon-mot-de-passe", 4),
  full_name: "Locataire Démo",
  role: "TENANT",
  is_active: true,
};
mock.method(pool, "query", async (_sql: string, params: unknown[]) => ({
  rows: params[0] === user.email || params[0] === user.id ? [user] : [],
}));

const server = app.listen(0);
const base = `http://localhost:${(server.address() as AddressInfo).port}`;

after(async () => {
  server.close();
  await pool.end();
});

function login(body: unknown) {
  return fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("login correct : renvoie un jeton de 8 h et l'utilisateur sans son hash", async () => {
  const res = await login({ email: " Tenant@Example.com ", password: "bon-mot-de-passe" });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body.user, {
    id: user.id, email: user.email, full_name: user.full_name, role: "TENANT",
  });
  const payload = jwt.decode(body.token) as jwt.JwtPayload;
  assert.equal(payload.sub, user.id);
  assert.equal(payload.role, "TENANT");
  assert.equal(payload.exp! - payload.iat!, 8 * 3600);
});

test("mauvais mot de passe et e-mail inconnu : même 401", async () => {
  for (const body of [
    { email: user.email, password: "faux" },
    { email: "inconnu@example.com", password: "bon-mot-de-passe" },
  ]) {
    const res = await login(body);
    assert.equal(res.status, 401);
    assert.equal((await res.json()).error.code, "INVALID_CREDENTIALS");
  }
});

test("champs manquants : 400", async () => {
  const res = await login({ email: user.email });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error.code, "VALIDATION_ERROR");
});

test("/me avec le jeton du login : renvoie le profil", async () => {
  const { token } = await (await login({ email: user.email, password: "bon-mot-de-passe" })).json();
  const res = await fetch(`${base}/api/auth/me`, { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).user.role, "TENANT");
});

test("/me sans jeton, jeton faux ou expiré : 401", async () => {
  const expired = jwt.sign({ role: "TENANT" }, process.env.JWT_SECRET!, { subject: user.id, expiresIn: -10 });
  const forged = jwt.sign({ role: "ADMIN" }, "autre-secret", { subject: user.id });
  for (const headers of [
    {},
    { Authorization: "Bearer pas-un-jeton" },
    { Authorization: `Bearer ${expired}` },
    { Authorization: `Bearer ${forged}` },
  ]) {
    const res = await fetch(`${base}/api/auth/me`, { headers });
    assert.equal(res.status, 401);
    assert.equal((await res.json()).error.code, "UNAUTHENTICATED");
  }
});

// --- Connexion démo (bouton « Tester la démo ») ---

function demo(body: unknown) {
  return fetch(`${base}/api/auth/demo`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("démo fermée (défaut) : 404, aucun jeton", async () => {
  env.demoLogin = false;
  const res = await demo({ role: "TENANT" });
  assert.equal(res.status, 404);
  const body = await res.json();
  assert.equal(body.error.code, "DEMO_DISABLED");
  assert.equal(body.token, undefined);
});

test("démo ouverte : jeton du compte de démo du rôle choisi, accepté par /me", async () => {
  env.demoLogin = true;
  const res = await demo({ role: "TENANT" });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body.user, {
    id: user.id, email: user.email, full_name: user.full_name, role: "TENANT",
  });
  const me = await fetch(`${base}/api/auth/me`, { headers: { Authorization: `Bearer ${body.token}` } });
  assert.equal(me.status, 200);
});

test("démo : rôle inconnu ou absent = 400, un e-mail dans le corps est ignoré", async () => {
  env.demoLogin = true;
  for (const body of [{}, { role: "ROOT" }, { role: "constructor" }, { role: ["ADMIN"] }, { email: user.email }]) {
    const res = await demo(body);
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error.code, "VALIDATION_ERROR");
  }
});

test("démo : compte absent de la base (seed pas lancé) = 404", async () => {
  env.demoLogin = true;
  const res = await demo({ role: "ADMIN", email: user.email });
  assert.equal(res.status, 404);
  assert.equal((await res.json()).error.code, "DEMO_UNAVAILABLE");
});
