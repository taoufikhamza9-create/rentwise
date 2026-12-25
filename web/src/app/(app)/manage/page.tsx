"use client";

// Tableau de bord de l'espace de gestion (ADMIN, MANAGER).
// Aucune nouvelle route : la page lit les demandes et les loyers que l'API laisse voir à l'appelant
// (tout son parc pour l'ADMIN, les biens affectés pour le MANAGER), puis compte dans le navigateur.
// Chaque chiffre ouvre la liste correspondante, déjà filtrée.

import Link from "next/link";
import { formatMoney, formatSlot, place } from "@/lib/format";
import { currentMonth, formatMonth, remaining, type RentPeriod } from "@/lib/rents";
import { byPriority, isActive, needsScheduling, upcomingVisits } from "@/lib/tickets";
import type { Ticket } from "@/lib/types";
import { useApi } from "@/lib/useApi";
import { useAuth } from "@/lib/auth";
import { Icon, type IconName } from "@/components/icons";
import { PaidBar } from "@/components/rents";
import { TicketList } from "@/components/tickets";
import { Empty, LoadError, Loading, Page, PageHeader, Section, cardClass } from "@/components/ui";

export default function DashboardPage() {
  const { user } = useAuth();
  const tickets = useApi<{ tickets: Ticket[] }>("/api/tickets");
  const rents = useApi<{ rent_periods: RentPeriod[] }>("/api/rent-periods");
  const error = tickets.error ?? rents.error;

  function retry() {
    tickets.reload();
    rents.reload();
  }

  return (
    <Page>
      <PageHeader
        title={`Bonjour ${user.full_name.split(" ")[0]}`}
        subtitle={user.role === "ADMIN" ? "Ce qui demande votre attention aujourd'hui." : "Ce qui demande votre attention dans les biens qui vous sont confiés."}
      />
      <LoadError message={error} onRetry={retry} />
      {(!tickets.data || !rents.data) && !error && <Loading rows={6} />}
      {tickets.data && rents.data && <Dashboard tickets={tickets.data.tickets} rents={rents.data.rent_periods} />}
    </Page>
  );
}

function Dashboard({ tickets, rents }: { tickets: Ticket[]; rents: RentPeriod[] }) {
  const active = tickets.filter(isActive);
  const urgent = active.filter((t) => t.severity === "URGENT");
  const toSchedule = active.filter(needsScheduling);
  const visits = upcomingVisits(tickets).slice(0, 4);

  const overdue = rents.filter((r) => r.status === "OVERDUE");
  const overdueLeft = overdue.reduce((sum, r) => sum + remaining(r), 0);
  // Loyers du mois en cours : encaissé sur dû (période AAAA-MM-01).
  const month = rents.filter((r) => r.period_month.startsWith(currentMonth()));
  const monthDue = month.reduce((sum, r) => sum + r.amount_due, 0);
  const monthPaid = month.reduce((sum, r) => sum + r.amount_paid, 0);

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat
          href="/manage/tickets?severity=URGENT"
          icon="alert"
          label={urgent.length > 1 ? "Demandes urgentes" : "Demande urgente"}
          value={urgent.length}
          detail={`sur ${active.length} demande${active.length > 1 ? "s" : ""} en cours`}
        />
        <Stat
          href="/manage/tickets?view=visit"
          icon="calendar"
          label={toSchedule.length > 1 ? "Visites à planifier" : "Visite à planifier"}
          value={toSchedule.length}
          detail={toSchedule.length > 0 ? "demandées par les locataires" : "tout est planifié"}
        />
        <Stat
          href="/manage/rents?status=OVERDUE"
          icon="rent"
          label="Loyers en retard"
          value={overdue.length}
          detail={overdue.length > 0 ? `${formatMoney(overdueLeft)} à recouvrer` : "aucun retard"}
        />
      </div>

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Section
            title="À traiter en priorité"
            flush
            action={
              <Link href="/manage/tickets" className="text-sm font-medium">
                Tout voir
              </Link>
            }
          >
            {active.length === 0 ? (
              <Empty>Aucune demande en cours. Tout est à jour.</Empty>
            ) : (
              <TicketList tickets={byPriority(active).slice(0, 5)} basePath="/manage/tickets" staff />
            )}
          </Section>
        </div>

        <div className="space-y-6">
          <Section title="Loyers du mois">
            <p className="text-sm text-slate-600 first-letter:uppercase">{formatMonth(`${currentMonth()}-01`)}</p>
            {monthDue === 0 ? (
              <p className="mt-2 text-sm text-slate-600">Les loyers de ce mois ne sont pas encore créés.</p>
            ) : (
              <>
                <p className="mb-3 mt-1 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">{formatMoney(monthPaid)}</p>
                <PaidBar paid={monthPaid} due={monthDue} />
                <p className="mt-2 text-sm text-slate-600">
                  encaissés sur {formatMoney(monthDue)} ({Math.round((monthPaid / monthDue) * 100)} %)
                </p>
              </>
            )}
            <Link href="/manage/rents" className="mt-4 inline-block text-sm font-medium">
              Voir les loyers
            </Link>
          </Section>

          <Section title="Prochaines interventions">
            {visits.length === 0 ? (
              <p className="text-sm text-slate-600">Aucune intervention à venir.</p>
            ) : (
              <ul className="space-y-4">
                {visits.map((t) => (
                  <li key={t.id} className="flex gap-3 text-sm">
                    <Icon name="calendar" className="mt-0.5 h-5 w-5 text-primary-700" />
                    <div className="min-w-0">
                      <Link href={`/manage/tickets/${t.id}`} className="font-medium">
                        {t.title}
                      </Link>
                      <p className="text-slate-600 first-letter:uppercase">{formatSlot(t.scheduled_for)}</p>
                      <p className="text-slate-500">
                        {t.technician_name && `${t.technician_name}, `}
                        {place(t)}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
      </div>
    </>
  );
}

// Chiffre clé. En rouge quand il y a quelque chose à faire (couleur de sens, pas la couleur principale).
function Stat({ href, icon, label, value, detail }: { href: string; icon: IconName; label: string; value: number; detail: string }) {
  const alert = value > 0;
  return (
    <Link href={href} className={`${cardClass} group flex items-center gap-4 p-5 hover:border-slate-300 hover:shadow-md`}>
      <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-xl ${alert ? "bg-red-50 text-red-600" : "bg-green-50 text-green-700"}`}>
        <Icon name={alert ? icon : "check"} className="h-6 w-6" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2 text-slate-900">
          <span className="text-3xl font-semibold tracking-tight tabular-nums">{value}</span>
          <span className="text-sm font-medium">{label}</span>
        </span>
        <span className="block text-sm text-slate-600">{detail}</span>
      </span>
      <Icon name="chevron" className="h-4 w-4 text-slate-400 group-hover:text-slate-700" />
    </Link>
  );
}
