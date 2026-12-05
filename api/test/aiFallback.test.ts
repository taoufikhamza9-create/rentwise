import { test } from "node:test";
import assert from "node:assert/strict";

import {
  CATEGORIES,
  SEVERITIES,
  STATUSES,
  checklistResultSchema,
  severityResultSchema,
  statusUpdateResultSchema,
  type Category,
} from "../src/ai/contract";
import { finalSeverity, severityFromRules } from "../src/ai/fallback/severityRules";
import { fallbackChecklist } from "../src/ai/fallback/checklist";
import { statusUpdateFromTemplate } from "../src/ai/fallback/templates";

// Pas de base de données ni de Flask : ce sont des fonctions pures.

function severity(description: string, category: Category = "PLUMBING", title = "Problème") {
  const result = severityFromRules({ title, description, category });
  severityResultSchema.parse(result); // toujours au format du contrat
  return result;
}

// --- Gravité par mots-clés --------------------------------------------------

test("exemple du doc : « Fuite sous l'évier » → HIGH, WATER_LEAK", () => {
  const r = severityFromRules({
    title: "Fuite sous l'évier",
    description: "De l'eau coule sous l'évier de la cuisine",
    category: "PLUMBING",
    location: "Cuisine",
  });
  assert.equal(r.severity, "HIGH");
  assert.deepEqual(r.risk_signals, ["WATER_LEAK"]);
});

// Exemples du cahier des charges, en français et en anglais (relecture de P1 sur la PR #11).
const SPEC_EXAMPLES: Array<[string, Category, string]> = [
  ["Flaque d'eau sous l'évier de la cuisine, ça goutte lentement du siphon", "PLUMBING", "HIGH"],
  ["Water pooling under the kitchen sink, slow drip from the pipe trap", "PLUMBING", "HIGH"],
  ["Radiateur froid", "HVAC", "HIGH"],
  ["Radiator not warming up properly", "HVAC", "HIGH"],
  ["Le frigo est en panne", "APPLIANCE", "HIGH"],
  ["Le lave-linge ne fonctionne plus", "APPLIANCE", "HIGH"],
  ["The fridge is broken", "APPLIANCE", "HIGH"],
  ["The washing machine stopped working", "APPLIANCE", "HIGH"],
  ["Fuite active au plafond", "PLUMBING", "URGENT"],
  ["Active leak from the ceiling", "PLUMBING", "URGENT"],
];

test("exemples du cahier des charges : la gravité attendue, en français et en anglais", () => {
  for (const [text, category, expected] of SPEC_EXAMPLES) {
    assert.equal(severity(text, category).severity, expected, text);
  }
  assert.deepEqual(severity("Radiateur froid", "HVAC").risk_signals, ["NO_HEATING"]);
  assert.deepEqual(severity("Fuite active au plafond").risk_signals, ["WATER_LEAK"]);
});

test("le verbe « fuit », « bouché » et « pas d'eau chaude » → HIGH", () => {
  assert.equal(severity("Le robinet fuit depuis hier").severity, "HIGH");
  assert.equal(severity("L'évier est bouché").severity, "HIGH");
  assert.equal(severity("Pas d'eau chaude dans la salle de bain").severity, "HIGH");
});

test("« pas d'eau chaude » donne NO_HEATING, pas NO_WATER", () => {
  assert.deepEqual(severity("Plus d'eau chaude", "HVAC").risk_signals, ["NO_HEATING"]);
});

test("« fuite de gaz » donne GAS_SMELL et URGENT, pas WATER_LEAK", () => {
  const r = severity("Il y a une fuite de gaz dans la cuisine", "GENERAL");
  assert.equal(r.severity, "URGENT");
  assert.deepEqual(r.risk_signals, ["GAS_SMELL"]);
});

test("un danger donne URGENT, même en GENERAL, sans accents ni minuscules", () => {
  assert.equal(severity("ETINCELLES dans la prise du salon", "GENERAL").severity, "URGENT");
  assert.equal(severity("De la fumée sort du four", "APPLIANCE").severity, "URGENT");
  assert.equal(severity("La cuisine est inondée").severity, "URGENT");
});

test("sans mot-clé : MEDIUM par défaut, LOW seulement pour GENERAL", () => {
  for (const category of CATEGORIES) {
    const r = severity("La peinture s'écaille un peu", category);
    assert.equal(r.severity, category === "GENERAL" ? "LOW" : "MEDIUM", category);
    assert.deepEqual(r.risk_signals, []);
  }
});

