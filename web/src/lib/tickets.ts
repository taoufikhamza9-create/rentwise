// Règles d'affichage des demandes, partagées par la liste /manage/tickets et le tableau de bord /manage.

import { SEVERITY_LABELS } from "@/lib/format";
import type { Severity, Ticket, TicketStatus } from "@/lib/types";

const SEVERITIES = Object.keys(SEVERITY_LABELS) as Severity[];

// Demandes terminées : plus rien à faire pour le personnel.
export const DONE_STATUSES: TicketStatus[] = ["CLOSED", "CANCELLED"];

// Priorité d'affichage : demandes à traiter d'abord, puis les plus graves.
export function ticketPriority(t: Ticket): number {
  const active = DONE_STATUSES.includes(t.status) ? 0 : 1;
  return active * 10 + SEVERITIES.indexOf(t.severity);
}
