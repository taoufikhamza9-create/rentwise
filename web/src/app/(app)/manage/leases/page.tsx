"use client";

// /manage/leases : les baux visibles (filtrés par l'API), leurs actions et la création.
// Un bail est créé « en attente » (PENDING), puis activé ; un bail en cours peut être résilié.
// Créer, activer, résilier : ADMIN seulement (doc du J1, PR #13). Le MANAGER voit la liste en lecture.

import { useState, type SubmitEvent } from "react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { LEASE_STATUS_LABELS, daysFromToday, formatDate, formatMoney, matches, place } from "@/lib/format";
import { useAction } from "@/lib/useAction";
import { useApi } from "@/lib/useApi";
import { useQueryParam } from "@/lib/useQueryParam";
import type { Lease, LeaseStatus, Person, PropertyDetail, PropertySummary } from "@/lib/types";
import { ConfirmDialog, Dialog, DialogActions } from "@/components/Dialog";
import { useToast } from "@/components/Toast";
import { Icon } from "@/components/icons";
import {
  Empty,
  ErrorText,
  Field,
  FilterTabs,
  LoadError,
  Loading,
  Page,
  PageHeader,
  SearchInput,
  StatusBadge,
  buttonClass,
  cardClass,
  inputClass,
  smallButtonClass,
} from "@/components/ui";

const VIEWS: (LeaseStatus | "ALL")[] = ["ALL", "PENDING", "ACTIVE", "EXPIRED", "TERMINATED"];