test("un mot-clé doit commencer un mot : « fireplace » n'est pas un feu", () => {
  assert.equal(severity("The fireplace door is loose", "GENERAL").severity, "LOW");
});

test("beaucoup de signaux : au plus 5 codes, sans doublon, et rationale ≤ 300 caractères", () => {
  const r = severity(
    "Fuite, inondation, étincelles, odeur de gaz, fumée, pas de chauffage, pas d'eau, enfermé dehors, " +
      "plafond effondré, le robinet fuit encore, l'évier est bouché, court-circuit, incendie, panne de courant",
  );
  assert.equal(r.severity, "URGENT");
  assert.ok(r.risk_signals.length <= 5);
  assert.equal(new Set(r.risk_signals).size, r.risk_signals.length);
  assert.ok(r.rationale.length <= 300);
});

test("gravité finale = la plus haute entre IA et règles", () => {
  assert.equal(finalSeverity("LOW", "URGENT"), "URGENT"); // un danger ne descend jamais
  assert.equal(finalSeverity("URGENT", "MEDIUM"), "URGENT");
  assert.equal(finalSeverity("MEDIUM", "HIGH"), "HIGH");
  assert.equal(finalSeverity("LOW", "LOW"), "LOW");
});

// --- Checklist fixe ---------------------------------------------------------

test("checklist : chaque catégorie et chaque gravité respectent le contrat", () => {
  for (const category of CATEGORIES) {
    for (const sev of SEVERITIES) {
      const c = fallbackChecklist({ title: "t", description: "d", category, severity: sev });
      checklistResultSchema.parse(c);
      assert.deepEqual(
        c.steps.map((s) => s.order),
        c.steps.map((_, i) => i + 1),
        `${category}/${sev} : étapes numérotées 1, 2, 3…`,
      );
    }
  }
});

test("checklist URGENT : seulement se protéger et prévenir, quelle que soit la catégorie", () => {
  const c = fallbackChecklist({ title: "t", description: "d", category: "APPLIANCE", severity: "URGENT" });
  assert.match(c.safety_warning, /aucune réparation/);
  assert.match(c.steps[0].text, /Éloignez-vous/);
});

test("checklist : une copie, modifier le résultat ne change pas le modèle", () => {
  const input = { title: "t", description: "d", category: "GENERAL" as const, severity: "LOW" as const };
  fallbackChecklist(input).steps.pop();
  assert.equal(fallbackChecklist(input).steps.length, 3);
});

// --- Gabarits de message de suivi -------------------------------------------

const BASE = { reference: "TCK-0042", title: "Fuite sous l'évier" };

test("gabarit : chaque statut respecte le contrat et cite la référence", () => {
  for (const to_status of STATUSES) {
    const r = statusUpdateFromTemplate({ ...BASE, to_status });
    statusUpdateResultSchema.parse(r);
    assert.match(r.message, /TCK-0042/, to_status);
  }
});

test("gabarit SCHEDULED sans créneau ni technicien : rien d'inventé", () => {
  const r = statusUpdateFromTemplate({ ...BASE, from_status: "OPEN", to_status: "SCHEDULED" });
  assert.doesNotMatch(r.message, /Créneau prévu|Intervenant/);
  assert.match(r.message, /dès qu'il sera fixé/);
});

test("gabarit SCHEDULED avec créneau et technicien : repris tels quels", () => {
  const r = statusUpdateFromTemplate({
    ...BASE,
    to_status: "SCHEDULED",
    scheduled_for: "mardi 9 décembre, 10 h – 12 h",
    technician_name: "Karim (plombier)",
  });
  assert.match(r.message, /Créneau prévu : mardi 9 décembre, 10 h – 12 h\./);
  assert.match(r.message, /Intervenant : Karim \(plombier\)\./);
});

test("gabarit : titre et note très longs, le message reste ≤ 500 caractères", () => {
  const r = statusUpdateFromTemplate({
    ...BASE,
    title: "x".repeat(300),
    to_status: "IN_PROGRESS",
    note: "Le technicien repassera. ".repeat(40),
  });
  statusUpdateResultSchema.parse(r);
  assert.ok(r.message.length <= 500);
});
