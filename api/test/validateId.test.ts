import { test, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import express from "express";

import { validateId } from "../src/middleware/validateId";

// Petite app rien que pour ce test : pas de base, seulement le contrôle de l'id.
const app = express();
const router = express.Router();
router.param("id", validateId);
router.get("/things/:id", (req, res) => {
  res.json({ ok: true, id: req.params.id });
});
app.use(router);

const server = app.listen(0);
const base = `http://localhost:${(server.address() as AddressInfo).port}`;

after(() => {
  server.close();
});

test("id qui n'est pas un UUID : 404 NOT_FOUND", async () => {
  const res = await fetch(`${base}/things/abc`);
  assert.equal(res.status, 404);
  const body = await res.json();
  assert.equal(body.error.code, "NOT_FOUND");
});

test("UUID valide : 200, la route s'exécute", async () => {
  const id = "33333333-3333-3333-3333-333333333333";
  const res = await fetch(`${base}/things/${id}`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, id });
});

test("tentative d'injection SQL dans l'id : 404", async () => {
  const res = await fetch(`${base}/things/${encodeURIComponent("1' OR 1=1")}`);
  assert.equal(res.status, 404);
  const body = await res.json();
  assert.equal(body.error.code, "NOT_FOUND");
});
