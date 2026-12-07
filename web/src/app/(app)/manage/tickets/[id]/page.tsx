"use client";

// /manage/tickets/[id] : une demande, côté personnel (ADMIN, MANAGER).
// - Statut : un bouton par passage permis (allowed_transitions, calculé par l'API). Planifier demande technicien
//   et créneau ; passer de « en cours » à « résolu » demande une note.
// - Messages au locataire (décision n° 6) : après une action, l'API prépare un brouillon (IA ou gabarit) ;
//   le personnel le relit, le corrige si besoin, puis le publie. Le locataire ne voit que les messages publiés.
// - Intervention, gravité, note interne, résultat de la checklist et historique.

import { useState, type ReactNode, type SubmitEvent } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { apiFetch } from "@/lib/api";
import {
  CATEGORY_LABELS,
  SEVERITY_LABELS,
  TICKET_STATUS_LABELS,
  formatDateTime,
  inputToSlot,
  slotToInput,
} from "@/lib/format";
import { describeEvent } from "@/lib/ticketEvents";
import { errorMessage, useApi } from "@/lib/useApi";
import type { Severity, StatusUpdate, Ticket, TicketDetail, TicketStatus } from "@/lib/types";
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
  smallButtonClass,
} from "@/components/ui";

const SEVERITIES = Object.keys(SEVERITY_LABELS) as Severity[];
const FINAL: TicketStatus[] = ["CLOSED", "CANCELLED"];

const SOURCE_LABELS = { AI: "assistant IA", FALLBACK: "règles de secours", STAFF: "personnel" } as const;

export default function StaffTicketPage() {
  const { id } = useParams<{ id: string }>();
  const { data, error, reload } = useApi<TicketDetail>(`/api/tickets/${id}`);

  if (error) {
    return (
      <main className="p-8">
        <ErrorText message={error} />
        <BackLink />
      </main>
    );
  }
  if (!data) {
    return (
      <main className="p-8">
        <Loading />
      </main>
    );
  }

  const { ticket, checklist, events, updates, allowed_transitions: allowed } = data;
  const editable = !FINAL.includes(ticket.status);
  const drafts = updates.filter((u) => !u.is_published);
  const published = updates.filter((u) => u.is_published);

  return (
    <main className="max-w-4xl p-8">
      <BackLink />
      <p className="mt-4 text-sm text-gray-500">
        {ticket.reference} · {CATEGORY_LABELS[ticket.category]}
        {ticket.location && ` · ${ticket.location}`} · créée le {formatDateTime(ticket.created_at)}
      </p>
      <PageTitle>{ticket.title}</PageTitle>
      <div className="mt-2 flex flex-wrap gap-2">
        <TicketStatusBadge status={ticket.status} />
        <SeverityBadge severity={ticket.severity} />
        {ticket.needs_visit && <span className="rounded bg-purple-100 px-2 py-0.5 text-xs font-medium text-purple-800">Visite demandée</span>}
      </div>
      <p className="mt-2 text-sm text-gray-600">
        {ticket.tenant_name} · {ticket.property_name} · {ticket.unit_label}
      </p>
      <p className="mt-3 whitespace-pre-line text-gray-700">{ticket.description}</p>
      <p className="mt-3 text-sm text-gray-600">
        <span className="font-medium">Gravité {SEVERITY_LABELS[ticket.severity].toLowerCase()}</span> (
        {SOURCE_LABELS[ticket.severity_source]}) : {ticket.severity_rationale}
      </p>

      {allowed.length > 0 && <StatusActions ticket={ticket} allowed={allowed} onDone={reload} />}

      <Section title="Messages au locataire">
        {drafts.length === 0 && published.length === 0 && (
          <Empty>Aucun message. Un brouillon est préparé après chaque action (statut, intervention, note).</Empty>
        )}
        <div className="space-y-3">
          {drafts.map((u) => (
            <Draft key={u.id} ticketId={ticket.id} update={u} onDone={reload} />
          ))}
          {published.map((u) => (
            <div key={u.id} className="rounded border p-3">
              <p className="text-xs text-green-700">Publié le {u.published_at && formatDateTime(u.published_at)}</p>
              <p className="font-medium">{u.title}</p>
              <p className="mt-1 whitespace-pre-line text-sm text-gray-700">{u.body}</p>
            </div>
          ))}
        </div>
      </Section>

      {editable && <Assignment ticket={ticket} onDone={reload} />}
      {editable && <SeverityForm ticket={ticket} onDone={reload} />}
      {editable && <NoteForm ticketId={ticket.id} onDone={reload} />}

      {checklist && (
        <Section title="Checklist du locataire">
          <p className="text-sm text-amber-900">Sécurité : {checklist.safety_warning}</p>
          <ol className="mt-2 space-y-1 text-sm">
            {checklist.steps.map((s) => (
              <li key={s.order}>
                <span className="inline-block w-5">{checklist.completed_at ? (s.done ? "✓" : "–") : `${s.order}.`}</span>
                {s.text}
              </li>
            ))}
          </ol>
          <p className="mt-2 text-sm text-gray-600">
            {checklist.completed_at
              ? `Rendue le ${formatDateTime(checklist.completed_at)} : ${ticket.needs_visit ? "visite demandée" : "pas de visite"}.`
              : "Pas encore remplie par le locataire."}{" "}
            Étapes proposées par : {SOURCE_LABELS[checklist.source]}.
          </p>
        </Section>
      )}

      <Section title="Historique">
        <ol className="space-y-2 text-sm">
          {events.map((e) => (
            <li key={e.id}>
              <span className="text-gray-500">{formatDateTime(e.created_at)}</span> · {describeEvent(e)}
              {e.actor_name && <span className="text-gray-500"> ({e.actor_name})</span>}
            </li>
          ))}
        </ol>
      </Section>
    </main>
  );
}

