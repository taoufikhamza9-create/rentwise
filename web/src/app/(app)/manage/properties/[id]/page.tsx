"use client";

// /manage/properties/[id] : un bien, ses logements, ses gestionnaires et ses baux.
// Un bien qui n'est pas à l'appelant : l'API répond 404 et la page affiche « Bien introuvable ».

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState, type SubmitEvent } from "react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate } from "@/lib/format";
import { errorMessage, useApi } from "@/lib/useApi";
import type { Lease, Person, PropertyDetail } from "@/lib/types";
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
} from "@/components/ui";

export default function PropertyPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const { data, error, reload } = useApi<{ property: PropertyDetail }>(`/api/properties/${id}`);
  const isAdmin = user.role === "ADMIN";

  if (error) {
    return (
      <main className="p-4 sm:p-8">
        <ErrorText message={error} />
        <Link href="/manage/properties" className="mt-4 inline-block underline">
          Retour aux biens
        </Link>
      </main>
    );
  }
  if (!data) return <main className="p-4 sm:p-8"><Loading /></main>;

  const property = data.property;
  return (
    <main className="p-4 sm:p-8">
      <Link href="/manage/properties" className="text-sm text-slate-600 underline">
        ← Biens
      </Link>
      <div className="mt-2">
        <PageTitle>{property.name}</PageTitle>
        <p className="text-slate-600">
          {property.address}, {property.city}
        </p>
      </div>

      {isAdmin && <EditProperty property={property} onSaved={reload} />}

      <Section title={`Logements (${property.units.length})`}>
        {property.units.length === 0 ? (
          <Empty>Aucun logement pour l&apos;instant.</Empty>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {property.units.map((u) => (
              <li key={u.id} className="rounded-lg border px-3 py-1 text-sm">
                {u.label}
                {u.floor !== null && <span className="text-slate-500"> · étage {u.floor}</span>}
              </li>
            ))}
          </ul>
        )}
        {isAdmin && <AddUnit propertyId={property.id} onAdded={reload} />}
      </Section>

      <Managers property={property} isAdmin={isAdmin} onChanged={reload} />
      <PropertyLeases propertyId={property.id} />
    </main>
  );
}

function EditProperty({ property, onSaved }: { property: PropertyDetail; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(property.name);
  const [address, setAddress] = useState(property.address);
  const [city, setCity] = useState(property.city);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={`${smallButtonClass} mt-3`}>
        Modifier
      </button>
    );
  }

  async function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await apiFetch(`/api/properties/${property.id}`, { method: "PATCH", body: { name, address, city } });
      setOpen(false);
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-4 grid max-w-2xl grid-cols-1 gap-3 sm:grid-cols-3">
      <Field label="Nom">
        <input required value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
      </Field>
      <Field label="Adresse">
        <input required value={address} onChange={(e) => setAddress(e.target.value)} className={inputClass} />
      </Field>
      <Field label="Ville">
        <input required value={city} onChange={(e) => setCity(e.target.value)} className={inputClass} />
      </Field>
      <div className="flex gap-2 sm:col-span-3">
        <button type="submit" disabled={saving} className={buttonClass}>
          Enregistrer
        </button>
        <button type="button" onClick={() => setOpen(false)} className={smallButtonClass}>
          Annuler
        </button>
      </div>
      <ErrorText message={error} />
    </form>
  );
}

function AddUnit({ propertyId, onAdded }: { propertyId: string; onAdded: () => void }) {
  const [label, setLabel] = useState("");
  const [floor, setFloor] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await apiFetch(`/api/properties/${propertyId}/units`, {
        method: "POST",
        body: { label, floor: floor === "" ? null : Number(floor) },
      });
      setLabel("");
      setFloor("");
      onAdded();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-4 flex flex-wrap items-end gap-3">
      <Field label="Nouveau logement">
        <input
          required
          placeholder="ex. Apt 3B"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          className={inputClass}
        />
      </Field>
      <Field label="Étage (facultatif)">
        <input type="number" value={floor} onChange={(e) => setFloor(e.target.value)} className={`${inputClass} w-28`} />
      </Field>
      <button type="submit" disabled={saving} className={buttonClass}>
        Ajouter
      </button>
      <ErrorText message={error} />
    </form>
  );
}

function Managers({ property, isAdmin, onChanged }: { property: PropertyDetail; isAdmin: boolean; onChanged: () => void }) {
  // Liste de tous les gestionnaires : seulement pour ADMIN (l'API la refuse aux autres).
  const all = useApi<{ managers: Person[] }>(isAdmin ? "/api/managers" : null);
  const [choice, setChoice] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const assignedIds = new Set(property.managers.map((m) => m.id));
  const available = (all.data?.managers ?? []).filter((m) => !assignedIds.has(m.id));

  async function run(action: () => Promise<unknown>) {
    setError(null);
    setBusy(true);
    try {
      await action();
      setChoice("");
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title="Gestionnaires">
      {property.managers.length === 0 ? (
        <Empty>Aucun gestionnaire affecté.</Empty>
      ) : (
        <ul className="space-y-1">
          {property.managers.map((m) => (
            <li key={m.id} className="flex items-center gap-3 text-sm">
              <span>
                {m.full_name} <span className="text-slate-500">({m.email})</span>
              </span>
              {isAdmin && (
                <button
                  type="button"
                  disabled={busy}
                  className={smallButtonClass}
                  onClick={() =>
                    run(() => apiFetch(`/api/properties/${property.id}/managers/${m.id}`, { method: "DELETE" }))
                  }
                >
                  Retirer
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {isAdmin && (
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <Field label="Affecter un gestionnaire">
            <select value={choice} onChange={(e) => setChoice(e.target.value)} className={inputClass}>
              <option value="">Choisir…</option>
              {available.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.full_name} ({m.email})
                </option>
              ))}
            </select>
          </Field>
          <button
            type="button"
            disabled={!choice || busy}
            className={buttonClass}
            onClick={() =>
              run(() => apiFetch(`/api/properties/${property.id}/managers`, { method: "POST", body: { user_id: choice } }))
            }
          >
            Affecter
          </button>
        </div>
      )}
      <ErrorText message={error ?? all.error} />
    </Section>
  );
}

function PropertyLeases({ propertyId }: { propertyId: string }) {
  const { data, error } = useApi<{ leases: Lease[] }>("/api/leases");
  const leases = (data?.leases ?? []).filter((l) => l.property_id === propertyId);

  return (
    <Section title="Baux de ce bien">
      <ErrorText message={error} />
      {data && leases.length === 0 && <Empty>Aucun bail pour ce bien.</Empty>}
      {leases.length > 0 && (
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>Logement</th>
              <th className={thClass}>Locataire</th>
              <th className={thClass}>Période</th>
              <th className={thClass}>Statut</th>
            </tr>
          </thead>
          <tbody>
            {leases.map((l) => (
              <tr key={l.id}>
                <td className={tdClass}>{l.unit_label}</td>
                <td className={tdClass}>{l.tenant_name}</td>
                <td className={tdClass}>
                  {formatDate(l.start_date)} → {formatDate(l.end_date)}
                </td>
                <td className={tdClass}>
                  <StatusBadge status={l.status} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Link href="/manage/leases" className="mt-3 inline-block text-sm underline">
        Gérer les baux
      </Link>
    </Section>
  );
}
