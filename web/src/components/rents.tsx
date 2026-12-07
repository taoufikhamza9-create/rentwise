"use client";

// Morceaux d'écran partagés par « Mes loyers » (/portal/rents) et « Loyers » (/manage/rents).

import { formatDate, formatMoney } from "@/lib/format";
import { RENT_STATUS_COLORS, RENT_STATUS_LABELS, type Payment, type RentStatus } from "@/lib/rents";
import { useApi } from "@/lib/useApi";
import { Empty, ErrorText, Loading } from "./ui";

export function RentStatusBadge({ status }: { status: RentStatus }) {
  return (
    <span className={`rounded px-2 py-0.5 text-xs font-medium ${RENT_STATUS_COLORS[status]}`}>
      {RENT_STATUS_LABELS[status]}
    </span>
  );
}

// Paiements d'un loyer (GET /api/rent-periods/:id), affichés sous sa ligne quand on l'ouvre.
// Pour la recharger après un nouveau paiement, la page change sa prop key (React la recrée).
export function PaymentList({ rentPeriodId }: { rentPeriodId: string }) {
  const { data, error } = useApi<{ payments: Payment[] }>(`/api/rent-periods/${rentPeriodId}`);
  if (error) return <ErrorText message={error} />;
  if (!data) return <Loading />;
  if (data.payments.length === 0) return <Empty>Aucun paiement enregistré pour ce loyer.</Empty>;
  return (
    <ul className="space-y-1 text-sm">
      {data.payments.map((p) => (
        <li key={p.id}>
          <span className="font-medium">{formatMoney(p.amount)}</span> payé le {formatDate(p.paid_on)}
          {p.reference && <span className="text-gray-600"> · réf. {p.reference}</span>}
          {p.note && <span className="text-gray-600"> · {p.note}</span>}
        </li>
      ))}
    </ul>
  );
}
