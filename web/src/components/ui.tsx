"use client";

// Petits composants d'affichage partagés par les pages de gestion et du portail.
// Charte (globals.css) : fond gris très clair, cartes blanches, couleur principale « primary » pour les actions seulement.

import { useEffect, type ReactNode } from "react";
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
  initials,
} from "@/lib/format";
import type { AiSource, LeaseStatus, Severity, TicketStatus } from "@/lib/types";
import { Icon, type IconName } from "./icons";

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

// Cadre d'une page : même largeur et mêmes marges partout. En bas, place pour la barre d'onglets du téléphone.
export function Page({ narrow = false, children }: { narrow?: boolean; children: ReactNode }) {
  return (
    <main id="content" className={`mx-auto w-full px-4 pb-28 pt-6 sm:px-8 lg:pb-12 lg:pt-10 ${narrow ? "max-w-3xl" : "max-w-6xl"}`}>
      {children}
    </main>
  );
}

// Haut de page : retour, titre, sous-titre, et l'action principale à droite (une seule par page).
export function PageHeader({
  title,
  subtitle,
  back,
  action,
}: {
  title: string;
  subtitle?: ReactNode;
  back?: { href: string; label: string };
  action?: ReactNode;
}) {
  // Titre de l'onglet du navigateur : utile avec plusieurs onglets ouverts.
  useEffect(() => {
    document.title = `${title} · RentWise`;
  }, [title]);

  return (
    <header className="mb-6">
      {back && <BackLink {...back} />}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <PageTitle>{title}</PageTitle>
          {subtitle && <div className="mt-1 text-slate-600">{subtitle}</div>}
        </div>
        {action}
      </div>
    </header>
  );
}

export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="-ml-1 mb-3 inline-flex items-center gap-1.5 rounded-md px-1 py-1 text-sm font-medium">
      <Icon name="back" className="h-4 w-4" />
      {label}
    </Link>
  );
}

export function PageTitle({ children }: { children: ReactNode }) {
  return <h1 className="text-2xl font-semibold tracking-tight text-balance text-brand sm:text-3xl">{children}</h1>;
}

// Carte blanche avec un titre. flush : le contenu (tableau, liste) touche les bords de la carte.
export function Section({
  title,
  action,
  flush = false,
  children,
}: {
  title: string;
  action?: ReactNode;
  flush?: boolean;
  children: ReactNode;
}) {
  return (
    <section className={`${cardClass} overflow-hidden`}>
      <div className="flex min-h-9 items-center justify-between gap-3 px-5 pt-4">
        <h2 className="text-base font-semibold text-slate-900">{title}</h2>
        {action}
      </div>
      <div className={flush ? "mt-3 border-t border-slate-100" : "px-5 pb-5 pt-3"}>{children}</div>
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

// Une page qui n'a pas pu charger : le message de l'API et un bouton pour réessayer.
export function LoadError({ message, onRetry }: { message: string | null; onRetry: () => void }) {
  if (!message) return null;
  return (
    <div role="alert" className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
      {message}
      <button type="button" onClick={onRetry} className={smallButtonClass}>
        Réessayer
      </button>
    </div>
  );
}

// Chargement : des lignes grises à la place du contenu, pour que la page ne saute pas à l'arrivée des données.
export function Loading({ rows = 4 }: { rows?: number }) {
  return (
    <div role="status" className={`${cardClass} divide-y divide-slate-100`}>
      <span className="sr-only">Chargement…</span>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex animate-pulse items-center gap-4 px-5 py-5">
          <span className="h-10 w-10 rounded-lg bg-slate-100" />
          <span className="flex-1 space-y-2">
            <span className="block h-3.5 w-2/5 rounded bg-slate-200" />
            <span className="block h-3 w-3/5 rounded bg-slate-100" />
          </span>
        </div>
      ))}
    </div>
  );
}

// Rien à afficher : dire pourquoi, et proposer la suite quand il y en a une.
export function Empty({ icon = "check", action, children }: { icon?: IconName; action?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-10 text-center text-sm text-slate-600">
      <span className="grid h-11 w-11 place-items-center rounded-full bg-slate-100 text-slate-500">
        <Icon name={icon} />
      </span>
      <div className="max-w-sm">{children}</div>
      {action}
    </div>
  );
}

// Filtres d'une liste : un bouton par vue, avec le nombre d'éléments.
export function FilterTabs<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string; count: number }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="-mx-4 flex gap-1.5 overflow-x-auto px-4 py-1 sm:mx-0 sm:flex-wrap sm:px-0">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={`inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-full px-3.5 text-sm font-medium ${
            o.value === value ? "bg-brand text-white" : "bg-white text-slate-600 ring-1 ring-inset ring-slate-200 hover:text-slate-900 hover:ring-slate-300"
          }`}
        >
          {o.label}
          <span className={`tabular-nums ${o.value === value ? "text-mint" : "text-slate-500"}`}>{o.count}</span>
        </button>
      ))}
    </div>
  );
}

export function SearchInput({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) {
  return (
    <div className="relative w-full sm:w-72">
      <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <input
        type="search"
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`${inputClass} h-10 pl-9 max-sm:text-base`}
      />
    </div>
  );
}

// Pastille ronde avec les initiales d'une personne.
export function Avatar({ name, className = "bg-slate-100 text-slate-600" }: { name: string; className?: string }) {
  return (
    <span aria-hidden="true" className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-xs font-semibold ${className}`}>
      {initials(name)}
    </span>
  );
}

// Encadré d'information. Rouge = danger, ambre = attention, sarcelle = maintenance, vert = tout va bien.
const NOTICE_COLORS = {
  danger: "border-red-200 bg-red-50 text-red-900",
  warning: "border-amber-200 bg-amber-50 text-amber-900",
  info: "border-primary-200 bg-primary-50 text-primary-800",
  success: "border-green-200 bg-green-50 text-green-900",
};
export function Notice({ tone, icon, children }: { tone: keyof typeof NOTICE_COLORS; icon: IconName; children: ReactNode }) {
  return (
    <div className={`flex gap-3 rounded-xl border px-4 py-3 text-sm ${NOTICE_COLORS[tone]}`}>
      <Icon name={icon} className="mt-0.5 h-5 w-5" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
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
export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-slate-700">{label}</span>
      <div className="mt-1.5">{children}</div>
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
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
// Action qu'on ne peut pas annuler (résilier, retirer) : dans une confirmation seulement.
export const dangerButtonClass =
  "inline-flex items-center justify-center whitespace-nowrap rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50";
// Surface blanche de base. Tableaux : classe « data-table » de globals.css.
export const cardClass = "rounded-xl border border-slate-200 bg-white shadow-sm";
