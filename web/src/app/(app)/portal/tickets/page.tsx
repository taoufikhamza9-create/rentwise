"use client";

// /portal/tickets : les demandes du locataire, en cours puis passées. Le formulaire est sur /portal/tickets/new.

import Link from "next/link";
import { isActive } from "@/lib/tickets";
import { useApi } from "@/lib/useApi";
import type { Ticket } from "@/lib/types";
import { Icon } from "@/components/icons";
import { TicketList } from "@/components/tickets";
import { Empty, LoadError, Loading, Page, PageHeader, Section, buttonClass } from "@/components/ui";

export default function TenantTicketsPage() {
  const { data, error, reload } = useApi<{ tickets: Ticket[] }>("/api/tickets");
  const active = data?.tickets.filter(isActive) ?? [];
  const past = data?.tickets.filter((t) => !isActive(t)) ?? [];

  return (
    <Page>
      <PageHeader
        title="Mes demandes"
        action={
          <Link href="/portal/tickets/new" className={`${buttonClass} h-10 gap-2`}>
            <Icon name="plus" className="h-4 w-4" />
            Signaler un problème
          </Link>
        }
      />
      <LoadError message={error} onRetry={reload} />
      {!data && !error && <Loading />}
      {data && (
        <div className="space-y-6">
          <Section title="En cours" flush>
            {active.length === 0 ? <Empty>Aucune demande en cours.</Empty> : <TicketList tickets={active} basePath="/portal/tickets" />}
          </Section>
          {past.length > 0 && (
            <Section title="Passées" flush>
              <TicketList tickets={past} basePath="/portal/tickets" />
            </Section>
          )}
        </div>
      )}
    </Page>
  );
}
