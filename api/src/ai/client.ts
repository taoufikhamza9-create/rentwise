import type { z } from "zod";
import { env } from "../env";
import {
  checklistResultSchema,
  severityResultSchema,
  type ChecklistInput,
  type RiskSignal,
  type Severity,
  type SeverityInput,
} from "./contract";
import { finalSeverity, severityFromRules } from "./fallback/severityRules";
import { fallbackChecklist } from "./fallback/checklist";

// Appel API → Flask, avec repli (CLAUDE.md) :
// - seul l'API appelle Flask, avec la clé partagée dans l'en-tête X-Internal-Key ;
// - toute réponse est validée par le schéma Zod du contrat ;
// - erreur, délai > 8 s ou JSON invalide : null, et l'appelant prend le repli (source = 'FALLBACK').
// Ces fonctions ne lancent jamais d'erreur : créer un ticket ne doit jamais échouer à cause de l'IA.

export type Source = "AI" | "FALLBACK";

export interface AiConfig {
  url: string | null;
  key: string | null;
  timeoutMs: number;
}

const DEFAULT_CONFIG = (): AiConfig => ({ url: env.aiServiceUrl, key: env.internalApiKey, timeoutMs: 8000 });

export async function callAi<S extends z.ZodType>(
  path: string,
  body: unknown,
  schema: S,
  config: AiConfig = DEFAULT_CONFIG(),
): Promise<z.infer<S> | null> {
  if (!config.url || !config.key) return null; // service IA pas configuré : repli direct
  try {
    const res = await fetch(`${config.url}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Internal-Key": config.key },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(config.timeoutMs), // au-delà : AbortError, donc repli
    });
    if (!res.ok) {
      console.warn(`IA ${path} : statut ${res.status}, repli utilisé`);
      return null;
    }
    const parsed = schema.safeParse(await res.json());
    if (!parsed.success) {
      console.warn(`IA ${path} : réponse hors contrat, repli utilisé`);
      return null;
    }
    return parsed.data;
  } catch (err) {
    console.warn(`IA ${path} : ${(err as Error).name}, repli utilisé`);
    return null;
  }
}

// --- Gravité ---------------------------------------------------------------------

export interface SeverityAssessment {
  severity: Severity;
  rationale: string;
  risk_signals: RiskSignal[];
  source: Source;
}

// Gravité finale = max(gravité IA, gravité des mots-clés) : les règles tournent toujours, même quand l'IA répond.
// Un danger trouvé par mots-clés (gaz, fumée...) ne peut donc jamais descendre à LOW.
// Choix B (Rachiid, 7 décembre 2026) : sans mot-clé trouvé, le défaut par catégorie (MEDIUM) ne compte pas
// dans le max, et l'IA peut classer un petit problème en LOW. Le défaut ne sert qu'au repli, quand l'IA ne répond pas.
export async function assessSeverity(input: SeverityInput, config?: AiConfig): Promise<SeverityAssessment> {
  const { matched, ...rules } = severityFromRules(input);
  const ai = await callAi("/ai/severity", input, severityResultSchema, config);
  if (!ai) return { ...rules, source: "FALLBACK" };
  if (!matched) return { ...ai, source: "AI" };

  const severity = finalSeverity(ai.severity, rules.severity);
  const signals = [...new Set([...ai.risk_signals, ...rules.risk_signals])].slice(0, 5);
  // Si les règles ont fait monter la gravité, c'est leur explication qui est gardée (elle cite les mots trouvés).
  const rationale = severity === ai.severity ? ai.rationale : rules.rationale;
  return { severity, rationale, risk_signals: signals, source: "AI" };
}

// --- Checklist ---------------------------------------------------------------------

export interface ChecklistToStore {
  source: Source;
  safety_warning: string;
  steps: Array<{ order: number; text: string; done: boolean }>;
}

// Doc du J1 : pas d'appel à l'IA pour un ticket URGENT, consigne fixe (s'éloigner, prévenir).
export async function buildChecklist(input: ChecklistInput, config?: AiConfig): Promise<ChecklistToStore> {
  const ai = input.severity === "URGENT" ? null : await callAi("/ai/checklist", input, checklistResultSchema, config);
  const checklist = ai ?? fallbackChecklist(input);
  // Étapes remises dans l'ordre et renumérotées 1, 2, 3... sans trou ; done: false ajouté avant de stocker.
  const steps = [...checklist.steps]
    .sort((a, b) => a.order - b.order)
    .map((step, i) => ({ order: i + 1, text: step.text, done: false }));
  return { source: ai ? "AI" : "FALLBACK", safety_warning: checklist.safety_warning, steps };
}
