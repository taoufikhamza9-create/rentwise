"use client";

// /manage/tickets : les demandes visibles par l'appelant (filtrées par l'API : tout le parc pour l'ADMIN,
// les biens affectés pour le MANAGER). La page charge la liste une fois, puis filtre dans le navigateur :
// les vues affichent leur nombre et la recherche est immédiate. Vue et gravité sont gardées dans l'URL.
// Ordre d'affichage : les plus graves d'abord, puis les plus récentes.

import { useState } from "react";
import { SEVERITY_LABELS, matches } from "@/lib/format";
import { DONE_STATUSES, SEVERITIES, byPriority, isActive, needsScheduling } from "@/lib/tickets";
import { useApi } from "@/lib/useApi";
import { useQueryParam } from "@/lib/useQueryParam";
import type { Severity, Ticket } from "@/lib/types";
import { TicketList } from "@/components/tickets";
import { Empty, FilterTabs, LoadError, Loading, Page, PageHeader, SearchInput, cardClass, selectClass, smallButtonClass } from "@/components/ui";

const VIEWS = ["active", "visit", "resolved", "done", "all"] as const;
type View = (typeof VIEWS)[number];
const VIEW_LABELS: Record<View, string> = {
  active: "En cours",
  visit: "Visites à planifier",
  resolved: "Résolues, à clôturer",
  done: "Terminées",
  all: "Toutes",
};
const IN_VIEW: Record<View, (t: Ticket) => boolean> = {
  active: isActive,
  visit: needsScheduling,
  resolved: (t) => t.status === "RESOLVED",
  done: (t) => DONE_STATUSES.includes(t.status),
  all: () => true,
};

export default function StaffTicketsPage() {
  const { data, error, reload } = useApi<{ tickets: Ticket[] }>("/api/tickets");
  const [view, setView] = useQueryParam<View>("view", VIEWS, "active");
  const [severity, setSeverity] = useQueryParam<Severity | "ALL">("severity", ["ALL", ...SEVERITIES], "ALL");
  const [search, setSearch] = useState("");

  // Les nombres des vues tiennent compte de la gravité et de la recherche : ils annoncent ce qu'un clic affichera.
  const found = byPriority(data?.tickets ?? []).filter(
    (t) =>
      (severity === "ALL" || t.severity === severity) &&
      matches(search, t.reference, t.title, t.tenant_name, t.property_name, t.unit_label),
  );
  const tickets = found.filter(IN_VIEW[view]);
  const filtered = severity !== "ALL" || search.trim() !== "";

  return (
    <Page>
      <PageHeader title="Demandes de maintenance" subtitle="Les plus graves en premier." />
      <LoadError message={error} onRetry={reload} />
      {!data && !error && <Loading rows={6} />}
      {data && (
        <>
          <div className="mb-4 space-y-3">
            <FilterTabs
              label="Filtrer les demandes"
              value={view}
              onChange={setView}
              options={VIEWS.map((v) => ({ value: v, label: VIEW_LABELS[v], count: found.filter(IN_VIEW[v]).length }))}
            />
            <div className="flex flex-wrap gap-2">
              <SearchInput value={search} onChange={setSearch} placeholder="Problème, locataire, bien…" />
              <select
                aria-label="Gravité"
                value={severity}
                onChange={(e) => setSeverity(e.target.value as Severity | "ALL")}
                className={`${selectClass} h-10`}
              >
                <option value="ALL">Toutes les gravités</option>
                {SEVERITIES.map((s) => (
                  <option key={s} value={s}>
                    Gravité {SEVERITY_LABELS[s].toLowerCase()}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className={`${cardClass} overflow-hidden`}>
            {tickets.length > 0 ? (
              <TicketList tickets={tickets} basePath="/manage/tickets" staff />
            ) : filtered ? (
              <Empty
                icon="search"
                action={
                  <button
                    type="button"
                    className={smallButtonClass}
                    onClick={() => {
                      setSearch("");
                      setSeverity("ALL");
                    }}
                  >
                    Effacer les filtres
                  </button>
                }
              >
                Aucune demande ne correspond à ces filtres.
              </Empty>
            ) : (
              <Empty>{view === "all" ? "Aucune demande pour l'instant." : "Rien dans cette liste."}</Empty>
            )}
          </div>
        </>
      )}
    </Page>
  );
}
