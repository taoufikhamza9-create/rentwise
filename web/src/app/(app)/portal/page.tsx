"use client";

// Accueil du portail locataire : signaler un problème (l'action principale), puis où on en est :
// prochaine intervention, loyer à payer, demandes en cours. Les routes sont celles des autres pages du portail.

import Link from "next/link";
import { useAuth } from "@/lib/auth";
import { formatDate, formatMoney, formatSlot } from "@/lib/format";
import { remaining, type RentPeriod } from "@/lib/rents";
import { isActive, upcomingVisits } from "@/lib/tickets";
import type { Ticket } from "@/lib/types";
import { useApi } from "@/lib/useApi";
import { Icon } from "@/components/icons";
import { TicketList } from "@/components/tickets";
import { Empty, LoadError, Loading, Page, PageHeader, Section } from "@/components/ui";

export default function PortalHomePage() {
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
      <PageHeader title={`Bonjour ${user.full_name.split(" ")[0]}`} />
      <ReportBanner />
      <LoadError message={error} onRetry={retry} />
      {(!tickets.data || !rents.data) && !error && <Loading />}
      {tickets.data && rents.data && <Overview tickets={tickets.data.tickets} rents={rents.data.rent_periods} />}
    </Page>
  );
}

// Le motif reste à droite, dans la partie vide : jamais sous le texte.
function ReportBanner() {
  return (
    <section className="relative mb-6 overflow-hidden rounded-2xl bg-night text-white">
      <div
        aria-hidden="true"
        className="absolute inset-y-0 right-0 hidden w-2/5 bg-[url(/logo/rentwise-pattern-dark.svg)] bg-size-[351px_156px] mask-l-from-50% mask-l-to-100% md:block"
      />
      <div className="relative max-w-xl p-6 sm:p-8">
        <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">Un problème dans votre logement&nbsp;?</h2>
        <p className="mt-2 text-slate-300">Décrivez-le en une minute. Vous recevez tout de suite les premières vérifications à faire.</p>
        <Link
          href="/portal/tickets/new"
          className="mt-5 inline-flex h-11 items-center gap-2 rounded-lg bg-mint px-5 font-semibold text-night hover:bg-primary-200 focus-visible:outline-mint"
        >
          <Icon name="plus" className="h-5 w-5" />
          Signaler un problème
        </Link>
      </div>
    </section>
  );
}

function Overview({ tickets, rents }: { tickets: Ticket[]; rents: RentPeriod[] }) {
  const active = tickets.filter(isActive);
  const visit = upcomingVisits(tickets)[0];

  return (
    <div className="grid items-start gap-6 lg:grid-cols-3">
      <div className="lg:col-span-2">
        <Section
          title="Mes demandes en cours"
          flush
          action={
            <Link href="/portal/tickets" className="text-sm font-medium">
              Tout voir
            </Link>
          }
        >
          {active.length === 0 ? <Empty>Aucune demande en cours.</Empty> : <TicketList tickets={active.slice(0, 4)} basePath="/portal/tickets" />}
        </Section>
      </div>
      <div className="space-y-6">
        {visit && (
          <Section title="Prochaine intervention">
            <div className="flex gap-3">
              <Icon name="calendar" className="mt-0.5 h-5 w-5 text-primary-700" />
              <div className="min-w-0 text-sm">
                <p className="font-medium text-slate-900 first-letter:uppercase">{formatSlot(visit.scheduled_for)}</p>
                {visit.technician_name && <p className="text-slate-600">avec {visit.technician_name}</p>}
                <Link href={`/portal/tickets/${visit.id}`} className="mt-1 inline-block font-medium">
                  {visit.title}
                </Link>
              </div>
            </div>
          </Section>
        )}
        <RentCard rents={rents} />
      </div>
    </div>
  );
}

function RentCard({ rents }: { rents: RentPeriod[] }) {
  const unpaid = rents.filter((r) => r.status === "DUE" || r.status === "PARTIALLY_PAID" || r.status === "OVERDUE");
  const late = unpaid.filter((r) => r.status === "OVERDUE").length;
  const total = unpaid.reduce((sum, r) => sum + remaining(r), 0);
  // Prochaine échéance parmi les loyers pas encore en retard.
  const nextDue = unpaid.filter((r) => r.status !== "OVERDUE").map((r) => r.due_date).sort()[0];

  return (
    <Section title="Mes loyers">
      {unpaid.length === 0 ? (
        <p className="flex items-center gap-2 text-sm font-medium text-green-800">
          <Icon name="check" className="h-5 w-5" />
          Vous êtes à jour.
        </p>
      ) : (
        <>
          <p className="text-sm text-slate-600">Reste à payer</p>
          <p className="text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">{formatMoney(total)}</p>
          {late > 0 ? (
            <p className="mt-1 text-sm font-medium text-red-700">
              {late} loyer{late > 1 ? "s" : ""} en retard
            </p>
          ) : (
            nextDue && <p className="mt-1 text-sm text-slate-600">avant le {formatDate(nextDue)}</p>
          )}
        </>
      )}
      <Link href="/portal/rents" className="mt-4 inline-block text-sm font-medium">
        Voir mes loyers
      </Link>
    </Section>
  );
}
