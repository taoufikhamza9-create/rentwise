import type { Category, ChecklistInput, ChecklistResult } from "../contract";
import checklists from "./checklists.json";

// Checklist fixe, utilisée quand l'IA ne répond pas (source = 'FALLBACK').
// Le type oblige checklists.json à contenir chaque catégorie et le cas URGENT ;
// les tests vérifient en plus chaque entrée avec le schéma Zod du contrat.
const CHECKLISTS: Record<Category | "URGENT", ChecklistResult> = checklists;

export function fallbackChecklist(input: ChecklistInput): ChecklistResult {
  // URGENT : aucune vérification à faire soi-même, seulement se protéger et prévenir.
  const checklist = input.severity === "URGENT" ? CHECKLISTS.URGENT : CHECKLISTS[input.category];
  return structuredClone(checklist); // une copie : l'appelant ne modifie jamais le modèle
}
