"use client";

// /portal/lease : « Mon bail ». Le bail en cours en premier, puis l'historique (tous les baux du locataire).
// L'API ne renvoie au locataire que ses propres baux (l.tenant_id = id du jeton).

import { formatDate, formatMoney } from "@/lib/format";
import { useApi } from "@/lib/useApi";
import type { Lease } from "@/lib/types";
import { Empty, ErrorText, Loading, PageTitle, Section, StatusBadge, tableClass, tdClass, thClass } from "@/components/ui";

export default function MyLeasePage() {
  const { data, error } = useApi<{ leases: Lease[] }>("/api/leases");

  const leases = data?.leases ?? [];
  const current = leases.find((l) => l.status === "ACTIVE") ?? leases.find((l) => l.status === "PENDING");
  const history = leases.filter((l) => l !== current);

  return (
    <main className="p-4 sm:p-8">
      <PageTitle>Mon bail</PageTitle>
      <ErrorText message={error} />
      {!data && !error && <Loading />}

      {data && !current && (
        <div className="mt-4">
          <Empty>Vous n&apos;avez pas de bail en cours.</Empty>
        </div>
      )}

      {current && (
        <div className="mt-4 max-w-xl rounded-lg border p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">
              {current.property_name} · {current.unit_label}
            </h2>
            <StatusBadge status={current.status} />
          </div>
          {current.status === "PENDING" && (
            <p className="mt-2 text-sm text-amber-800">Ce bail est en attente de confirmation par la gestion.</p>
          )}
          <dl className="mt-4 grid grid-cols-2 gap-y-2 text-sm">
            <dt className="text-slate-600">Période</dt>
            <dd>
              du {formatDate(current.start_date)} au {formatDate(current.end_date)}
            </dd>
            <dt className="text-slate-600">Loyer mensuel</dt>
            <dd className="font-medium">{formatMoney(current.monthly_rent)}</dd>
            <dt className="text-slate-600">Échéance</dt>
            <dd>le {current.due_day} de chaque mois</dd>
            <dt className="text-slate-600">Délai de grâce</dt>
            <dd>
              {current.grace_days} jour{current.grace_days > 1 ? "s" : ""}
            </dd>
            {current.notes && (
              <>
                <dt className="text-slate-600">Notes</dt>
                <dd>{current.notes}</dd>
              </>
            )}
          </dl>
        </div>
      )}

      {history.length > 0 && (
        <Section title="Historique">
          <table className={tableClass}>
            <thead>
              <tr>
                <th className={thClass}>Logement</th>
                <th className={thClass}>Période</th>
                <th className={thClass}>Loyer</th>
                <th className={thClass}>Statut</th>
              </tr>
            </thead>
            <tbody>
              {history.map((l) => (
                <tr key={l.id}>
                  <td className={tdClass}>
                    {l.property_name} · {l.unit_label}
                  </td>
                  <td className={tdClass}>
                    {formatDate(l.start_date)} → {formatDate(l.end_date)}
                  </td>
                  <td className={tdClass}>{formatMoney(l.monthly_rent)}</td>
                  <td className={tdClass}>
                    <StatusBadge status={l.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}
    </main>
  );
}
