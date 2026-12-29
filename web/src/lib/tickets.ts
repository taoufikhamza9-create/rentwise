// Règles d'affichage des demandes, partagées par les listes et les pages d'accueil.

import { SEVERITY_LABELS } from "@/lib/format";
import type { Severity, Ticket, TicketStatus } from "@/lib/types";

export const SEVERITIES = Object.keys(SEVERITY_LABELS) as Severity[];

// Demandes terminées : plus rien à faire pour le personnel.
export const DONE_STATUSES: TicketStatus[] = ["CLOSED", "CANCELLED"];

// En cours = ni résolue, ni clôturée, ni annulée.
export function isActive(t: Ticket): boolean {
  return t.status !== "RESOLVED" && !DONE_STATUSES.includes(t.status);
}

// Visite demandée par le locataire (checklist) et pas encore planifiée.
export function needsScheduling(t: Ticket): boolean {
  return t.needs_visit === true && (t.status === "OPEN" || t.status === "TROUBLESHOOTING");
}

// Interventions planifiées avec un créneau à partir d'aujourd'hui, la plus proche d'abord.
export function upcomingVisits(tickets: Ticket[]): (Ticket & { scheduled_for: string })[] {
  const today = new Date().toISOString().slice(0, 10);
  return tickets
    .filter((t): t is Ticket & { scheduled_for: string } => t.status === "SCHEDULED" && t.scheduled_for !== null && t.scheduled_for >= today)
    .sort((a, b) => a.scheduled_for.localeCompare(b.scheduled_for));
}

// Priorité d'affichage : demandes à traiter d'abord, puis les plus graves.
export function ticketPriority(t: Ticket): number {
  const active = DONE_STATUSES.includes(t.status) ? 0 : 1;
  return active * 10 + SEVERITIES.indexOf(t.severity);
}

// L'API renvoie les plus récentes d'abord ; le tri est stable, donc à priorité égale cet ordre est gardé.
export function byPriority(tickets: Ticket[]): Ticket[] {
  return [...tickets].sort((a, b) => ticketPriority(b) - ticketPriority(a));
}
