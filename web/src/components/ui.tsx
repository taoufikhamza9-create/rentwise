// Petits composants d'affichage partagés par les pages de gestion et du portail.
// Charte (globals.css) : fond gris très clair, cartes blanches, couleur principale « primary » pour les actions seulement.

import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  LEASE_STATUS_COLORS,
  LEASE_STATUS_LABELS,
  SEVERITY_COLORS,
  SEVERITY_LABELS,
  SOURCE_LABELS,
  TICKET_STATUS_COLORS,
  TICKET_STATUS_LABELS,
} from "@/lib/format";
import type { AiSource, LeaseStatus, Severity, TicketStatus } from "@/lib/types";

// Logo (charte graphique) : version sans slogan. « color » sur fond clair, « dark » sur fond sombre.
// La largeur suit la hauteur (h-…) : le logo n'est jamais déformé. Largeur minimale de la charte : 120 px.
export function Logo({ variant = "color", className = "h-7 sm:h-9" }: { variant?: "color" | "dark"; className?: string }) {
  return (
    <Image
      src={`/logo/rentwise-name-${variant}.svg`}
      alt="RentWise"
      width={175}
      height={36}
      loading="eager"
      className={`w-auto shrink-0 ${className}`}
    />
  );
}

// Étoile du logo (le point du « i ») : dans la charte, elle représente l'aide de l'IA.
export function AiStar({ className = "h-3 w-3" }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="690.23 59.48 28.43 28.44" fill="currentColor" className={`inline-block shrink-0 ${className}`}>
      <path d="M704.44 59.48C706.15 68.14 710 71.99 718.66 73.7C710 75.41 706.15 79.26 704.44 87.92C702.73 79.26 698.88 75.41 690.23 73.7C698.88 71.99 702.73 68.14 704.44 59.48Z" />
    </svg>
  );
}

// Coche du logo : une demande traitée, un loyer payé, une tâche faite.
export function BrandCheck({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="69 93 149.5 122" fill="currentColor" className={`inline-block shrink-0 ${className}`}>
      <path d="M70.38 162.79 83.14 152.07Q85.18 150.35 86.9 152.4L108.98 178.7C133.33 149.83 168.33 114.33 215 94.17Q216.67 93.5 217.67 95Q218.67 96.67 217.17 97.67C185 118.83 143.33 167.33 113.91 211.99Q111.41 215.82 108.41 212.25L70.05 166.54Q68.33 164.5 70.38 162.79Z" />
    </svg>
  );
}

// Origine d'un texte (gravité, checklist, message). L'indigo et l'étoile signalent l'IA, et elle seule.
export function SourceLabel({ source }: { source: AiSource }) {
  if (source !== "AI") return <>{SOURCE_LABELS[source]}</>;
  return (
    <span className="whitespace-nowrap font-medium text-ai">
      <AiStar className="mr-1 h-3 w-3 align-[-1px]" />
      {SOURCE_LABELS.AI}
    </span>
  );
}

// Raccourci de la page d'accueil : une carte cliquable vers une section.
// highlight : l'action principale de la page (bordure et titre en couleur principale), une seule par page.
export function ShortcutCard({
  href,
  title,
  description,
  highlight = false,
}: {
  href: string;
  title: string;
  description: string;
  highlight?: boolean;
}) {
  return (
    <Link
      href={href}
      className={`group block rounded-xl border bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md ${
        highlight ? "border-primary-200 ring-1 ring-primary-100" : "border-slate-200"
      }`}
    >
      <span className={`font-semibold ${highlight ? "text-primary-800" : "text-slate-900"}`}>
        {title} <span aria-hidden="true" className="inline-block transition group-hover:translate-x-0.5">→</span>
      </span>
      <span className="mt-1 block text-sm text-slate-500">{description}</span>
    </Link>
  );
}

export function PageTitle({ children }: { children: ReactNode }) {
  return <h1 className="text-2xl font-semibold tracking-tight text-brand">{children}</h1>;
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    // Carte blanche. Un tableau dans la carte perd son propre cadre (pas de double bordure).
    <section className="mt-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm [&_table]:border-0 [&_table]:shadow-none">
      <h2 className="mb-4 text-base font-semibold text-slate-900">{title}</h2>
      {children}
    </section>
  );
}

export function ErrorText({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
      {message}
    </p>
  );
}

export function Loading() {
  return <p className="mt-4 animate-pulse text-sm text-slate-500">Chargement…</p>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-lg border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-500">{children}</p>;
}

export function StatusBadge({ status }: { status: LeaseStatus }) {
  return (
    <span className={`${badgeClass} ${LEASE_STATUS_COLORS[status]}`}>
      {LEASE_STATUS_LABELS[status]}
    </span>
  );
}

export function TicketStatusBadge({ status }: { status: TicketStatus }) {
  return (
    <span className={`${badgeClass} ${TICKET_STATUS_COLORS[status]}`}>
      {TICKET_STATUS_LABELS[status]}
    </span>
  );
}

export function SeverityBadge({ severity }: { severity: Severity }) {
  return (
    <span className={`${badgeClass} ${SEVERITY_COLORS[severity]}`}>
      Gravité {SEVERITY_LABELS[severity].toLowerCase()}
    </span>
  );
}

// Champ de formulaire avec son libellé.
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-slate-700">{label}</span>
      <div className="mt-1">{children}</div>
    </label>
  );
}

// Pastille de statut : la couleur vient de format.ts (sens du statut), la forme d'ici.
export const badgeClass = "inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium";

const focusRing = "focus:border-primary-600 focus:outline-none focus:ring-2 focus:ring-primary-600/20";
export const inputClass = `w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm placeholder:text-slate-400 disabled:bg-slate-100 ${focusRing}`;
// Liste déroulante des filtres, au-dessus des tableaux.
export const selectClass = `rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm shadow-sm ${focusRing}`;
// Action principale : seul élément en couleur principale pleine.
export const buttonClass =
  "inline-flex items-center justify-center whitespace-nowrap rounded-lg bg-primary-700 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-primary-800 disabled:cursor-not-allowed disabled:opacity-50";
// Action secondaire : blanche, bordure grise.
export const smallButtonClass =
  "inline-flex items-center justify-center whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50";
export const tableClass =
  "w-full border-separate border-spacing-0 overflow-hidden rounded-xl border border-slate-200 bg-white text-left text-sm shadow-sm";
export const thClass = "border-b border-slate-200 bg-slate-50 px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500";
export const tdClass = "border-b border-slate-100 px-4 py-3 align-top";
