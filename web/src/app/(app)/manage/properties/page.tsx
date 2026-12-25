"use client";

// /manage/properties : les biens visibles (filtrés par l'API) et, pour ADMIN, la création d'un bien.

import Link from "next/link";
import { useState } from "react";
import { useAuth } from "@/lib/auth";
import { useApi } from "@/lib/useApi";
import type { PropertySummary } from "@/lib/types";
import { PropertyDialog } from "@/components/PropertyDialog";
import { Icon } from "@/components/icons";
import { Empty, LoadError, Loading, Page, PageHeader, buttonClass, cardClass } from "@/components/ui";

export default function PropertiesPage() {
  const { user } = useAuth();
  const isAdmin = user.role === "ADMIN";
  const { data, error, reload } = useApi<{ properties: PropertySummary[] }>("/api/properties");
  const [creating, setCreating] = useState(false);

  return (
    <Page>
      <PageHeader
        title="Biens"
        subtitle={isAdmin ? "Vos immeubles et leurs logements." : "Les biens qui vous sont confiés."}
        action={
          isAdmin && (
            <button type="button" onClick={() => setCreating(true)} className={`${buttonClass} h-10 gap-2`}>
              <Icon name="plus" className="h-4 w-4" />
              Ajouter un bien
            </button>
          )
        }
      />
      <LoadError message={error} onRetry={reload} />
      {!data && !error && <Loading rows={3} />}
      {data?.properties.length === 0 && (
        <div className={cardClass}>
          <Empty icon="building">
            {isAdmin ? "Aucun bien pour l'instant. Ajoutez le premier pour créer ses logements et ses baux." : "Aucun bien ne vous est affecté pour l'instant."}
          </Empty>
        </div>
      )}
      {data && data.properties.length > 0 && (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {data.properties.map((p) => (
            <li key={p.id} className={`${cardClass} group relative p-5 hover:border-slate-300 hover:shadow-md`}>
              <div className="flex items-start justify-between">
                <span className="grid h-12 w-12 place-items-center rounded-xl bg-slate-100 text-brand">
                  <Icon name="building" className="h-6 w-6" />
                </span>
                <Icon name="chevron" className="h-4 w-4 text-slate-400 group-hover:text-slate-700" />
              </div>
              <Link href={`/manage/properties/${p.id}`} className="mt-4 block text-lg font-semibold text-slate-900 after:absolute after:inset-0">
                {p.name}
              </Link>
              <p className="mt-0.5 text-sm text-slate-600">
                {p.address}, {p.city}
              </p>
              <p className="mt-4 text-sm font-medium text-slate-900">
                {p.unit_count} logement{p.unit_count > 1 ? "s" : ""}
              </p>
            </li>
          ))}
        </ul>
      )}
      {creating && <PropertyDialog onSaved={reload} onClose={() => setCreating(false)} />}
    </Page>
  );
}
