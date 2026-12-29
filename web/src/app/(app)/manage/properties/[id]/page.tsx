"use client";

// /manage/properties/[id] : un bien, ses logements (avec leur locataire), ses gestionnaires et ses baux.
// Un bien qui n'est pas à l'appelant : l'API répond 404 et la page affiche « Bien introuvable ».

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState, type SubmitEvent } from "react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate, formatMoney } from "@/lib/format";
import { useAction } from "@/lib/useAction";
import { useApi } from "@/lib/useApi";
import type { Lease, Person, PropertyDetail } from "@/lib/types";
import { ConfirmDialog, Dialog, DialogActions } from "@/components/Dialog";
import { PropertyDialog } from "@/components/PropertyDialog";
import { useToast } from "@/components/Toast";
import { Icon } from "@/components/icons";
import {
  Avatar,
  BackLink,
  Empty,
  ErrorText,
  Field,
  LoadError,
  Loading,
  Page,
  PageHeader,
  Section,
  StatusBadge,
  badgeClass,
  inputClass,
  smallButtonClass,
} from "@/components/ui";

const BACK = { href: "/manage/properties", label: "Biens" };

export default function PropertyPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const { data, error, reload } = useApi<{ property: PropertyDetail }>(`/api/properties/${id}`);
  const leases = useApi<{ leases: Lease[] }>("/api/leases");
  const [editing, setEditing] = useState(false);
  const isAdmin = user.role === "ADMIN";

  if (!data) {
    return (
      <Page>
        <BackLink {...BACK} />
        <LoadError message={error} onRetry={reload} />
        {!error && <Loading />}
      </Page>
    );
  }

  const property = data.property;
  const propertyLeases = leases.data?.leases.filter((l) => l.property_id === property.id) ?? null;

  return (
    <Page>
      <PageHeader
        back={BACK}
        title={property.name}
        subtitle={`${property.address}, ${property.city}`}
        action={
          isAdmin && (
            <button type="button" onClick={() => setEditing(true)} className={`${smallButtonClass} h-10 gap-2`}>
              <Icon name="pencil" className="h-4 w-4" />
              Modifier
            </button>
          )
        }
      />
      <LoadError message={error ?? leases.error} onRetry={leases.error ? leases.reload : reload} />

      <div className="grid items-start gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Units property={property} leases={propertyLeases} isAdmin={isAdmin} onChanged={reload} />
          {propertyLeases && <PropertyLeases leases={propertyLeases} />}
        </div>
        <Managers property={property} isAdmin={isAdmin} onChanged={reload} />
      </div>

      {editing && <PropertyDialog property={property} onSaved={reload} onClose={() => setEditing(false)} />}
    </Page>
  );
}

