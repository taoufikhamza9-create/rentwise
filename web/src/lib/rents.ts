// Types et libellés des loyers, paiements et notifications (champs en snake_case, comme l'API).
// Fichier séparé de types.ts et format.ts pour ne pas toucher aux fichiers des écrans tickets (PR #26, #28).

// Statut calculé à la lecture par la vue rent_periods_with_status (décision n° 3), jamais stocké.
export type RentStatus = "UPCOMING" | "DUE" | "PAID" | "PARTIALLY_PAID" | "OVERDUE";

export const RENT_STATUSES: RentStatus[] = ["OVERDUE", "DUE", "PARTIALLY_PAID", "UPCOMING", "PAID"];

export interface RentPeriod {
  id: string;
  lease_id: string;
  status: RentStatus;
  period_month: string; // AAAA-MM-01
  due_date: string; // AAAA-MM-JJ
  amount_due: number;
  amount_paid: number;
  note: string | null;
  created_at: string;
  unit_id: string;
  unit_label: string;
  property_id: string;
  property_name: string;
  tenant_id: string;
  tenant_name: string;
}

export interface Payment {
  id: string;
  rent_period_id: string;
  amount: number;
  paid_on: string; // AAAA-MM-JJ
  reference: string | null;
  note: string | null;
  recorded_by: string;
  created_at: string;
}

export interface Notification {
  id: string;
  type: "TICKET_NEW" | "TICKET_URGENT" | "TICKET_UPDATE" | "RENT_DUE" | "RENT_OVERDUE" | "RENT_PAID";
  title: string;
  body: string;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

export const RENT_STATUS_LABELS: Record<RentStatus, string> = {
  UPCOMING: "À venir",
  DUE: "À payer",
  PARTIALLY_PAID: "Payé en partie",
  PAID: "Payé",
  OVERDUE: "En retard",
};

export const RENT_STATUS_COLORS: Record<RentStatus, string> = {
  UPCOMING: "bg-gray-100 text-gray-700",
  DUE: "bg-blue-100 text-blue-800",
  PARTIALLY_PAID: "bg-amber-100 text-amber-800",
  PAID: "bg-green-100 text-green-800",
  OVERDUE: "bg-red-100 text-red-800",
};

// Reste à payer, en centimes entiers pour éviter les erreurs d'arrondi (comme l'API).
export function remaining(r: Pick<RentPeriod, "amount_due" | "amount_paid">): number {
  return (Math.round(r.amount_due * 100) - Math.round(r.amount_paid * 100)) / 100;
}

// « 2026-12-01 » → « décembre 2026 ». Lu en UTC : jamais le mois d'avant.
export function formatMonth(isoDate: string): string {
  return new Date(`${isoDate.slice(0, 10)}T12:00:00Z`).toLocaleDateString("fr-FR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

// Horodatage de l'API → « 07/12/2026 14:30 ». Affiché en UTC = heure du Maroc (UTC+0 depuis le
// 20 septembre 2026), sans dépendre des données de fuseau du navigateur (même règle que l'API, PR #27).
export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  });
}

// Date du jour au Maroc (UTC+0) : « 2026-12-07 ». Mois en cours : « 2026-12 ».
export function today(): string {
  return new Date().toISOString().slice(0, 10);
}
export function currentMonth(): string {
  return today().slice(0, 7);
}
