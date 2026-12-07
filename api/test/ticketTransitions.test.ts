import { test } from "node:test";
import assert from "node:assert/strict";

import { STATUSES } from "../src/ai/contract";
import { TRANSITIONS, allowedTransitions, findTransition } from "../src/tickets/ticketTransitions";

// Machine à états : fonctions pures, sans base.

test("11 passages permis, tous entre des statuts du contrat, sans doublon", () => {
  assert.equal(TRANSITIONS.length, 11);
  const keys = TRANSITIONS.map((t) => `${t.from}>${t.to}`);
  assert.equal(new Set(keys).size, keys.length);
  for (const t of TRANSITIONS) {
    assert.ok(STATUSES.includes(t.from) && STATUSES.includes(t.to));
  }
});

test("CLOSED et CANCELLED sont définitifs", () => {
  for (const role of ["ADMIN", "MANAGER", "TENANT"] as const) {
    assert.deepEqual(allowedTransitions("CLOSED", role), []);
    assert.deepEqual(allowedTransitions("CANCELLED", role), []);
  }
});

test("le locataire : checklist, « réglé », annulation tant que rien n'est planifié", () => {
  assert.deepEqual(allowedTransitions("OPEN", "TENANT"), ["TROUBLESHOOTING", "CANCELLED"]);
  assert.deepEqual(allowedTransitions("TROUBLESHOOTING", "TENANT"), ["RESOLVED", "CANCELLED"]);
  assert.deepEqual(allowedTransitions("SCHEDULED", "TENANT"), []);
  assert.equal(findTransition("OPEN", "SCHEDULED", "TENANT"), undefined);
});

test("le personnel : planifier demande une affectation, résoudre demande une note", () => {
  assert.equal(findTransition("OPEN", "SCHEDULED", "MANAGER")?.requires, "assignment"); // URGENT : sans checklist
  assert.equal(findTransition("TROUBLESHOOTING", "SCHEDULED", "ADMIN")?.requires, "assignment");
  assert.equal(findTransition("IN_PROGRESS", "RESOLVED", "ADMIN")?.requires, "note");
  assert.ok(findTransition("RESOLVED", "IN_PROGRESS", "MANAGER")); // réouverture
  assert.equal(findTransition("OPEN", "TROUBLESHOOTING", "ADMIN"), undefined); // c'est le locataire qui l'ouvre
  assert.equal(findTransition("OPEN", "CLOSED", "ADMIN"), undefined); // pas de raccourci
});