export default function LeasesPage() {
  const { user } = useAuth();
  const toast = useToast();
  const isAdmin = user.role === "ADMIN";
  const { data, error, reload } = useApi<{ leases: Lease[] }>("/api/leases");
  const [view, setView] = useQueryParam<LeaseStatus | "ALL">("status", VIEWS, "ALL");
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const [terminating, setTerminating] = useState<Lease | null>(null);
  const activation = useAction();
  const termination = useAction();

  const found = (data?.leases ?? []).filter((l) => matches(search, l.tenant_name, l.property_name, l.unit_label));
  const inView = (v: LeaseStatus | "ALL") => found.filter((l) => v === "ALL" || l.status === v);
  const leases = inView(view);

  function activate(lease: Lease) {
    void activation.run(
      () => apiFetch(`/api/leases/${lease.id}/activate`, { method: "POST" }),
      () => {
        toast(`Le bail de ${lease.tenant_name} est actif.`);
        reload();
      },
    );
  }

  function terminate(lease: Lease) {
    void termination.run(
      () => apiFetch(`/api/leases/${lease.id}/terminate`, { method: "POST" }),
      () => {
        toast(`Le bail de ${lease.tenant_name} est résilié.`);
        setTerminating(null);
        reload();
      },
    );
  }

  return (
    <Page>
      <PageHeader
        title="Baux"
        subtitle={isAdmin ? "Un nouveau bail est créé en attente, puis activé." : "Les baux des biens qui vous sont confiés."}
        action={
          isAdmin && (
            <button type="button" onClick={() => setCreating(true)} className={`${buttonClass} h-10 gap-2`}>
              <Icon name="plus" className="h-4 w-4" />
              Nouveau bail
            </button>
          )
        }
      />
      <LoadError message={error} onRetry={reload} />
      {!data && !error && <Loading />}

      {data && (
        <>
          <div className="mb-4 space-y-3">
            <FilterTabs
              label="Filtrer les baux"
              value={view}
              onChange={setView}
              options={VIEWS.map((v) => ({ value: v, label: v === "ALL" ? "Tous" : LEASE_STATUS_LABELS[v], count: inView(v).length }))}
            />
            <SearchInput value={search} onChange={setSearch} placeholder="Locataire, bien, logement…" />
            <ErrorText message={activation.error} />
          </div>
          <div className={`${cardClass} overflow-hidden`}>
            {leases.length === 0 ? (
              <Empty icon="lease">Aucun bail dans cette liste.</Empty>
            ) : (
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Locataire</th>
                    <th>Période</th>
                    <th>Loyer</th>
                    <th>Statut</th>
                    {isAdmin && (
                      <th>
                        <span className="sr-only">Actions</span>
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {leases.map((l) => (
                    <tr key={l.id}>
                      <td>
                        <span className="block font-medium text-slate-900">{l.tenant_name}</span>
                        <span className="text-slate-500">
                          {place(l)}
                        </span>
                      </td>
                      <td data-label="Période">
                        <LeasePeriod lease={l} />
                      </td>
                      <td data-label="Loyer">
                        <div className="tabular-nums">
                          {formatMoney(l.monthly_rent)}
                          <span className="block text-xs text-slate-500">le {l.due_day} du mois</span>
                        </div>
                      </td>
                      <td data-label="Statut">
                        <StatusBadge status={l.status} />
                      </td>
                      {isAdmin && (
                        <td>
                          <div className="flex gap-2 max-md:mt-2 md:justify-end">
                            {(l.status === "PENDING" || l.status === "ACTIVE") && (
                              <button type="button" className={smallButtonClass} onClick={() => setTerminating(l)}>
                                Résilier
                              </button>
                            )}
                            {l.status === "PENDING" && (
                              <button type="button" disabled={activation.busy} className={`${buttonClass} px-3 py-1.5`} onClick={() => activate(l)}>
                                Activer
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}

      {creating && <CreateLeaseDialog onCreated={reload} onClose={() => setCreating(false)} />}
      {terminating && (
        <ConfirmDialog
          title="Résilier ce bail ?"
          label="Résilier le bail"
          busy={termination.busy}
          error={termination.error}
          onConfirm={() => terminate(terminating)}
          onClose={() => setTerminating(null)}
        >
          Le bail de <strong>{terminating.tenant_name}</strong> ({place(terminating)}) prendra fin. L&apos;historique
          des loyers et des demandes est conservé, mais un bail résilié ne peut pas être réactivé.
        </ConfirmDialog>
      )}
    </Page>
  );
}

// Dates du bail ; un bail actif qui se termine dans moins de deux mois est signalé.
function LeasePeriod({ lease }: { lease: Lease }) {
  const left = daysFromToday(lease.end_date);
  return (
    <div>
      du {formatDate(lease.start_date)} au {formatDate(lease.end_date)}
      {lease.status === "ACTIVE" && left >= 0 && left <= 60 && (
        <span className="block text-xs font-medium text-amber-800">{left === 0 ? "se termine aujourd'hui" : `se termine dans ${left} jour${left > 1 ? "s" : ""}`}</span>
      )}
    </div>
  );
}

function CreateLeaseDialog({ onCreated, onClose }: { onCreated: () => void; onClose: () => void }) {
  const toast = useToast();
  const { busy, error, run } = useAction();
  const properties = useApi<{ properties: PropertySummary[] }>("/api/properties");
  const tenants = useApi<{ tenants: Person[] }>("/api/tenants");

  const [propertyId, setPropertyId] = useState("");
  // Les logements du bien choisi viennent du détail du bien.
  const property = useApi<{ property: PropertyDetail }>(propertyId ? `/api/properties/${propertyId}` : null);
  const loaded = propertyId !== "" && property.data?.property.id === propertyId;
  const units = loaded ? property.data!.property.units : [];

  const [unitId, setUnitId] = useState("");
  const [tenantId, setTenantId] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [rent, setRent] = useState("");
  const [dueDay, setDueDay] = useState("5");
  const [graceDays, setGraceDays] = useState("5");
  const [notes, setNotes] = useState("");

  function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    void run(
      () =>
        apiFetch("/api/leases", {
          method: "POST",
          body: {
            unit_id: unitId,
            tenant_id: tenantId,
            start_date: startDate,
            end_date: endDate,
            monthly_rent: Number(rent),
            due_day: Number(dueDay),
            grace_days: Number(graceDays),
            notes: notes.trim() || null,
          },
        }),
      () => {
        toast("Bail créé en attente. Activez-le quand il est signé.");
        onCreated();
        onClose();
      },
    );
  }

  return (
    <Dialog wide title="Nouveau bail" description="Il est créé en attente : vous l'activez quand il est signé." onClose={onClose}>
      <ErrorText message={properties.error ?? tenants.error ?? property.error} />
      <form onSubmit={submit}>
        <div className="grid gap-4 sm:grid-cols-6">
          <div className="sm:col-span-3">
            <Field label="Bien">
              <select
                required
                value={propertyId}
                onChange={(e) => {
                  setPropertyId(e.target.value);
                  setUnitId("");
                }}
                className={inputClass}
              >
                <option value="">Choisir…</option>
                {properties.data?.properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="sm:col-span-3">
            <Field label="Logement">
              <select required value={unitId} onChange={(e) => setUnitId(e.target.value)} className={inputClass} disabled={!loaded}>
                <option value="">{!propertyId ? "Choisissez d'abord le bien" : !loaded ? "Chargement…" : units.length === 0 ? "Aucun logement" : "Choisir…"}</option>
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.label}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="sm:col-span-6">
            <Field label="Locataire">
              <select required value={tenantId} onChange={(e) => setTenantId(e.target.value)} className={inputClass}>
                <option value="">Choisir…</option>
                {tenants.data?.tenants.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.full_name} ({t.email})
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="sm:col-span-3">
            <Field label="Début">
              <input type="date" required value={startDate} onChange={(e) => setStartDate(e.target.value)} className={inputClass} />
            </Field>
          </div>
          <div className="sm:col-span-3">
            <Field label="Fin">
              <input type="date" required min={startDate || undefined} value={endDate} onChange={(e) => setEndDate(e.target.value)} className={inputClass} />
            </Field>
          </div>
          <div className="sm:col-span-2">
            <Field label="Loyer mensuel (MAD)">
              <input type="number" required min="0.01" step="0.01" value={rent} onChange={(e) => setRent(e.target.value)} className={inputClass} />
            </Field>
          </div>
          <div className="sm:col-span-2">
            <Field label="Jour d'échéance" hint="Entre le 1 et le 28 du mois.">
              <input type="number" required min="1" max="28" value={dueDay} onChange={(e) => setDueDay(e.target.value)} className={inputClass} />
            </Field>
          </div>
          <div className="sm:col-span-2">
            <Field label="Jours de grâce" hint="Avant de compter un retard.">
              <input type="number" required min="0" max="60" value={graceDays} onChange={(e) => setGraceDays(e.target.value)} className={inputClass} />
            </Field>
          </div>
          <div className="sm:col-span-6">
            <Field label="Notes (facultatif)">
              <input value={notes} onChange={(e) => setNotes(e.target.value)} className={inputClass} />
            </Field>
          </div>
        </div>
        <DialogActions label="Créer le bail" busy={busy} error={error} onCancel={onClose} />
      </form>
    </Dialog>
  );
}
