"use client";

// /manage/leases : les baux visibles (filtrés par l'API), leurs actions et le formulaire de création.
// Un bail est créé « en attente » (PENDING), puis activé ; un bail en cours peut être résilié.
// Créer, activer, résilier : ADMIN seulement (doc du J1, PR #13). Le MANAGER voit la liste en lecture.

import { useState, type SubmitEvent } from "react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { LEASE_STATUS_LABELS, formatDate, formatMoney } from "@/lib/format";
import { errorMessage, useApi } from "@/lib/useApi";
import type { Lease, LeaseStatus, Person, PropertyDetail, PropertySummary } from "@/lib/types";
import {
  Empty,
  ErrorText,
  Field,
  Loading,
  PageTitle,
  Section,
  StatusBadge,
  buttonClass,
  inputClass,
  smallButtonClass,
  tableClass,
  tdClass,
  thClass,
  selectClass,
} from "@/components/ui";

const STATUSES: LeaseStatus[] = ["PENDING", "ACTIVE", "EXPIRED", "TERMINATED"];

export default function LeasesPage() {
  const { user } = useAuth();
  const isAdmin = user.role === "ADMIN";
  const { data, error, reload } = useApi<{ leases: Lease[] }>("/api/leases");
  const [filter, setFilter] = useState<LeaseStatus | "">("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const leases = (data?.leases ?? []).filter((l) => !filter || l.status === filter);

  async function act(lease: Lease, action: "activate" | "terminate") {
    if (action === "terminate" && !window.confirm(`Résilier le bail de ${lease.tenant_name} (${lease.unit_label}) ?`)) {
      return;
    }
    setActionError(null);
    setBusyId(lease.id);
    try {
      await apiFetch(`/api/leases/${lease.id}/${action}`, { method: "POST" });
      reload();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <main className="p-4 sm:p-8">
      <PageTitle>Baux</PageTitle>
      <ErrorText message={error} />

      <div className="mt-4 flex items-center gap-2 text-sm">
        <span className="text-slate-600">Statut :</span>
        <select value={filter} onChange={(e) => setFilter(e.target.value as LeaseStatus | "")} className={selectClass}>
          <option value="">Tous</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {LEASE_STATUS_LABELS[s]}
            </option>
          ))}
        </select>
      </div>
      <ErrorText message={actionError} />

      {!data && !error && <Loading />}
      {data && leases.length === 0 && <div className="mt-4"><Empty>Aucun bail.</Empty></div>}
      {leases.length > 0 && (
        <table className={`${tableClass} mt-4`}>
          <thead>
            <tr>
              <th className={thClass}>Bien · logement</th>
              <th className={thClass}>Locataire</th>
              <th className={thClass}>Période</th>
              <th className={thClass}>Loyer</th>
              <th className={thClass}>Statut</th>
              {isAdmin && <th className={thClass}>Actions</th>}
            </tr>
          </thead>
          <tbody>
            {leases.map((l) => (
              <tr key={l.id}>
                <td className={tdClass}>
                  {l.property_name} · {l.unit_label}
                </td>
                <td className={tdClass}>{l.tenant_name}</td>
                <td className={tdClass}>
                  {formatDate(l.start_date)} → {formatDate(l.end_date)}
                </td>
                <td className={tdClass}>
                  {formatMoney(l.monthly_rent)}
                  <div className="text-xs text-slate-500">le {l.due_day} du mois</div>
                </td>
                <td className={tdClass}>
                  <StatusBadge status={l.status} />
                </td>
                {isAdmin && (
                  <td className={`${tdClass} space-x-2`}>
                    {l.status === "PENDING" && (
                      <button type="button" disabled={busyId === l.id} className={smallButtonClass} onClick={() => act(l, "activate")}>
                        Activer
                      </button>
                    )}
                    {(l.status === "PENDING" || l.status === "ACTIVE") && (
                      <button type="button" disabled={busyId === l.id} className={smallButtonClass} onClick={() => act(l, "terminate")}>
                        Résilier
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {isAdmin && <CreateLease onCreated={reload} />}
    </main>
  );
}

function CreateLease({ onCreated }: { onCreated: () => void }) {
  const properties = useApi<{ properties: PropertySummary[] }>("/api/properties");
  const tenants = useApi<{ tenants: Person[] }>("/api/tenants");

  const [propertyId, setPropertyId] = useState("");
  // Les logements du bien choisi viennent du détail du bien.
  const property = useApi<{ property: PropertyDetail }>(propertyId ? `/api/properties/${propertyId}` : null);
  const units = propertyId && property.data?.property.id === propertyId ? property.data.property.units : [];

  const [unitId, setUnitId] = useState("");
  const [tenantId, setTenantId] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [rent, setRent] = useState("");
  const [dueDay, setDueDay] = useState("5");
  const [graceDays, setGraceDays] = useState("5");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await apiFetch("/api/leases", {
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
      });
      setUnitId("");
      setTenantId("");
      setStartDate("");
      setEndDate("");
      setRent("");
      setNotes("");
      onCreated();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Section title="Nouveau bail (créé en attente)">
      <ErrorText message={properties.error ?? tenants.error ?? property.error} />
      <form onSubmit={submit} className="grid max-w-3xl grid-cols-1 gap-3 sm:grid-cols-3">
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
        <Field label="Logement">
          <select required value={unitId} onChange={(e) => setUnitId(e.target.value)} className={inputClass} disabled={!propertyId}>
            <option value="">{propertyId && units.length === 0 ? "Aucun logement" : "Choisir…"}</option>
            {units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.label}
              </option>
            ))}
          </select>
        </Field>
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
        <Field label="Début">
          <input type="date" required value={startDate} onChange={(e) => setStartDate(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Fin">
          <input type="date" required value={endDate} onChange={(e) => setEndDate(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Loyer mensuel (MAD)">
          <input
            type="number"
            required
            min="0.01"
            step="0.01"
            value={rent}
            onChange={(e) => setRent(e.target.value)}
            className={inputClass}
          />
        </Field>
        <Field label="Jour d'échéance (1 à 28)">
          <input type="number" required min="1" max="28" value={dueDay} onChange={(e) => setDueDay(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Jours de grâce">
          <input type="number" required min="0" max="60" value={graceDays} onChange={(e) => setGraceDays(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Notes (facultatif)">
          <input value={notes} onChange={(e) => setNotes(e.target.value)} className={inputClass} />
        </Field>
        <div className="sm:col-span-3">
          <button type="submit" disabled={saving} className={buttonClass}>
            {saving ? "Enregistrement…" : "Créer le bail"}
          </button>
          <ErrorText message={error} />
        </div>
      </form>
    </Section>
  );
}
