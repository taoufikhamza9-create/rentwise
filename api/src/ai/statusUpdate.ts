import { callAi, type AiConfig, type Source } from "./client";
import { statusUpdateResultSchema, type StatusUpdateInput, type StatusUpdateResult } from "./contract";
import { statusUpdateFromTemplate } from "./fallback/templates";

// Message de suivi (3e route IA) : Flask propose un titre et un message, sinon gabarit de secours.
// Fichier à part de client.ts (même principe : callAi, Zod, repli), pour ne pas toucher à la gravité.
// Ne lance jamais d'erreur : un passage de statut ne doit jamais échouer à cause de l'IA.

export interface StatusUpdateDraft extends StatusUpdateResult {
  source: Source;
}

// Doc du J1 : « ne pas inventer d'horaire ». Sans créneau en entrée, un message de l'IA qui
// contient une heure (« 10h », « 9 h 30 », « 14:00 ») est refusé, et on prend le gabarit.
const HOUR = /\b\d{1,2} ?(h|:\d{2})/i;

export function inventsTime(input: StatusUpdateInput, result: StatusUpdateResult): boolean {
  return !input.scheduled_for && HOUR.test(`${result.title} ${result.message}`);
}

export async function draftStatusUpdate(input: StatusUpdateInput, config?: AiConfig): Promise<StatusUpdateDraft> {
  const ai = await callAi("/ai/status-update", input, statusUpdateResultSchema, config);
  if (ai && !inventsTime(input, ai)) return { ...ai, source: "AI" };
  if (ai) console.warn("IA /ai/status-update : horaire inventé, gabarit utilisé");
  return { ...statusUpdateFromTemplate(input), source: "FALLBACK" };
}

// Créneau mis en forme pour le message, à l'heure du Maroc : « mercredi 9 décembre à 10:00 ».
// Fuseau Africa/Casablanca (UTC+0 depuis le 20 septembre 2026) : il faut un Node à jour (données tz 2026 ou plus).
// L'IA reçoit ce texte tel quel : elle n'a pas de fuseau à deviner.
export function formatSlot(value: Date | string | null): string | null {
  if (!value) return null;
  const d = new Date(value);
  const day = d.toLocaleDateString("fr-FR", { timeZone: "Africa/Casablanca", weekday: "long", day: "numeric", month: "long" });
  const time = d.toLocaleTimeString("fr-FR", { timeZone: "Africa/Casablanca", hour: "2-digit", minute: "2-digit" });
  return `${day} à ${time}`;
}
