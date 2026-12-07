import type { Role } from "../auth/jwt";
import type { TicketStatus } from "../ai/contract";

// Machine à états des tickets (doc du J1) : 7 statuts, 11 passages permis.
// C'est le SEUL endroit où les passages sont définis (CLAUDE.md). La route de transition s'en sert pour
// refuser (409), et GET /api/tickets/:id renvoie allowed_transitions pour que le front n'affiche
// que les boutons permis.
//
// Chemin normal : OPEN → TROUBLESHOOTING (checklist du locataire) → RESOLVED ou SCHEDULED → IN_PROGRESS
// → RESOLVED → CLOSED. Un ticket URGENT va directement de OPEN à SCHEDULED.
// CLOSED et CANCELLED sont définitifs : aucun passage n'en part.

const STAFF: Role[] = ["ADMIN", "MANAGER"];
const EVERYONE: Role[] = ["ADMIN", "MANAGER", "TENANT"];
const TENANT: Role[] = ["TENANT"];

// Ce que la route doit avoir avant d'accepter le passage.
// - "assignment" : technicien et créneau renseignés (dans le corps ou déjà sur le ticket) ;
// - "note" : une note de résolution est obligatoire.
export type Requirement = "assignment" | "note";

export interface Transition {
  from: TicketStatus;
  to: TicketStatus;
  roles: Role[];
  requires?: Requirement;
}

export const TRANSITIONS: readonly Transition[] = [
  { from: "OPEN", to: "TROUBLESHOOTING", roles: TENANT }, // il ouvre la checklist
  { from: "OPEN", to: "SCHEDULED", roles: STAFF, requires: "assignment" }, // chemin normal d'un URGENT
  { from: "OPEN", to: "CANCELLED", roles: EVERYONE },
  { from: "TROUBLESHOOTING", to: "RESOLVED", roles: TENANT }, // les vérifications ont réglé le problème
  { from: "TROUBLESHOOTING", to: "SCHEDULED", roles: STAFF, requires: "assignment" }, // besoin d'une visite
  { from: "TROUBLESHOOTING", to: "CANCELLED", roles: EVERYONE },
  { from: "SCHEDULED", to: "IN_PROGRESS", roles: STAFF },
  { from: "SCHEDULED", to: "CANCELLED", roles: STAFF },
  { from: "IN_PROGRESS", to: "RESOLVED", roles: STAFF, requires: "note" },
  { from: "RESOLVED", to: "CLOSED", roles: STAFF },
  { from: "RESOLVED", to: "IN_PROGRESS", roles: STAFF }, // réouverture : ça ne marche toujours pas
];

// Le passage de from à to, s'il est permis pour ce rôle ; sinon undefined (la route répond 409).
export function findTransition(from: TicketStatus, to: TicketStatus, role: Role): Transition | undefined {
  return TRANSITIONS.find((t) => t.from === from && t.to === to && t.roles.includes(role));
}

// Statuts d'arrivée possibles pour ce rôle depuis ce statut (boutons à afficher).
export function allowedTransitions(from: TicketStatus, role: Role): TicketStatus[] {
  return TRANSITIONS.filter((t) => t.from === from && t.roles.includes(role)).map((t) => t.to);
}

// Statuts définitifs : plus de gravité, d'affectation ni de passage.
export const FINAL_STATUSES: readonly TicketStatus[] = ["CLOSED", "CANCELLED"];
