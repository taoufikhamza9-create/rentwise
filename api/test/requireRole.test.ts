import { test, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import express from "express";

import { requireAuth } from "../src/auth/requireAuth";
import { requireRole } from "../src/auth/requireRole";
import { signToken, type Role } from "../src/auth/jwt";

// Petite app rien que pour ce test : pas de base, seulement les middlewares.
const app = express();
app.get("/test", requireAuth, requireRole("ADMIN", "MANAGER"), (_req, res) => {
  res.json({ ok: true });
});
// requireRole sans requireAuth avant (l'oubli que requireRole doit rattraper).
app.get("/oubli-auth", requireRole("ADMIN"), (_req, res) => {
  res.json({ ok: true });
});

const server = app.listen(0);
const base = `http://localhost:${(server.address() as AddressInfo).port}`;

after(() => {
  server.close();
});

// Appelle la route donnée (par défaut /test) avec un jeton du rôle donné (ou sans jeton).
function callAs(role?: Role, path = "/test") {
  const headers: Record<string, string> = {};
  if (role) {
    headers.Authorization = `Bearer ${signToken({ id: "22222222-2222-2222-2222-222222222222", role })}`;
  }
  return fetch(`${base}${path}`, { headers });
}

test("sans jeton : 401", async () => {
  const res = await callAs();
  assert.equal(res.status, 401);
});

test("TENANT sur une route ADMIN/MANAGER : 403 FORBIDDEN", async () => {
  const res = await callAs("TENANT");
  assert.equal(res.status, 403);
  const body = await res.json();
  assert.equal(body.error.code, "FORBIDDEN");
});

test("ADMIN : 200", async () => {
  const res = await callAs("ADMIN");
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
});

test("MANAGER : 200 (plusieurs rôles autorisés)", async () => {
  const res = await callAs("MANAGER");
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
});

test("requireAuth oublié avant requireRole : 401, même avec un jeton", async () => {
  const res = await callAs("ADMIN", "/oubli-auth");
  assert.equal(res.status, 401);
  const body = await res.json();
  assert.equal(body.error.code, "UNAUTHENTICATED");
});
