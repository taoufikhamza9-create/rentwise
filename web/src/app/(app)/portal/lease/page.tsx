"use client";

// /portal/lease : « Mon bail ». Le bail en cours en premier, puis l'historique (tous les baux du locataire).
// L'API ne renvoie au locataire que ses propres baux (l.tenant_id = id du jeton).

import type { ReactNode } from "react";
import { formatDate, formatMoney, place } from "@/lib/format";
import { useApi } from "@/lib/useApi";
import type { Lease } from "@/lib/types";
import { Icon } from "@/components/icons";
import { Empty, LoadError, Loading, Notice, Page, PageHeader, Section, StatusBadge, cardClass } from "@/components/ui";

export default function MyLeasePage() {
  const { data, error, reload } = useApi<{ leases: Lease[] }>("/api/leases");

  const leases = data?.leases ?? [];
  const current = leases.find((l) => l.status === "ACTIVE") ?? leases.find((l) => l.status === "PENDING");
  const history = leases.filter((l) => l !== current);

  return (
    <Page>
      <PageHeader title="Mon bail" />
      <LoadError message={error} onRetry={reload} />
      {!data && !error && <Loading rows={3} />}
      {data && (
        <div className="space-y-6">
          {current ? (
            <CurrentLease lease={current} />
          ) : (
            <div className={cardClass}>
              <Empty icon="lease">Vous n&apos;avez pas de bail en cours.</Empty>
            </div>
          )}
          {history.length > 0 && (
            <Section title="Anciens baux" flush>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Logement</th>
                    <th>Période</th>
                    <th>Loyer</th>
                    <th>Statut</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((l) => (
                    <tr key={l.id}>
                      <td className="font-medium text-slate-900">
                        {place(l)}
                      </td>
                      <td data-label="Période">
                        <span>
                          du {formatDate(l.start_date)} au {formatDate(l.end_date)}
                        </span>
                      </td>
                      <td data-label="Loyer" className="tabular-nums">
                        {formatMoney(l.monthly_rent)}
                      </td>
                      <td data-label="Statut">
                        <StatusBadge status={l.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Section>
          )}
        </div>
      )}
    </Page>
  );
}

function CurrentLease({ lease }: { lease: Lease }) {
  return (
    <section className={`${cardClass} p-5 sm:p-6`}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-slate-100 text-brand">
            <Icon name="home" className="h-6 w-6" />
          </span>
          <div>
            <h2 className="text-lg font-semibold text-slate-900">{lease.unit_label}</h2>
            <p className="text-slate-600">{lease.property_name}</p>
          </div>
        </div>
        <StatusBadge status={lease.status} />
      </div>
      {lease.status === "PENDING" && (
        <div className="mt-5">
          <Notice tone="warning" icon="clock">
            Ce bail est en attente de confirmation par la gestion.
          </Notice>
        </div>
      )}
      <dl className="mt-6 grid gap-x-6 gap-y-5 border-t border-slate-100 pt-5 sm:grid-cols-2 lg:grid-cols-4">
        <Fact label="Loyer mensuel">{formatMoney(lease.monthly_rent)}</Fact>
        <Fact label="À payer">le {lease.due_day} de chaque mois</Fact>
        <Fact label="Délai de grâce">
          {lease.grace_days} jour{lease.grace_days > 1 ? "s" : ""}
        </Fact>
        <Fact label="Période">
          {formatDate(lease.start_date)} au {formatDate(lease.end_date)}
        </Fact>
      </dl>
      {lease.notes && <p className="mt-5 border-t border-slate-100 pt-4 text-sm text-slate-700">{lease.notes}</p>}
    </section>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-slate-500">{label}</dt>
      <dd className="mt-0.5 font-medium text-slate-900">{children}</dd>
    </div>
  );
}
