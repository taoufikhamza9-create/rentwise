import type { LeaseStatus } from "./types";

// Mise en forme pour l'affichage, en français.

// "2026-01-01" → "01/01/2026". Lu comme une date locale (sans fuseau), donc jamais la veille.
export function formatDate(isoDate: string): string {
  const [year, month, day] = isoDate.slice(0, 10).split("-");
  return `${day}/${month}/${year}`;
}

// 4500.5 → "4 500,50 MAD"
export function formatMoney(amount: number): string {
  return `${amount.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MAD`;
}

export const LEASE_STATUS_LABELS: Record<LeaseStatus, string> = {
  PENDING: "En attente",
  ACTIVE: "Actif",
  EXPIRED: "Expiré",
  TERMINATED: "Résilié",
};

export const LEASE_STATUS_COLORS: Record<LeaseStatus, string> = {
  PENDING: "bg-amber-100 text-amber-800",
  ACTIVE: "bg-green-100 text-green-800",
  EXPIRED: "bg-gray-100 text-gray-700",
  TERMINATED: "bg-red-100 text-red-800",
};
