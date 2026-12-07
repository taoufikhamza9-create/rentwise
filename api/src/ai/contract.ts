import { z } from "zod";

// Contrat IA du J1 : valeurs permises et format des 3 réponses.
// Ces schémas servent deux fois :
// - aujourd'hui, les tests vérifient que le repli (règles, checklist fixe, gabarit) respecte le contrat ;
// - au J4, l'API vérifiera avec eux chaque réponse de Flask avant de l'utiliser.

export const CATEGORIES = ["PLUMBING", "ELECTRICAL", "HVAC", "APPLIANCE", "LOCK_ACCESS", "STRUCTURAL", "GENERAL"] as const;
export type Category = (typeof CATEGORIES)[number];

// Dans l'ordre : l'index sert de rang pour calculer le maximum.
export const SEVERITIES = ["LOW", "MEDIUM", "HIGH", "URGENT"] as const;
export type Severity = (typeof SEVERITIES)[number];

export const STATUSES = ["OPEN", "TROUBLESHOOTING", "SCHEDULED", "IN_PROGRESS", "RESOLVED", "CLOSED", "CANCELLED"] as const;
export type TicketStatus = (typeof STATUSES)[number];

export const RISK_SIGNALS = [
  "WATER_LEAK",
  "FLOODING",
  "ELECTRICAL_HAZARD",
  "GAS_SMELL",
  "FIRE_SMOKE",
  "NO_HEATING",
  "NO_WATER",
  "LOCKED_OUT",
  "STRUCTURAL_DAMAGE",
] as const;
export type RiskSignal = (typeof RISK_SIGNALS)[number];

// --- Entrées (ce que l'API envoie à Flask, et ce que reçoit le repli) ---

export interface SeverityInput {
  title: string;
  description: string;
  category: Category;
  location?: string | null;
}

export interface ChecklistInput {
  title: string;
  description: string;
  category: Category;
  severity: Severity;
}

export interface StatusUpdateInput {
  reference: string;
  title: string;
  from_status?: TicketStatus | null;
  to_status: TicketStatus;
  technician_name?: string | null;
  scheduled_for?: string | null; // déjà mis en forme pour l'affichage par l'appelant
  note?: string | null;
}

// --- Sorties (format du contrat, sans "source" : c'est l'API qui la pose) ---

export const severityResultSchema = z.object({
  severity: z.enum(SEVERITIES),
  rationale: z.string().min(10).max(300),
  risk_signals: z.array(z.enum(RISK_SIGNALS)).max(5),
});
export type SeverityResult = z.infer<typeof severityResultSchema>;

export const checklistResultSchema = z.object({
  safety_warning: z.string().min(10).max(300),
  steps: z
    .array(z.object({ order: z.number().int().min(1), text: z.string().min(5).max(160) }))
    .min(2)
    .max(6),
});
export type ChecklistResult = z.infer<typeof checklistResultSchema>;

export const statusUpdateResultSchema = z.object({
  title: z.string().min(3).max(60),
  message: z.string().min(20).max(500),
});
export type StatusUpdateResult = z.infer<typeof statusUpdateResultSchema>;
