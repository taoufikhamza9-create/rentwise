"use client";

// Morceaux d'écran partagés par « Mes loyers » (/portal/rents) et « Loyers » (/manage/rents).

import { formatDate, formatMoney } from "@/lib/format";
import { RENT_STATUS_COLORS, RENT_STATUS_LABELS, remaining, type Payment, type RentPeriod, type RentStatus } from "@/lib/rents";
import { useApi } from "@/lib/useApi";
import { Icon } from "./icons";
import { ErrorText, badgeClass } from "./ui";

export function RentStatusBadge({ status }: { status: RentStatus }) {
  return (
    <span className={`${badgeClass} ${RENT_STATUS_COLORS[status]}`}>
      {RENT_STATUS_LABELS[status]}
    </span>
  );
}

// Part payée d'un montant (0 à 100 %).
export function PaidBar({ paid, due }: { paid: number; due: number }) {
  const percent = due > 0 ? Math.min(100, Math.round((paid / due) * 100)) : 0;
  return (
    <div role="img" aria-label={`${percent} % payé`} className="h-2 overflow-hidden rounded-full bg-slate-200">
      <div className="h-full rounded-full bg-primary-600" style={{ width: `${percent}%` }} />
    </div>
  );
}

// Détail d'un loyer, dans une fenêtre : ce qui est dû, ce qui est payé et les paiements reçus
// (GET /api/rent-periods/:id).
export function RentSummary({ rent }: { rent: RentPeriod }) {
  const { data, error } = useApi<{ payments: Payment[] }>(`/api/rent-periods/${rent.id}`);
  const left = remaining(rent);
  return (
    <div>
      <div className="flex items-end justify-between gap-4">
        <div>
          <p className="text-sm text-slate-600">{left > 0 ? "Reste à payer" : "Payé en entier"}</p>
          <p className="text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">{formatMoney(left > 0 ? left : rent.amount_paid)}</p>
        </div>
        <RentStatusBadge status={rent.status} />
      </div>
      <div className="mt-3">
        <PaidBar paid={rent.amount_paid} due={rent.amount_due} />
      </div>
      <p className="mt-2 text-sm text-slate-600">
        {formatMoney(rent.amount_paid)} payés sur {formatMoney(rent.amount_due)}, échéance le {formatDate(rent.due_date)}
      </p>
      {rent.note && <p className="mt-2 text-sm text-slate-600">Note : {rent.note}</p>}

      <h3 className="mt-6 text-sm font-semibold text-slate-900">Paiements reçus</h3>
      <ErrorText message={error} />
      {!data && !error && <p className="mt-2 animate-pulse text-sm text-slate-500">Chargement…</p>}
      {data?.payments.length === 0 && <p className="mt-2 text-sm text-slate-600">Aucun paiement enregistré pour ce loyer.</p>}
      {data && data.payments.length > 0 && (
        <ul className="mt-2 divide-y divide-slate-100 text-sm">
          {data.payments.map((p) => (
            <li key={p.id} className="flex items-start gap-3 py-2.5">
              <Icon name="check" className="mt-0.5 h-4 w-4 text-green-700" />
              <div className="min-w-0 flex-1">
                <p>Le {formatDate(p.paid_on)}</p>
                {(p.reference || p.note) && (
                  <p className="text-slate-500">{[p.reference && `Réf. ${p.reference}`, p.note].filter(Boolean).join(", ")}</p>
                )}
              </div>
              <p className="font-medium tabular-nums">{formatMoney(p.amount)}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
