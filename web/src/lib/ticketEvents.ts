import { SEVERITY_LABELS, TICKET_STATUS_LABELS } from "./format";
import type { TicketEvent } from "./types";

// Historique d'un ticket : une ligne en français par événement de l'API (portail et espace de gestion).

// Une ligne d'historique en français, à partir de l'événement de l'API.
export function describeEvent(e: TicketEvent): string {
  const note = typeof e.data.note === "string" ? ` Note : ${e.data.note}` : "";
  switch (e.type) {
    case "STATUS_CHANGE":
      if (!e.from_status) return "Demande créée";
      return `${TICKET_STATUS_LABELS[e.from_status]} → ${e.to_status ? TICKET_STATUS_LABELS[e.to_status] : "?"}.${note}`;
    case "SEVERITY_CHANGE": {
      const to = e.data.to as keyof typeof SEVERITY_LABELS | undefined;
      const reason = typeof e.data.reason === "string" ? ` (${e.data.reason})` : "";
      return `Gravité modifiée : ${to ? SEVERITY_LABELS[to].toLowerCase() : "?"}${reason}`;
    }
    case "ASSIGNMENT":
      return "Intervention mise à jour (technicien ou créneau)";
    case "NOTE":
      return `Note du gestionnaire.${note}`;
    case "CHECKLIST_RESULT": {
      const doneCount = Array.isArray(e.data.done_steps) ? e.data.done_steps.length : 0;
      const total = typeof e.data.steps_total === "number" ? e.data.steps_total : "?";
      return `Vérifications : ${doneCount} sur ${total}, ${e.data.needs_visit ? "visite demandée" : "pas de visite"}`;
    }
  }
}
