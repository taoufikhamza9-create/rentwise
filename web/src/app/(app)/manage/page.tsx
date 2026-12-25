"use client";

// Tableau de bord de l'espace de gestion (ADMIN, MANAGER).
// Aucune nouvelle route : la page lit les demandes et les loyers que l'API laisse voir à l'appelant
// (tout son parc pour l'ADMIN, les biens affectés pour le MANAGER), puis compte dans le navigateur.
// - Chiffres : demandes urgentes en cours, visites à planifier, loyers en retard, loyers du mois.
// - « À traiter en priorité » : les 5 demandes en cours les plus graves.

import Link from "next/link";
import { formatDateTime, formatMoney } from "@/lib/format";
import { currentMonth, remaining, type RentPeriod } from "@/lib/rents";
import { DONE_STATUSES, ticketPriority } from "@/lib/tickets";
import type { Ticket, TicketStatus } from "@/lib/types";
import { useApi } from "@/lib/useApi";
import { useAuth } from "@/lib/auth";
import {
  Empty,
  ErrorText,
  Loading,
  PageTitle,
  Section,
  SeverityBadge,
  ShortcutCard,
  TicketStatusBadge,
} from "@/components/ui";

// En cours = ni résolue, ni clôturée, ni annulée : il reste une action au personnel.
const NOT_ACTIVE: TicketStatus[] = [...DONE_STATUSES, "RESOLVED"];

export default function Page() {
  const { user } = useAuth();
  const tickets = useApi<{ tickets: Ticket[] }>("/api/tickets");
  const rents = useApi<{ rent_periods: RentPeriod[] }>("/api/rent-periods");
  const firstName = user.full_name.split(" ")[0];

  return (
    <main className="p-4 sm:p-8">
      <PageTitle>Bonjour {firstName}</PageTitle>
      <p className="mt-1 text-slate-500">
        {user.role === "ADMIN" ? "Votre parc en un coup d'œil." : "Les biens qui vous sont confiés, en un coup d'œil."}
      </p>

      <ErrorText message={tickets.error ?? rents.error} />
      {(!tickets.data || !rents.data) && !tickets.error && !rents.error && <Loading />}
      {tickets.data && rents.data && <Dashboard tickets={tickets.data.tickets} rents={rents.data.rent_periods} />}

      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <ShortcutCard href="/manage/tickets" title="Demandes" description="Toutes les demandes, les plus urgentes en premier." highlight />
        <ShortcutCard href="/manage/rents" title="Loyers" description="Retards, paiements reçus, loyer du mois." />
        <ShortcutCard href="/manage/leases" title="Baux" description="Baux en cours, à activer ou terminés." />
        <ShortcutCard href="/manage/properties" title="Biens" description="Biens et logements." />
      </div>
    </main>
  );
}

function Dashboard({ tickets, rents }: { tickets: Ticket[]; rents: RentPeriod[] }) {
  const active = tickets.filter((t) => !NOT_ACTIVE.includes(t.status));
  const urgent = active.filter((t) => t.severity === "URGENT");
  // Visite demandée par le locataire (checklist) et pas encore planifiée.
  const toSchedule = active.filter((t) => t.needs_visit && (t.status === "OPEN" || t.status === "TROUBLESHOOTING"));

  const overdue = rents.filter((r) => r.status === "OVERDUE");
  const overdueLeft = overdue.reduce((sum, r) => sum + remaining(r), 0);
  // Loyers du mois en cours : encaissé sur dû (période AAAA-MM-01).
  const month = rents.filter((r) => r.period_month.startsWith(currentMonth()));
  const monthDue = month.reduce((sum, r) => sum + r.amount_due, 0);
  const monthPaid = month.reduce((sum, r) => sum + r.amount_paid, 0);

  const top = [...active].sort((a, b) => ticketPriority(b) - ticketPriority(a)).slice(0, 5);

  return (
    <>
      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          href="/manage/tickets"
          label="Demandes urgentes en cours"
          value={String(urgent.length)}
          detail={`${active.length} demande${active.length > 1 ? "s" : ""} en cours au total`}
          alert={urgent.length > 0}
        />
        <Stat
          href="/manage/tickets"
          label="Visites à planifier"
          value={String(toSchedule.length)}
          detail="Demandées par le locataire après ses vérifications"
          alert={toSchedule.length > 0}
        />
        <Stat
          href="/manage/rents"
          label="Loyers en retard"
          value={String(overdue.length)}
          detail={overdue.length > 0 ? `${formatMoney(overdueLeft)} à recouvrer` : "Aucun retard"}
          alert={overdue.length > 0}
        />
        <Stat
          href="/manage/rents"
          label="Loyers du mois encaissés"
          value={monthDue > 0 ? `${Math.round((monthPaid / monthDue) * 100)} %` : "–"}
          detail={monthDue > 0 ? `${formatMoney(monthPaid)} sur ${formatMoney(monthDue)}` : "Loyers du mois pas encore créés"}
        />
      </div>

      <Section title="À traiter en priorité">
        {top.length === 0 ? (
          <Empty>Aucune demande en cours.</Empty>
        ) : (
          <ul className="divide-y divide-slate-100">
            {top.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <Link href={`/manage/tickets/${t.id}`} className="font-medium">
                    {t.reference} · {t.title}
                  </Link>
                  <p className="text-xs text-slate-500">
                    {t.property_name} · {t.unit_label} · {t.tenant_name} · {formatDateTime(t.created_at)}
                    {t.needs_visit && " · visite demandée"}
                  </p>
                </div>
                <div className="flex gap-2">
                  <SeverityBadge severity={t.severity} />
                  <TicketStatusBadge status={t.status} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}

// Chiffre clé. alert : en rouge quand il y a quelque chose à faire (couleur de sens, pas la couleur principale).
function Stat({ href, label, value, detail, alert = false }: { href: string; label: string; value: string; detail: string; alert?: boolean }) {
  return (
    <Link
      href={href}
      className="block rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
    >
      <span className="block text-sm font-medium text-slate-500">{label}</span>
      <span className={`mt-2 block text-3xl font-semibold tracking-tight ${alert ? "text-red-600" : "text-slate-900"}`}>{value}</span>
      <span className="mt-1 block text-xs text-slate-500">{detail}</span>
    </Link>
  );
}
