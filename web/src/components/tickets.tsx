"use client";

// Morceaux d'écran des demandes, partagés par l'espace de gestion et le portail :
// ligne de liste, étapes d'une demande, historique.

import Link from "next/link";
import { CATEGORY_LABELS, TICKET_STATUS_LABELS, formatWhen, place } from "@/lib/format";
import { DONE_STATUSES } from "@/lib/tickets";
import { describeEvent } from "@/lib/ticketEvents";
import type { Category, Ticket, TicketEvent, TicketStatus } from "@/lib/types";
import { Icon, type IconName } from "./icons";
import { BrandCheck, SeverityBadge, TicketStatusBadge } from "./ui";

export const CATEGORY_ICONS: Record<Category, IconName> = {
  PLUMBING: "droplet",
  ELECTRICAL: "bolt",
  HVAC: "flame",
  APPLIANCE: "appliance",
  LOCK_ACCESS: "key",
  STRUCTURAL: "wall",
  GENERAL: "dots",
};

// Liste de demandes. Toute la ligne est cliquable : le lien du titre couvre la ligne (after:absolute).
// staff : montre aussi le bien, le logement et le locataire.
export function TicketList({ tickets, basePath, staff = false }: { tickets: Ticket[]; basePath: string; staff?: boolean }) {
  return (
    <ul className="divide-y divide-slate-100">
      {tickets.map((t) => {
        const urgent = t.severity === "URGENT" && !DONE_STATUSES.includes(t.status);
        return (
          <li key={t.id} className="relative flex items-start gap-4 px-5 py-4 hover:bg-slate-50 sm:items-center">
            <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-lg ${urgent ? "bg-red-100 text-red-700" : "bg-slate-100 text-slate-600"}`}>
              <Icon name={CATEGORY_ICONS[t.category]} />
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
              <div className="min-w-0">
                <Link href={`${basePath}/${t.id}`} className="font-medium text-slate-900 after:absolute after:inset-0">
                  {t.title}
                </Link>
                <p className="mt-0.5 text-sm text-slate-500">
                  {staff ? `${t.tenant_name}, ${place(t)}` : CATEGORY_LABELS[t.category]}
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  {t.reference}, {formatWhen(t.created_at)}
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap gap-1.5 sm:flex-col sm:items-end">
                <SeverityBadge severity={t.severity} />
                <TicketStatusBadge status={t.status} />
              </div>
            </div>
            <Icon name="chevron" className="hidden h-4 w-4 text-slate-400 sm:block" />
          </li>
        );
      })}
    </ul>
  );
}

const FLOW: TicketStatus[] = ["OPEN", "TROUBLESHOOTING", "SCHEDULED", "IN_PROGRESS", "RESOLVED"];
const STEP_LABELS: Partial<Record<TicketStatus, string>> = {
  OPEN: "Signalée",
  TROUBLESHOOTING: "Vérifications",
  SCHEDULED: "Planifiée",
  IN_PROGRESS: "En cours",
  RESOLVED: "Résolue",
};

// Étapes d'une demande. Les étapes passées viennent de l'historique : une étape sautée (résolue sans visite,
// urgence planifiée sans vérifications) n'est jamais montrée comme faite.
export function TicketProgress({ status, events }: { status: TicketStatus; events: TicketEvent[] }) {
  if (status === "CANCELLED") return <p className="text-sm text-slate-600">Cette demande a été annulée.</p>;

  const finished = status === "RESOLVED" || status === "CLOSED";
  const current = finished ? FLOW.length - 1 : FLOW.indexOf(status);
  const visited = new Set(events.filter((e) => e.type === "STATUS_CHANGE").map((e) => e.to_status));
  const steps = FLOW.map((step, i) => ({ step, i })).filter(
    ({ step, i }) => i >= current || step === "OPEN" || visited.has(step),
  );

  return (
    <ol aria-label="Étapes de la demande" className="flex">
      {steps.map(({ step, i }, n) => {
        const done = i < current || finished;
        const active = i === current && !finished;
        return (
          <li key={step} aria-current={active ? "step" : undefined} className="relative flex min-w-0 flex-1 flex-col items-center gap-2 text-center">
            {n > 0 && (
              <span
                aria-hidden="true"
                className={`absolute right-[calc(50%+16px)] top-[15px] h-0.5 w-[calc(100%-32px)] ${done || active ? "bg-primary-700" : "bg-slate-200"}`}
              />
            )}
            <span
              className={`grid h-8 w-8 place-items-center rounded-full ${
                done ? "bg-primary-700 text-white" : active ? "border-2 border-primary-700 bg-primary-50" : "border-2 border-slate-200 bg-white"
              }`}
            >
              {done && <BrandCheck className="h-4 w-4" />}
              {active && <span className="h-2.5 w-2.5 rounded-full bg-primary-700" />}
            </span>
            <span className={`text-xs sm:text-sm ${done || active ? "font-medium text-slate-900" : "text-slate-500"}`}>
              {STEP_LABELS[step] ?? TICKET_STATUS_LABELS[step]}
              <span className="sr-only">{done ? " : fait" : active ? " : étape actuelle" : " : à venir"}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

// Historique, le plus récent en haut.
export function Timeline({ events }: { events: TicketEvent[] }) {
  const recent = [...events].sort((a, b) => b.created_at.localeCompare(a.created_at));
  return (
    <ol className="space-y-5 border-l border-slate-200 pl-5 text-sm">
      {recent.map((e) => (
        <li key={e.id} className="relative">
          <span aria-hidden="true" className="absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-primary-600" />
          <p className="text-slate-800">{describeEvent(e)}</p>
          <p className="mt-0.5 text-xs text-slate-500">
            {formatWhen(e.created_at)}
            {e.actor_name && `, ${e.actor_name}`}
          </p>
        </li>
      ))}
    </ol>
  );
}