// Un logement est occupé quand il a un bail actif : on montre alors le locataire.
function Units({ property, leases, isAdmin, onChanged }: { property: PropertyDetail; leases: Lease[] | null; isAdmin: boolean; onChanged: () => void }) {
  const [adding, setAdding] = useState(false);
  const tenantOf = (unitId: string) => leases?.find((l) => l.unit_id === unitId && l.status === "ACTIVE")?.tenant_name;

  return (
    <Section
      title={`Logements (${property.units.length})`}
      action={
        isAdmin && (
          <button type="button" onClick={() => setAdding(true)} className={`${smallButtonClass} gap-1.5`}>
            <Icon name="plus" className="h-4 w-4" />
            Ajouter
          </button>
        )
      }
    >
      {property.units.length === 0 ? (
        <Empty icon="home">Aucun logement pour l&apos;instant.</Empty>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {property.units.map((u) => {
            const tenant = tenantOf(u.id);
            return (
              <li key={u.id} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-4 py-3">
                <div className="min-w-0">
                  <p className="font-medium text-slate-900">
                    {u.label}
                    {u.floor !== null && <span className="font-normal text-slate-500">, étage {u.floor}</span>}
                  </p>
                  {tenant && <p className="truncate text-sm text-slate-600">{tenant}</p>}
                </div>
                {leases && (
                  <span className={`${badgeClass} ${tenant ? "bg-green-100 text-green-800" : "bg-slate-100 text-slate-700"}`}>{tenant ? "Occupé" : "Libre"}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {adding && <AddUnitDialog propertyId={property.id} onAdded={onChanged} onClose={() => setAdding(false)} />}
    </Section>
  );
}

function AddUnitDialog({ propertyId, onAdded, onClose }: { propertyId: string; onAdded: () => void; onClose: () => void }) {
  const toast = useToast();
  const { busy, error, run } = useAction();
  const [label, setLabel] = useState("");
  const [floor, setFloor] = useState("");

  function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    void run(
      () => apiFetch(`/api/properties/${propertyId}/units`, { method: "POST", body: { label, floor: floor === "" ? null : Number(floor) } }),
      () => {
        toast(`Logement ${label} ajouté.`);
        onAdded();
        onClose();
      },
    );
  }

  return (
    <Dialog title="Ajouter un logement" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Nom du logement">
          <input required placeholder="Ex. Apt 3B" value={label} onChange={(e) => setLabel(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Étage (facultatif)">
          <input type="number" value={floor} onChange={(e) => setFloor(e.target.value)} className={inputClass} />
        </Field>
        <DialogActions label="Ajouter le logement" busy={busy} error={error} onCancel={onClose} />
      </form>
    </Dialog>
  );
}

function Managers({ property, isAdmin, onChanged }: { property: PropertyDetail; isAdmin: boolean; onChanged: () => void }) {
  const toast = useToast();
  // Liste de tous les gestionnaires : seulement pour ADMIN (l'API la refuse aux autres).
  const all = useApi<{ managers: Person[] }>(isAdmin ? "/api/managers" : null);
  const [choice, setChoice] = useState("");
  const [removing, setRemoving] = useState<Person | null>(null);
  const assignment = useAction();
  const removal = useAction();

  const assignedIds = new Set(property.managers.map((m) => m.id));
  const available = (all.data?.managers ?? []).filter((m) => !assignedIds.has(m.id));

  function assign(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    void assignment.run(
      () => apiFetch(`/api/properties/${property.id}/managers`, { method: "POST", body: { user_id: choice } }),
      () => {
        toast("Gestionnaire affecté à ce bien.");
        setChoice("");
        onChanged();
      },
    );
  }

  function remove(manager: Person) {
    void removal.run(
      () => apiFetch(`/api/properties/${property.id}/managers/${manager.id}`, { method: "DELETE" }),
      () => {
        toast(`${manager.full_name} n'a plus accès à ce bien.`);
        setRemoving(null);
        onChanged();
      },
    );
  }

  return (
    <Section title="Gestionnaires">
      {property.managers.length === 0 ? (
        <p className="text-sm text-slate-600">Aucun gestionnaire affecté.</p>
      ) : (
        <ul className="space-y-3">
          {property.managers.map((m) => (
            <li key={m.id} className="flex items-center gap-3 text-sm">
              <Avatar name={m.full_name} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-slate-900">{m.full_name}</span>
                <span className="block truncate text-slate-500">{m.email}</span>
              </span>
              {isAdmin && (
                <button type="button" className={smallButtonClass} aria-label={`Retirer ${m.full_name}`} onClick={() => setRemoving(m)}>
                  Retirer
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {isAdmin && available.length > 0 && (
        <form onSubmit={assign} className="mt-5 border-t border-slate-100 pt-4">
          <Field label="Affecter un gestionnaire">
            <select required value={choice} onChange={(e) => setChoice(e.target.value)} className={inputClass}>
              <option value="">Choisir…</option>
              {available.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.full_name} ({m.email})
                </option>
              ))}
            </select>
          </Field>
          <button type="submit" disabled={!choice || assignment.busy} className={`${smallButtonClass} mt-3 h-10 w-full`}>
            Affecter
          </button>
        </form>
      )}
      <ErrorText message={assignment.error ?? all.error} />

      {removing && (
        <ConfirmDialog
          title="Retirer ce gestionnaire ?"
          label="Retirer l'accès"
          busy={removal.busy}
          error={removal.error}
          onConfirm={() => remove(removing)}
          onClose={() => setRemoving(null)}
        >
          <strong>{removing.full_name}</strong> ne verra plus {property.name}, ni ses baux, ses loyers et ses demandes.
        </ConfirmDialog>
      )}
    </Section>
  );
}

function PropertyLeases({ leases }: { leases: Lease[] }) {
  return (
    <Section
      title="Baux"
      flush
      action={
        <Link href="/manage/leases" className="text-sm font-medium">
          Gérer les baux
        </Link>
      }
    >
      {leases.length === 0 ? (
        <Empty icon="lease">Aucun bail pour ce bien.</Empty>
      ) : (
        <table className="data-table">
          <thead>
            <tr>
              <th>Locataire</th>
              <th>Période</th>
              <th>Loyer</th>
              <th>Statut</th>
            </tr>
          </thead>
          <tbody>
            {leases.map((l) => (
              <tr key={l.id}>
                <td>
                  <span className="block font-medium text-slate-900">{l.tenant_name}</span>
                  <span className="text-slate-500">{l.unit_label}</span>
                </td>
                <td data-label="Période">
                  <span>
                    du {formatDate(l.start_date)} au {formatDate(l.end_date)}
                  </span>
                </td>
                <td data-label="Loyer" className="tabular-nums">
                  {formatMoney(l.monthly_rent)}
                </td>
                <td data-label="Statut">
                  <StatusBadge status={l.status} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Section>
  );
}