function BackLink() {
  return (
    <Link href="/manage/tickets" className="text-sm underline">
      ← Demandes
    </Link>
  );
}

// Formulaire réutilisé : état d'envoi et message d'erreur, puis rechargement de la page.
function useAction(onDone: () => void) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function run(action: () => Promise<unknown>): Promise<boolean> {
    setError(null);
    setBusy(true);
    try {
      await action();
      onDone();
      return true;
    } catch (err) {
      setError(errorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { error, busy, run };
}

// --- Statut ----------------------------------------------------------------------------------

const ACTION_LABELS: Record<TicketStatus, string> = {
  OPEN: "Rouvrir",
  TROUBLESHOOTING: "Vérifications",
  SCHEDULED: "Planifier l'intervention",
  IN_PROGRESS: "Intervention commencée",
  RESOLVED: "Marquer comme résolu",
  CLOSED: "Clôturer",
  CANCELLED: "Annuler la demande",
};

function StatusActions({ ticket, allowed, onDone }: { ticket: Ticket; allowed: TicketStatus[]; onDone: () => void }) {
  const { error, busy, run } = useAction(onDone);
  const [pending, setPending] = useState<TicketStatus | null>(null); // passage qui attend des informations
  const [technician, setTechnician] = useState(ticket.technician_name ?? "");
  const [phone, setPhone] = useState(ticket.technician_phone ?? "");
  const [slot, setSlot] = useState(slotToInput(ticket.scheduled_for));
  const [note, setNote] = useState("");

  // Ce que l'API exige (ticketTransitions.ts) : technicien et créneau pour planifier, note pour résoudre une intervention.
  const needsForm = (to: TicketStatus) => to === "SCHEDULED" || (to === "RESOLVED" && ticket.status === "IN_PROGRESS");

  const send = (to: TicketStatus) =>
    run(() =>
      apiFetch(`/api/tickets/${ticket.id}/transition`, {
        method: "POST",
        body:
          to === "SCHEDULED"
            ? { to, technician_name: technician.trim() || null, technician_phone: phone.trim() || null, scheduled_for: inputToSlot(slot) }
            : { to, note: note.trim() || null },
      }),
    ).then((ok) => ok && setPending(null));

  function click(to: TicketStatus) {
    if (needsForm(to)) return setPending(to);
    if (to === "CANCELLED" && !window.confirm("Annuler cette demande ? Le locataire sera prévenu.")) return;
    void send(to);
  }

  function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) void send(pending);
  }

  return (
    <Section title={`Statut : ${TICKET_STATUS_LABELS[ticket.status]}`}>
      <div className="flex flex-wrap gap-2">
        {allowed.map((to) => (
          <button key={to} type="button" disabled={busy} className={smallButtonClass} onClick={() => click(to)}>
            {ACTION_LABELS[to]}
          </button>
        ))}
      </div>
      {pending && (
        <form onSubmit={submit} className="mt-3 grid max-w-2xl grid-cols-1 gap-3 rounded border p-3 sm:grid-cols-3">
          {pending === "SCHEDULED" ? (
            <>
              <Field label="Technicien">
                <input required value={technician} onChange={(e) => setTechnician(e.target.value)} maxLength={100} className={inputClass} />
              </Field>
              <Field label="Téléphone (facultatif)">
                <input value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={30} className={inputClass} />
              </Field>
              <Field label="Créneau (heure du Maroc)">
                <input required type="datetime-local" value={slot} onChange={(e) => setSlot(e.target.value)} className={inputClass} />
              </Field>
            </>
          ) : (
            <div className="sm:col-span-3">
              <Field label="Note de résolution (ce qui a été fait)">
                <textarea required value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} rows={3} className={inputClass} />
              </Field>
            </div>
          )}
          <div className="flex gap-2 sm:col-span-3">
            <button type="submit" disabled={busy} className={buttonClass}>
              {ACTION_LABELS[pending]}
            </button>
            <button type="button" className={smallButtonClass} onClick={() => setPending(null)}>
              Fermer
            </button>
          </div>
        </form>
      )}
      <ErrorText message={error} />
    </Section>
  );
}

