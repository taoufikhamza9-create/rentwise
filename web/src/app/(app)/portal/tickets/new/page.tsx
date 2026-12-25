"use client";

// /portal/tickets/new : « Signaler un problème ».
// À l'envoi, l'API évalue la gravité (IA + règles) et prépare la checklist : cela peut prendre quelques secondes.
// Le ticket créé s'ouvre ensuite sur sa page, avec sa checklist.

import { useState, type SubmitEvent } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { CATEGORY_LABELS } from "@/lib/format";
import { errorMessage } from "@/lib/useApi";
import type { Category, TicketDetail } from "@/lib/types";
import { Icon } from "@/components/icons";
import { CATEGORY_ICONS } from "@/components/tickets";
import { AiStar, ErrorText, Field, Page, PageHeader, buttonClass, cardClass, inputClass } from "@/components/ui";

const CATEGORIES = Object.keys(CATEGORY_LABELS) as Category[];
const fieldClass = `${inputClass} max-sm:text-base`;

export default function NewTicketPage() {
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
      // Le bouton reste bloqué jusqu'à l'ouverture de la page : pas de double envoi.
      router.push(`/portal/tickets/${created.ticket.id}`);
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <Page narrow>
      <PageHeader back={{ href: "/portal/tickets", label: "Mes demandes" }} title="Signaler un problème" subtitle="Plus c'est précis, plus vite c'est réglé." />
      <form onSubmit={submit} className={`${cardClass} space-y-6 p-5 sm:p-6`}>
        <fieldset>
          <legend className="text-sm font-medium text-slate-700">Quel type de problème ?</legend>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {CATEGORIES.map((c) => (
              <label
                key={c}
                className="flex min-h-24 cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-slate-200 p-2 text-center text-sm font-medium text-slate-700 hover:border-slate-400 has-checked:border-primary-700 has-checked:bg-primary-50 has-checked:text-primary-800 has-checked:ring-1 has-checked:ring-primary-700 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary-600"
              >
                <input type="radio" name="category" required value={c} checked={category === c} onChange={() => setCategory(c)} className="sr-only" />
                <Icon name={CATEGORY_ICONS[c]} className="h-6 w-6" />
                {CATEGORY_LABELS[c]}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <Field label="En quelques mots">
              <input required value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="Ex. Fuite sous l'évier" className={fieldClass} />
            </Field>
          </div>
          <Field label="Pièce (facultatif)">
            <input value={location} onChange={(e) => setLocation(e.target.value)} maxLength={100} placeholder="Ex. Cuisine" className={fieldClass} />
          </Field>
        </div>
        <Field label="Description">
          <textarea
            required
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={2000}
            rows={5}
            placeholder="Ce que vous voyez, depuis quand, ce qui a déjà été essayé…"
            className={fieldClass}
          />
        </Field>
        <div>
          <ErrorText message={error} />
          <button type="submit" disabled={saving} className={`${buttonClass} mt-2 h-11 w-full sm:w-auto sm:px-6`}>
            {saving ? "Envoi en cours…" : "Envoyer la demande"}
          </button>
          <p role="status" className="mt-3 text-sm text-ai">
            {saving && (
              <>
                <AiStar className="mr-1.5 h-3.5 w-3.5 animate-pulse align-[-1px]" />
                Analyse de votre demande, quelques secondes…
              </>
            )}
          </p>
        </div>
      </form>
    </Page>
  );
}
