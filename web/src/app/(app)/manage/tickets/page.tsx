"use client";

// /manage/tickets : les demandes visibles par l'appelant (filtrées par l'API : tout le parc pour l'ADMIN,
// les biens affectés pour le MANAGER). Filtres par statut et gravité envoyés à l'API.
// Ordre d'affichage : demandes à traiter d'abord (pas clôturées ni annulées), puis les plus graves, puis les plus récentes.

import { useState } from "react";
import Link from "next/link";
import { CATEGORY_LABELS, SEVERITY_LABELS, TICKET_STATUS_LABELS, formatDateTime } from "@/lib/format";
import { useApi } from "@/lib/useApi";
import type { Severity, Ticket, TicketStatus } from "@/lib/types";
import {
  Empty,
  ErrorText,
  Loading,
  PageTitle,
  SeverityBadge,
  TicketStatusBadge,
  tableClass,
  tdClass,
  thClass,
} from "@/components/ui";

const STATUSES = Object.keys(TICKET_STATUS_LABELS) as TicketStatus[];
const SEVERITIES = Object.keys(SEVERITY_LABELS) as Severity[];
const DONE: TicketStatus[] = ["CLOSED", "CANCELLED"];

function priority(t: Ticket): number {
  const active = DONE.includes(t.status) ? 0 : 1;
  return active * 10 + SEVERITIES.indexOf(t.severity);
}

export default function StaffTicketsPage() {
  const [status, setStatus] = useState<TicketStatus | "">("");
  const [severity, setSeverity] = useState<Severity | "">("");
  const query = new URLSearchParams();
  if (status) query.set("status", status);
  if (severity) query.set("severity", severity);
  const { data, error } = useApi<{ tickets: Ticket[] }>(`/api/tickets${query.size ? `?${query}` : ""}`);

  // L'API renvoie les plus récentes d'abord ; le tri est stable, donc à priorité égale cet ordre est gardé.
  const tickets = [...(data?.tickets ?? [])].sort((a, b) => priority(b) - priority(a));

  return (
    <main className="p-8">
      <PageTitle>Demandes de maintenance</PageTitle>

      <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
        <span className="text-gray-600">Statut :</span>
        <select value={status} onChange={(e) => setStatus(e.target.value as TicketStatus | "")} className="rounded border px-2 py-1">
          <option value="">Tous</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {TICKET_STATUS_LABELS[s]}
            </option>
          ))}
        </select>
        <span className="ml-2 text-gray-600">Gravité :</span>
        <select value={severity} onChange={(e) => setSeverity(e.target.value as Severity | "")} className="rounded border px-2 py-1">
          <option value="">Toutes</option>
          {SEVERITIES.map((s) => (
            <option key={s} value={s}>
              {SEVERITY_LABELS[s]}
            </option>
          ))}
        </select>
      </div>

      <ErrorText message={error} />
      {!data && !error && <Loading />}
      {data && tickets.length === 0 && (
        <div className="mt-4">
          <Empty>Aucune demande.</Empty>
        </div>
      )}
      {tickets.length > 0 && (
        <table className={`${tableClass} mt-4`}>
          <thead>
            <tr>
              <th className={thClass}>Référence</th>
              <th className={thClass}>Problème</th>
              <th className={thClass}>Bien · logement</th>
              <th className={thClass}>Locataire</th>
              <th className={thClass}>Gravité</th>
              <th className={thClass}>Statut</th>
              <th className={thClass}>Créée le</th>
            </tr>
          </thead>
          <tbody>
            {tickets.map((t) => (
              <tr key={t.id} className={t.severity === "URGENT" && !DONE.includes(t.status) ? "bg-red-50" : undefined}>
                <td className={tdClass}>
                  <Link href={`/manage/tickets/${t.id}`} className="font-medium underline">
                    {t.reference}
                  </Link>
                </td>
                <td className={tdClass}>
                  {t.title}
                  <div className="text-xs text-gray-500">
                    {CATEGORY_LABELS[t.category]}
                    {t.needs_visit && " · visite demandée"}
                  </div>
                </td>
                <td className={tdClass}>
                  {t.property_name} · {t.unit_label}
                </td>
                <td className={tdClass}>{t.tenant_name}</td>
                <td className={tdClass}>
                  <SeverityBadge severity={t.severity} />
                </td>
                <td className={tdClass}>
                  <TicketStatusBadge status={t.status} />
                </td>
                <td className={tdClass}>{formatDateTime(t.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}