// --- Brouillon de message --------------------------------------------------------------------

function Draft({ ticketId, update, onDone }: { ticketId: string; update: StatusUpdate; onDone: () => void }) {
  const { error, busy, run } = useAction(onDone);
  const [title, setTitle] = useState(update.title);
  const [body, setBody] = useState(update.body);
  const changed = title !== update.title || body !== update.body;
  const path = `/api/tickets/${ticketId}/updates/${update.id}`;

  // Publier : si le texte a été corrigé, il est d'abord enregistré (source STAFF), puis publié.
  const publish = () =>
    run(async () => {
      if (changed) await apiFetch(path, { method: "PATCH", body: { title: title.trim(), body: body.trim() } });
      await apiFetch(`${path}/publish`, { method: "POST" });
    });

  return (
    <div className="rounded border border-amber-300 bg-amber-50 p-3">
      <p className="text-xs text-amber-800">
        Brouillon ({SOURCE_LABELS[update.source]}), préparé le {formatDateTime(update.created_at)} : à relire avant de publier.
      </p>
      <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={60} className={`${inputClass} mt-2 font-medium`} aria-label="Titre du message" />
      <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={500} rows={3} className={`${inputClass} mt-2`} aria-label="Message" />
      <div className="mt-2 flex gap-2">
        <button type="button" disabled={busy || !title.trim() || !body.trim()} className={buttonClass} onClick={() => void publish()}>
          Publier pour le locataire
        </button>
        {changed && (
          <button
            type="button"
            disabled={busy}
            className={smallButtonClass}
            onClick={() => void run(() => apiFetch(path, { method: "PATCH", body: { title: title.trim(), body: body.trim() } }))}
          >
            Enregistrer sans publier
          </button>
        )}
      </div>
      <ErrorText message={error} />
    </div>
  );
}

