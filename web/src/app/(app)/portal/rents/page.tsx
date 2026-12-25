"use client";

// /portal/rents : « Mes loyers ». Tous les loyers du locataire (baux passés compris), les plus récents d'abord.
// L'API ne renvoie que les loyers de ses propres baux (l.tenant_id = id du jeton) ; le statut est calculé
// par la vue rent_periods_with_status (décision n° 3). Le locataire ne paie pas en ligne : la gestion saisit
// les paiements reçus, et il voit ici leur historique.

import { useState } from "react";
import { formatDate, formatMoney, place } from "@/lib/format";
import { formatMonth, remaining, type RentPeriod } from "@/lib/rents";
import { useApi } from "@/lib/useApi";
import { Dialog } from "@/components/Dialog";
import { Empty, LoadError, Loading, Notice, Page, PageHeader, Section, cardClass, smallButtonClass } from "@/components/ui";
import { RentStatusBadge, RentSummary } from "@/components/rents";

export default function MyRentsPage() {
  const { data, error, reload } = useApi<{ rent_periods: RentPeriod[] }>("/api/rent-periods");
  const [open, setOpen] = useState<RentPeriod | null>(null);
  const rents = data?.rent_periods ?? [];

  return (
    <Page>
      <PageHeader title="Mes loyers" />
      <LoadError message={error} onRetry={reload} />
      {!data && !error && <Loading />}
      {data && rents.length === 0 && (
        <div className={cardClass}>
          <Empty icon="rent">Aucun loyer pour l&apos;instant. Il apparaîtra ici dès que votre gestionnaire l&apos;aura créé.</Empty>
        </div>
      )}
      {rents.length > 0 && (
        <div className="space-y-6">
          <Balance rents={rents} />
          <Section title="Mois par mois" flush>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Mois</th>
                  <th>Échéance</th>
                  <th>Montant</th>
                  <th>Payé</th>
                  <th>Statut</th>
                  <th>
                    <span className="sr-only">Détail</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rents.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <span className="block font-medium text-slate-900 first-letter:uppercase">{formatMonth(r.period_month)}</span>
                      <span className="text-slate-500">
                        {place(r)}
                      </span>
                    </td>
                    <td data-label="Échéance">{formatDate(r.due_date)}</td>
                    <td data-label="Montant" className="tabular-nums">
                      {formatMoney(r.amount_due)}
                    </td>
                    <td data-label="Payé" className="tabular-nums">
                      {formatMoney(r.amount_paid)}
                    </td>
                    <td data-label="Statut">
                      <RentStatusBadge status={r.status} />
                    </td>
                    <td className="md:text-right">
                      <button
                        type="button"
                        aria-label={`Voir les paiements de ${formatMonth(r.period_month)}`}
                        className={`${smallButtonClass} max-md:mt-2 max-md:h-10 max-md:w-full`}
                        onClick={() => setOpen(r)}
                      >
                        Voir les paiements
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>
        </div>
      )}
      {open && (
        <Dialog title={`Loyer de ${formatMonth(open.period_month)}`} description={place(open)} onClose={() => setOpen(null)}>
          <RentSummary rent={open} />
        </Dialog>
      )}
    </Page>
  );
}

// Total encore dû sur les loyers déjà exigibles (à payer, payé en partie, en retard).
function Balance({ rents }: { rents: RentPeriod[] }) {
  const unpaid = rents.filter((r) => r.status === "DUE" || r.status === "PARTIALLY_PAID" || r.status === "OVERDUE");
  const overdue = rents.filter((r) => r.status === "OVERDUE").length;

  if (unpaid.length === 0) {
    return (
      <Notice tone="success" icon="check">
        <span className="font-semibold">Vous êtes à jour : aucun loyer à payer.</span>
      </Notice>
    );
  }
  return (
    <div className={`${cardClass} p-5 sm:p-6`}>
      <p className="text-sm text-slate-600">Reste à payer</p>
      <p className="mt-1 text-4xl font-semibold tracking-tight text-slate-900 tabular-nums">
        {formatMoney(unpaid.reduce((sum, r) => sum + remaining(r), 0))}
      </p>
      {overdue > 0 && (
        <p className="mt-3 text-sm text-slate-700">
          <span className="font-semibold text-red-700">
            {overdue} loyer{overdue > 1 ? "s" : ""} en retard.
          </span>{" "}
          Déjà payé ? Contactez votre gestionnaire pour qu&apos;il enregistre le paiement.
        </p>
      )}
    </div>
  );
}
