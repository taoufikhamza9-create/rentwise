import type { Role } from "./api";
import type { AiSource, Category, LeaseStatus, Severity, TicketStatus } from "./types";

// Mise en forme pour l'affichage, en français.

// "2026-01-01" → "01/01/2026". Lu comme une date locale (sans fuseau), donc jamais la veille.
export function formatDate(isoDate: string): string {
  const [year, month, day] = isoDate.slice(0, 10).split("-");
  return `${day}/${month}/${year}`;
}

// 4500.5 → "4 500,50 MAD" ; un montant rond s'affiche sans centimes : 4500 → "4 500 MAD".
export function formatMoney(amount: number): string {
  const digits = Number.isInteger(amount) ? 0 : 2;
  return `${amount.toLocaleString("fr-FR", { minimumFractionDigits: digits, maximumFractionDigits: 2 })} MAD`;
}

// « Amina El Idrissi » → « AE » : pastille d'une personne.
export function initials(fullName: string): string {
  return fullName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join("");
}

// Recherche dans une liste : tous les mots tapés sont présents, sans tenir compte des majuscules ni des accents.
const normalize = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
export function matches(query: string, ...fields: (string | null)[]): boolean {
  const text = normalize(fields.filter(Boolean).join(" "));
  return normalize(query).split(/\s+/).every((word) => text.includes(word));
}

// Nombre de jours entre aujourd'hui et une date (AAAA-MM-JJ ou horodatage) : négatif = passé. Calcul en UTC (heure du Maroc).
export function daysFromToday(isoDate: string): number {
  const day = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 86_400_000;
  return day(new Date(isoDate)) - day(new Date());
}

export const ROLE_LABELS: Record<Role, string> = { ADMIN: "Bailleur", MANAGER: "Gestionnaire", TENANT: "Locataire" };

export const LEASE_STATUS_LABELS: Record<LeaseStatus, string> = {
  PENDING: "En attente",
  ACTIVE: "Actif",
  EXPIRED: "Expiré",
  TERMINATED: "Résilié",
};

export const LEASE_STATUS_COLORS: Record<LeaseStatus, string> = {
  PENDING: "bg-amber-100 text-amber-800",
  ACTIVE: "bg-green-100 text-green-800",
  EXPIRED: "bg-slate-100 text-slate-700",
  TERMINATED: "bg-red-100 text-red-800",
};

// --- Tickets ---

// Horodatage ISO → "07/12/2026 à 14:30", à l'heure du Maroc.
// Le Maroc est à UTC+0 depuis le 20 septembre 2026 : on affiche en UTC, ce qui donne l'heure du Maroc
// sans dépendre des données de fuseau du navigateur (un navigateur pas à jour afficherait une heure de trop).
export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  const date = d.toLocaleDateString("fr-FR", { timeZone: "UTC", day: "2-digit", month: "2-digit", year: "numeric" });
  const time = d.toLocaleTimeString("fr-FR", { timeZone: "UTC", hour: "2-digit", minute: "2-digit" });
  return `${date} à ${time}`;
}

// Même horodatage, plus parlant quand il est proche : « aujourd'hui à 14:30 », « hier à 09:00 », sinon la date.
export function formatWhen(iso: string): string {
  const near: Record<number, string> = { [-1]: "hier", 0: "aujourd'hui", 1: "demain" };
  const day = near[daysFromToday(iso)];
  const [date, time] = formatDateTime(iso).split(" à ");
  return `${day ?? date} à ${time}`;
}

// La même chose dans une phrase (« Publié … ») : « hier à 09:00 », ou « le 07/12/2026 à 14:30 ».
export function formatOn(iso: string): string {
  const when = formatWhen(iso);
  return /^\d/.test(when) ? `le ${when}` : when;
}

// Créneau d'intervention en toutes lettres : « mercredi 9 décembre à 13:34 ».
export function formatSlot(iso: string): string {
  const day = new Date(iso).toLocaleDateString("fr-FR", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });
  return `${day} à ${formatDateTime(iso).split(" à ")[1]}`;
}

// Créneau d'intervention dans un champ <input type="datetime-local"> (valeur "2026-12-09T10:00"), à l'heure du Maroc.
// Maroc = UTC+0 : la valeur du champ est envoyée telle quelle avec "+00:00" (l'API exige un fuseau).
export function slotToInput(iso: string | null): string {
  return iso ? new Date(iso).toISOString().slice(0, 16) : "";
}
export function inputToSlot(value: string): string | null {
  return value ? `${value}:00+00:00` : null;
}

export const TICKET_STATUS_LABELS: Record<TicketStatus, string> = {
  OPEN: "Ouvert",
  TROUBLESHOOTING: "Vérifications",
  SCHEDULED: "Intervention planifiée",
  IN_PROGRESS: "Intervention en cours",
  RESOLVED: "Résolu",
  CLOSED: "Clôturé",
  CANCELLED: "Annulé",
};

export const TICKET_STATUS_COLORS: Record<TicketStatus, string> = {
  OPEN: "bg-sky-100 text-sky-800",
  TROUBLESHOOTING: "bg-amber-100 text-amber-800",
  SCHEDULED: "bg-primary-100 text-primary-800",
  IN_PROGRESS: "bg-primary-100 text-primary-800",
  RESOLVED: "bg-green-100 text-green-800",
  CLOSED: "bg-slate-100 text-slate-700",
  CANCELLED: "bg-slate-100 text-slate-700",
};

export const SEVERITY_LABELS: Record<Severity, string> = {
  LOW: "Faible",
  MEDIUM: "Moyenne",
  HIGH: "Élevée",
  URGENT: "Urgente",
};

export const SEVERITY_COLORS: Record<Severity, string> = {
  LOW: "bg-slate-100 text-slate-700",
  MEDIUM: "bg-amber-100 text-amber-800",
  HIGH: "bg-orange-100 text-orange-800",
  URGENT: "bg-red-600 text-white",
};

// Lieu d'une demande, d'un bail ou d'un loyer : « Résidence Les Orangers Apt A1 ». Espaces insécables dans le nom
// du logement, pour ne pas couper « Apt / A1 » sur deux lignes.
export function place(p: { property_name: string; unit_label: string }): string {
  return `${p.property_name} ${p.unit_label.replace(/ /g, "\u00a0")}`;
}

// Raison de la gravité. Le repli par règles la termine par « Gravité retenue : HIGH. » : on retire cette phrase,
// l'étiquette de gravité le dit déjà en français.
export function severityReason(rationale: string): string {
  return rationale.replace(/\s*Gravité retenue : [A-Z]+\.$/, "");
}

// Qui a écrit un texte : l'IA, le repli par règles, ou une personne.
export const SOURCE_LABELS: Record<AiSource, string> = { AI: "assistant IA", FALLBACK: "règles de secours", STAFF: "personnel" };

export const CATEGORY_LABELS: Record<Category, string> = {
  PLUMBING: "Plomberie",
  ELECTRICAL: "Électricité",
  HVAC: "Chauffage / climatisation",
  APPLIANCE: "Électroménager",
  LOCK_ACCESS: "Serrure / accès",
  STRUCTURAL: "Murs, plafond, sol",
  GENERAL: "Autre",
};