// --- Intervention, gravité, note ----------------------------------------------------------------

function FormSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Section title={title}>
      <div className="max-w-2xl">{children}</div>
    </Section>
  );
}

function Assignment({ ticket, onDone }: { ticket: Ticket; onDone: () => void }) {
  const { error, busy, run } = useAction(onDone);
  const [technician, setTechnician] = useState(ticket.technician_name ?? "");
  const [phone, setPhone] = useState(ticket.technician_phone ?? "");
  const [slot, setSlot] = useState(slotToInput(ticket.scheduled_for));

  function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    void run(() =>
      apiFetch(`/api/tickets/${ticket.id}/assignment`, {
        method: "PATCH",
        body: { technician_name: technician.trim() || null, technician_phone: phone.trim() || null, scheduled_for: inputToSlot(slot) },
      }),
    );
  }

  return (
    <FormSection title="Intervention">
      <form onSubmit={submit} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Field label="Technicien">
          <input value={technician} onChange={(e) => setTechnician(e.target.value)} maxLength={100} className={inputClass} />
        </Field>
        <Field label="Téléphone">
          <input value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={30} className={inputClass} />
        </Field>
        <Field label="Créneau (heure du Maroc)">
          <input type="datetime-local" value={slot} onChange={(e) => setSlot(e.target.value)} className={inputClass} />
        </Field>
        <div className="sm:col-span-3">
          <button type="submit" disabled={busy} className={smallButtonClass}>
            Enregistrer l&apos;intervention
          </button>
          <ErrorText message={error} />
        </div>
      </form>
    </FormSection>
  );
}

function SeverityForm({ ticket, onDone }: { ticket: Ticket; onDone: () => void }) {
  const { error, busy, run } = useAction(onDone);
  const [severity, setSeverity] = useState<Severity>(ticket.severity);
  const [reason, setReason] = useState("");

  function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    void run(() => apiFetch(`/api/tickets/${ticket.id}/severity`, { method: "PATCH", body: { severity, reason: reason.trim() } })).then(
      (ok) => ok && setReason(""),
    );
  }

  return (
    <FormSection title="Corriger la gravité">
      <form onSubmit={submit} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Field label="Gravité">
          <select value={severity} onChange={(e) => setSeverity(e.target.value as Severity)} className={inputClass}>
            {SEVERITIES.map((s) => (
              <option key={s} value={s}>
                {SEVERITY_LABELS[s]}
              </option>
            ))}
          </select>
        </Field>
        <div className="sm:col-span-2">
          <Field label="Raison">
            <input required value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} className={inputClass} />
          </Field>
        </div>
        <div className="sm:col-span-3">
          <button type="submit" disabled={busy || severity === ticket.severity} className={smallButtonClass}>
            Enregistrer la gravité
          </button>
          <ErrorText message={error} />
        </div>
      </form>
    </FormSection>
  );
}

function NoteForm({ ticketId, onDone }: { ticketId: string; onDone: () => void }) {
  const { error, busy, run } = useAction(onDone);
  const [note, setNote] = useState("");

  function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    void run(() => apiFetch(`/api/tickets/${ticketId}/notes`, { method: "POST", body: { note: note.trim() } })).then(
      (ok) => ok && setNote(""),
    );
  }

  return (
    <FormSection title="Ajouter une note">
      <form onSubmit={submit}>
        <textarea
          required
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={1000}
          rows={2}
          placeholder="Ex. Pièce commandée, arrivée prévue jeudi."
          className={inputClass}
        />
        <p className="text-xs text-gray-500">La note est dans l&apos;historique, et un brouillon de message est préparé pour le locataire.</p>
        <button type="submit" disabled={busy} className={`${smallButtonClass} mt-2`}>
          Ajouter la note
        </button>
        <ErrorText message={error} />
      </form>
    </FormSection>
  );
}
