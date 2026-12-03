import { test, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";

import { app } from "../src/app";
import { pool } from "../src/db";

// Les variables d'environnement de test sont posées dans test/setup.ts.
const server = app.listen(0);
const base = `http://localhost:${(server.address() as AddressInfo).port}`;

after(async () => {
  server.close();
  await pool.end();
});

test("une route inconnue renvoie 404 au format d'erreur du projet", async () => {
  const res = await fetch(`${base}/nope`);
  assert.equal(res.status, 404);
  assert.deepEqual(await res.json(), {
    error: { code: "NOT_FOUND", message: "Route introuvable" },
  });
});

test("CORS autorise FRONT_URL", async () => {
  const res = await fetch(`${base}/nope`, { headers: { Origin: "https://rentwise.vercel.app" } });
  assert.equal(res.headers.get("access-control-allow-origin"), "https://rentwise.vercel.app");
});

test("CORS refuse un autre site", async () => {
  const res = await fetch(`${base}/nope`, { headers: { Origin: "https://evil.example" } });
  assert.equal(res.headers.get("access-control-allow-origin"), null);
});
