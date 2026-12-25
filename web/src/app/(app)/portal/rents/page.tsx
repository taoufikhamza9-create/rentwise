"use client";

// /portal/rents : « Mes loyers ». Tous les loyers du locataire (baux passés compris), les plus récents d'abord.
// L'API ne renvoie que les loyers de ses propres baux (l.tenant_id = id du jeton) ; le statut est calculé
// par la vue rent_periods_with_status (décision n° 3). Le locataire ne paie pas en ligne : la gestion saisit
// les paiements reçus, et il voit ici leur historique.

import { Fragment, useState } from "react";
import { formatDate, formatMoney } from "@/lib/format";
import { formatMonth, remaining, type RentPeriod } from "@/lib/rents";
import { useApi } from "@/lib/useApi";
import { Empty, ErrorText, Loading, PageTitle, smallButtonClass, tableClass, tdClass, thClass } from "@/components/ui";
import { PaymentList, RentStatusBadge } from "@/components/rents";

export default function MyRentsPage() {
  const { data, error } = useApi<{ rent_periods: RentPeriod[] }>("/api/rent-periods");
  const [openId, setOpenId] = useState<string | null>(null);

  const rents = data?.rent_periods ?? [];
  // Total encore dû sur les loyers déjà exigibles (à payer, payé en partie, en retard).
  const unpaid = rents.filter((r) => r.status === "DUE" || r.status === "PARTIALLY_PAID" || r.status === "OVERDUE");
  const totalLeft = unpaid.reduce((sum, r) => sum + remaining(r), 0);
  const overdue = rents.filter((r) => r.status === "OVERDUE");

  return (
    <main className="p-4 sm:p-8">
      <PageTitle>Mes loyers</PageTitle>
      <ErrorText message={error} />
      {!data && !error && <Loading />}

      {data && rents.length === 0 && (
        <div className="mt-4">
          <Empty>Aucun loyer pour l&apos;instant.</Empty>
        </div>
      )}

      {rents.length > 0 && (
        <div
          className={`mt-4 max-w-xl rounded-lg border p-4 ${overdue.length > 0 ? "border-red-300 bg-red-50" : unpaid.length > 0 ? "" : "border-green-300 bg-green-50"}`}
        >
          {unpaid.length === 0 ? (
            <p className="font-medium text-green-800">Vous êtes à jour : aucun loyer à payer.</p>
          ) : (
            <>
              <p className="font-medium">Reste à payer : {formatMoney(totalLeft)}</p>
              {overdue.length > 0 && (
                <p className="mt-1 text-sm text-red-800">
                  {overdue.length} loyer{overdue.length > 1 ? "s" : ""} en retard. Contactez votre gestionnaire si vous avez déjà payé.
                </p>
              )}
            </>
          )}
        </div>
      )}

      {rents.length > 0 && (
        <table className={`${tableClass} mt-6`}>
          <thead>
            <tr>
              <th className={thClass}>Mois</th>
              <th className={thClass}>Logement</th>
              <th className={thClass}>Échéance</th>
              <th className={thClass}>Montant</th>
              <th className={thClass}>Payé</th>
              <th className={thClass}>Statut</th>
              <th className={thClass}>Paiements</th>
            </tr>
          </thead>
          <tbody>
            {rents.map((r) => (
              <Fragment key={r.id}>
                <tr>
                  <td className={`${tdClass} capitalize`}>{formatMonth(r.period_month)}</td>
                  <td className={tdClass}>
                    {r.property_name} · {r.unit_label}
                  </td>
                  <td className={tdClass}>{formatDate(r.due_date)}</td>
                  <td className={tdClass}>{formatMoney(r.amount_due)}</td>
                  <td className={tdClass}>{formatMoney(r.amount_paid)}</td>
                  <td className={tdClass}>
                    <RentStatusBadge status={r.status} />
                  </td>
                  <td className={tdClass}>
                    <button type="button" className={smallButtonClass} onClick={() => setOpenId(openId === r.id ? null : r.id)}>
                      {openId === r.id ? "Masquer" : "Voir"}
                    </button>
                  </td>
                </tr>
                {openId === r.id && (
                  <tr>
                    <td colSpan={7} className={`${tdClass} bg-slate-50`}>
                      <PaymentList rentPeriodId={r.id} />
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}
