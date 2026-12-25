"use client";

// /portal/tickets : les demandes du locataire et le formulaire « Signaler un problème ».
// À l'envoi, l'API évalue la gravité (IA + règles) et prépare la checklist : cela peut prendre quelques secondes.
// Le ticket créé s'ouvre ensuite sur sa page, avec sa checklist.

import { useState, type SubmitEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { CATEGORY_LABELS, formatDateTime } from "@/lib/format";
import { errorMessage, useApi } from "@/lib/useApi";
import type { Category, Ticket, TicketDetail } from "@/lib/types";
import {
  Empty,
  ErrorText,
  Field,
  Loading,
  PageTitle,
  Section,
  SeverityBadge,
  TicketStatusBadge,
  buttonClass,
  inputClass,
  tableClass,
  tdClass,
  thClass,
} from "@/components/ui";

const CATEGORIES = Object.keys(CATEGORY_LABELS) as Category[];

export default function TenantTicketsPage() {
  const { data, error } = useApi<{ tickets: Ticket[] }>("/api/tickets");
  const tickets = data?.tickets ?? [];

  return (
    <main className="p-4 sm:p-8">
      <PageTitle>Mes demandes</PageTitle>
      <NewTicket />

      <Section title="Mes demandes en cours et passées">
        <ErrorText message={error} />
        {!data && !error && <Loading />}
        {data && tickets.length === 0 && <Empty>Aucune demande pour l&apos;instant.</Empty>}
        {tickets.length > 0 && (
          <table className={tableClass}>
            <thead>
              <tr>
                <th className={thClass}>Référence</th>
                <th className={thClass}>Problème</th>
                <th className={thClass}>Gravité</th>
                <th className={thClass}>Statut</th>
                <th className={thClass}>Créée le</th>
              </tr>
            </thead>
            <tbody>
              {tickets.map((t) => (
                <tr key={t.id}>
                  <td className={tdClass}>
                    <Link href={`/portal/tickets/${t.id}`} className="font-medium underline">
                      {t.reference}
                    </Link>
                  </td>
                  <td className={tdClass}>
                    {t.title}
                    <div className="text-xs text-slate-500">{CATEGORY_LABELS[t.category]}</div>
                  </td>
                  <td className={tdClass}>
                    <SeverityBadge severity={t.severity} />
                  </td>
                  <td className={tdClass}>
                    <TicketStatusBadge status={t.status} />
                  </td>
                  <td className={tdClass}>{formatDateTime(t.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>
    </main>
  );
}

function NewTicket() {
  const router = useRouter();
  const [category, setCategory] = useState<Category | "">("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [location, setLocation] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const created = await apiFetch<TicketDetail>("/api/tickets", {
        method: "POST",
        body: { category, title: title.trim(), description: description.trim(), location: location.trim() || null },
      });
      // La page du ticket montre la gravité, la consigne de sécurité et la checklist.
      router.push(`/portal/tickets/${created.ticket.id}`);
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <Section title="Signaler un problème">
      <form onSubmit={submit} className="grid max-w-3xl grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Type de problème">
          <select required value={category} onChange={(e) => setCategory(e.target.value as Category)} className={inputClass}>
            <option value="">Choisir…</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Pièce (facultatif)">
          <input value={location} onChange={(e) => setLocation(e.target.value)} maxLength={100} placeholder="Ex. Cuisine" className={inputClass} />
        </Field>
        <div className="sm:col-span-2">
          <Field label="En quelques mots">
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={120}
              placeholder="Ex. Fuite sous l'évier"
              className={inputClass}
            />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field label="Description">
            <textarea
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={2000}
              rows={4}
              placeholder="Ce que vous voyez, depuis quand, ce qui a déjà été essayé…"
              className={inputClass}
            />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <button type="submit" disabled={saving} className={buttonClass}>
            {saving ? "Analyse de la demande…" : "Envoyer la demande"}
          </button>
          <ErrorText message={error} />
        </div>
      </form>
    </Section>
  );
}
