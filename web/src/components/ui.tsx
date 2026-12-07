// Petits composants d'affichage partagés par les pages de gestion et du portail.

import type { ReactNode } from "react";
import {
  LEASE_STATUS_COLORS,
  LEASE_STATUS_LABELS,
  SEVERITY_COLORS,
  SEVERITY_LABELS,
  TICKET_STATUS_COLORS,
  TICKET_STATUS_LABELS,
} from "@/lib/format";
import type { LeaseStatus, Severity, TicketStatus } from "@/lib/types";

export function PageTitle({ children }: { children: ReactNode }) {
  return <h1 className="text-2xl font-bold">{children}</h1>;
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="mb-3 text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export function ErrorText({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="mt-2 text-sm text-red-600">
      {message}
    </p>
  );
}

export function Loading() {
  return <p className="mt-4 text-gray-500">Chargement…</p>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="text-gray-500">{children}</p>;
}

export function StatusBadge({ status }: { status: LeaseStatus }) {
  return (
    <span className={`rounded px-2 py-0.5 text-xs font-medium ${LEASE_STATUS_COLORS[status]}`}>
      {LEASE_STATUS_LABELS[status]}
    </span>
  );
}

export function TicketStatusBadge({ status }: { status: TicketStatus }) {
  return (
    <span className={`rounded px-2 py-0.5 text-xs font-medium ${TICKET_STATUS_COLORS[status]}`}>
      {TICKET_STATUS_LABELS[status]}
    </span>
  );
}

export function SeverityBadge({ severity }: { severity: Severity }) {
  return (
    <span className={`rounded px-2 py-0.5 text-xs font-medium ${SEVERITY_COLORS[severity]}`}>
      Gravité {SEVERITY_LABELS[severity].toLowerCase()}
    </span>
  );
}

// Champ de formulaire avec son libellé.
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="text-sm font-medium">{label}</span>
      <div className="mt-1">{children}</div>
    </label>
  );
}

export const inputClass = "w-full rounded border px-3 py-2";
export const buttonClass = "rounded bg-black px-3 py-2 text-white disabled:opacity-50";
export const smallButtonClass = "rounded border px-2 py-1 text-sm hover:bg-gray-100 disabled:opacity-50";
export const tableClass = "w-full border-collapse text-left text-sm";
export const thClass = "border-b px-2 py-2 font-medium text-gray-600";
export const tdClass = "border-b px-2 py-2";
