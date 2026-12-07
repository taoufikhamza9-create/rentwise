import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

import { assessSeverity, buildChecklist, type AiConfig } from "../src/ai/client";

// Client API → Flask, contre un faux Flask local : on choisit sa réponse dans chaque test.
// Vérifie la règle du projet : erreur, délai dépassé ou JSON hors contrat → repli, jamais d'exception.

type Handler = (req: IncomingMessage, res: ServerResponse) => void;
let handler: Handler = (_req, res) => res.end();
const calls: Array<{ path: string; key: string | undefined }> = [];

const fake = createServer((req, res) => {
  calls.push({ path: req.url ?? "", key: req.headers["x-internal-key"] as string | undefined });
  handler(req, res);
});
fake.listen(0);
after(() => fake.close());

// Délai large par défaut (5 s) : sur un PC Windows, la 1re requête vers le faux Flask peut dépasser 300 ms,
// et un test « réponse valide » partait alors en repli (TimeoutError). Seul le test du délai dépassé
// passe un délai court, avec une réponse bien plus lente que lui.
const config = (timeoutMs = 5000): AiConfig => ({
  url: `http://localhost:${(fake.address() as AddressInfo).port}`,
  key: "test-key",
  timeoutMs,
});

const json = (body: unknown, status = 200): Handler => (_req, res) => {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
};

const leak = { title: "Fuite", description: "Le robinet fuit sous l'évier", category: "PLUMBING" as const };

test("réponse valide : utilisée (source AI), avec la clé interne", async () => {
  calls.length = 0;
  handler = json({ severity: "URGENT", rationale: "Fuite importante près du tableau électrique.", risk_signals: ["WATER_LEAK"] });
  const r = await assessSeverity(leak, config());
  assert.equal(r.source, "AI");
  assert.equal(r.severity, "URGENT");
  assert.deepEqual(calls, [{ path: "/ai/severity", key: "test-key" }]);
});

test("l'IA dit LOW mais les règles disent HIGH : on garde HIGH (max des deux)", async () => {
  handler = json({ severity: "LOW", rationale: "Petit souci sans gravité apparente.", risk_signals: [] });
  const r = await assessSeverity(leak, config());
  assert.equal(r.source, "AI");
  assert.equal(r.severity, "HIGH");
  assert.match(r.rationale, /fuit/); // l'explication des règles, qui ont fait monter la gravité
  assert.deepEqual(r.risk_signals, ["WATER_LEAK"]);
});

test("aucun mot-clé de risque : la gravité LOW de l'IA est gardée (choix B)", async () => {
  handler = json({ severity: "LOW", rationale: "Joint noirci, aucun risque pour le logement.", risk_signals: [] });
  const shower = { title: "Joint de douche", description: "Le joint de la douche est noirci", category: "PLUMBING" as const };
  const r = await assessSeverity(shower, config());
  assert.deepEqual(r, {
    severity: "LOW",
    rationale: "Joint noirci, aucun risque pour le logement.",
    risk_signals: [],
    source: "AI",
  });
  // Sans l'IA, le défaut de la catégorie reste le repli.
  const offline = await assessSeverity(shower, { url: null, key: null, timeoutMs: 300 });
  assert.equal(offline.severity, "MEDIUM");
  assert.equal(offline.source, "FALLBACK");
});

test("un danger reste un danger : gaz trouvé, l'IA dit LOW → URGENT", async () => {
  handler = json({ severity: "LOW", rationale: "Rien de grave selon la description.", risk_signals: [] });
  const gas = { title: "Odeur", description: "Odeur de gaz dans la cuisine", category: "APPLIANCE" as const };
  const r = await assessSeverity(gas, config());
  assert.equal(r.severity, "URGENT");
  assert.deepEqual(r.risk_signals, ["GAS_SMELL"]);
});

test("erreur, JSON hors contrat, délai dépassé ou service absent : repli (FALLBACK)", async () => {
  const cases: Handler[] = [
    json({ error: { code: "AI_ERROR", message: "x" } }, 502),
    json({ severity: "CRITICAL", rationale: "Valeur inconnue du contrat.", risk_signals: [] }),
    (_req, res) => res.end("pas du JSON"),
    (_req, res) => setTimeout(() => json({})(_req, res), 2000), // bien plus long que le délai de 300 ms
  ];
  for (const h of cases) {
    handler = h;
    const r = await assessSeverity(leak, config(300));
    assert.equal(r.source, "FALLBACK");
    assert.equal(r.severity, "HIGH");
  }
  const offline = await assessSeverity(leak, { url: null, key: null, timeoutMs: 300 });
  assert.equal(offline.source, "FALLBACK");
});

test("checklist : étapes de l'IA remises dans l'ordre, renumérotées, done: false", async () => {
  handler = json({
    safety_warning: "Ne touchez à aucune prise si de l'eau est proche.",
    steps: [
      { order: 5, text: "Vérifiez si la fuite continue." },
      { order: 2, text: "Placez une bassine sous le siphon." },
    ],
  });
  const c = await buildChecklist({ ...leak, severity: "HIGH" }, config());
  assert.equal(c.source, "AI");
  assert.deepEqual(c.steps, [
    { order: 1, text: "Placez une bassine sous le siphon.", done: false },
    { order: 2, text: "Vérifiez si la fuite continue.", done: false },
  ]);
});

test("checklist URGENT : Flask n'est pas appelé, consigne fixe", async () => {
  calls.length = 0;
  const c = await buildChecklist({ ...leak, severity: "URGENT" }, config());
  assert.equal(c.source, "FALLBACK");
  assert.equal(calls.length, 0);
});
