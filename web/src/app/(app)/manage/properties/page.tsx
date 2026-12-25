"use client";

// /manage/properties : les biens visibles (filtrés par l'API) et, pour ADMIN, le formulaire de création.

import Link from "next/link";
import { useState, type SubmitEvent } from "react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { errorMessage, useApi } from "@/lib/useApi";
import type { PropertySummary } from "@/lib/types";
import {
  Empty,
  ErrorText,
  Field,
  Loading,
  PageTitle,
  Section,
  buttonClass,
  inputClass,
  tableClass,
  tdClass,
  thClass,
} from "@/components/ui";

export default function PropertiesPage() {
  const { user } = useAuth();
  const { data, error, reload } = useApi<{ properties: PropertySummary[] }>("/api/properties");

  return (
    <main className="p-4 sm:p-8">
      <PageTitle>Biens</PageTitle>
      <ErrorText message={error} />

      {!data && !error && <Loading />}
      {data && (
        <div className="mt-4">
          {data.properties.length === 0 ? (
            <Empty>
              {user.role === "MANAGER" ? "Aucun bien ne vous est affecté pour l'instant." : "Aucun bien pour l'instant."}
            </Empty>
          ) : (
            <table className={tableClass}>
              <thead>
                <tr>
                  <th className={thClass}>Nom</th>
                  <th className={thClass}>Adresse</th>
                  <th className={thClass}>Ville</th>
                  <th className={thClass}>Logements</th>
                </tr>
              </thead>
              <tbody>
                {data.properties.map((p) => (
                  <tr key={p.id}>
                    <td className={tdClass}>
                      <Link href={`/manage/properties/${p.id}`} className="font-medium underline">
                        {p.name}
                      </Link>
                    </td>
                    <td className={tdClass}>{p.address}</td>
                    <td className={tdClass}>{p.city}</td>
                    <td className={tdClass}>{p.unit_count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {user.role === "ADMIN" && <CreateProperty onCreated={reload} />}
    </main>
  );
}

function CreateProperty({ onCreated }: { onCreated: () => void }) {
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await apiFetch("/api/properties", { method: "POST", body: { name, address, city } });
      setName("");
      setAddress("");
      setCity("");
      onCreated();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Section title="Ajouter un bien">
      <form onSubmit={submit} className="grid max-w-2xl grid-cols-1 gap-3 sm:grid-cols-3">
        <Field label="Nom">
          <input required value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Adresse">
          <input required value={address} onChange={(e) => setAddress(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Ville">
          <input required value={city} onChange={(e) => setCity(e.target.value)} className={inputClass} />
        </Field>
        <div className="sm:col-span-3">
          <button type="submit" disabled={saving} className={buttonClass}>
            {saving ? "Enregistrement…" : "Ajouter le bien"}
          </button>
          <ErrorText message={error} />
        </div>
      </form>
    </Section>
  );
}
