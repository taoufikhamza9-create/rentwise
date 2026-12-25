"use client";

// /manage/tickets/[id] : une demande, côté personnel (ADMIN, MANAGER).
// - En haut : où en est la demande, et un bouton par passage permis (allowed_transitions, calculé par l'API).
//   L'étape suivante est le bouton principal. Planifier demande technicien et créneau ; résoudre demande une note.
// - Messages au locataire (décision n° 6) : après une action, l'API prépare un brouillon (IA ou gabarit) ;
//   le personnel le relit, le corrige si besoin, puis le publie. Le locataire ne voit que les messages publiés.
// - À droite : intervention, gravité, historique. Les modifications s'ouvrent dans une fenêtre.

import { useState, type SubmitEvent } from "react";
import { useParams } from "next/navigation";
import { apiFetch } from "@/lib/api";
import {
  CATEGORY_LABELS,
  SEVERITY_LABELS,
  TICKET_STATUS_LABELS,
  formatOn,
  formatSlot,
  inputToSlot,
  slotToInput,
  place,
  severityReason,
} from "@/lib/format";
import { SEVERITIES, needsScheduling } from "@/lib/tickets";
import { useAction } from "@/lib/useAction";
import { useApi } from "@/lib/useApi";
import type { Severity, StatusUpdate, Ticket, TicketChecklist, TicketDetail, TicketEvent, TicketStatus } from "@/lib/types";
import { ConfirmDialog, Dialog, DialogActions } from "@/components/Dialog";
import { useToast } from "@/components/Toast";
import { Icon } from "@/components/icons";
import { TicketProgress, Timeline } from "@/components/tickets";
import {
  BackLink,
  ErrorText,
  Field,
  LoadError,
  Loading,
  Notice,
  Page,
  PageHeader,
  Section,
  SeverityBadge,
  SourceLabel,
  TicketStatusBadge,
  badgeClass,
  buttonClass,
  cardClass,
  inputClass,
  smallButtonClass,
} from "@/components/ui";

const FINAL: TicketStatus[] = ["CLOSED", "CANCELLED"];
const BACK = { href: "/manage/tickets", label: "Demandes" };

export default function StaffTicketPage() {
  const { id } = useParams<{ id: string }>();
  const { data, error, reload } = useApi<TicketDetail>(`/api/tickets/${id}`);

  if (!data) {
    return (
      <Page>
        <BackLink {...BACK} />
        <LoadError message={error} onRetry={reload} />
        {!error && <Loading />}
      </Page>
    );
  }

  const { ticket, checklist, events, updates, allowed_transitions: allowed } = data;
  const editable = !FINAL.includes(ticket.status);

  return (
    <Page>
      <PageHeader
        back={BACK}
        title={ticket.title}
        subtitle={
          <>
            <p>
              {ticket.tenant_name}, {place(ticket)}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <SeverityBadge severity={ticket.severity} />
              <TicketStatusBadge status={ticket.status} />
              {needsScheduling(ticket) && <span className={`${badgeClass} bg-amber-100 text-amber-800`}>Visite demandée</span>}
            </div>
          </>
        }
      />
      <LoadError message={error} onRetry={reload} />

      <div className={`${cardClass} mb-6 p-5`}>
        <TicketProgress status={ticket.status} events={events} />
        {allowed.length > 0 && <StatusActions ticket={ticket} allowed={allowed} onDone={reload} />}
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Section title="Le problème">
            <p className="whitespace-pre-line text-slate-800">{ticket.description}</p>
            <p className="mt-4 text-sm text-slate-500">
              {ticket.reference}, {CATEGORY_LABELS[ticket.category].toLowerCase()}
              {ticket.location && `, ${ticket.location}`}, signalé {formatOn(ticket.created_at)}
            </p>
          </Section>
          <Messages ticketId={ticket.id} updates={updates} onDone={reload} />
          {checklist && <ChecklistResult checklist={checklist} needsVisit={ticket.needs_visit} />}
        </div>

        <div className="space-y-6">
          <Intervention ticket={ticket} editable={editable} onDone={reload} />
          <SeverityCard ticket={ticket} editable={editable} onDone={reload} />
          <History ticketId={ticket.id} events={events} editable={editable} onDone={reload} />
        </div>
      </div>
    </Page>
  );
}

// --- Statut ----------------------------------------------------------------------------------

const ACTION_LABELS: Record<TicketStatus, string> = {
  OPEN: "Rouvrir",
  TROUBLESHOOTING: "Vérifications",
  SCHEDULED: "Planifier l'intervention",
  IN_PROGRESS: "Démarrer l'intervention",
  RESOLVED: "Marquer comme résolue",
  CLOSED: "Clôturer la demande",
  CANCELLED: "Annuler la demande",
};

function StatusActions({ ticket, allowed, onDone }: { ticket: Ticket; allowed: TicketStatus[]; onDone: () => void }) {
  const toast = useToast();
  const { busy, error, run } = useAction();
  const [pending, setPending] = useState<TicketStatus | null>(null); // passage ouvert dans une fenêtre
  const [note, setNote] = useState("");

  // Depuis « résolue », IN_PROGRESS est un retour en arrière : l'étape suivante est la clôture.
  const reopening = ticket.status === "RESOLVED";
  const label = (to: TicketStatus) => (to === "IN_PROGRESS" && reopening ? "Reprendre l'intervention" : ACTION_LABELS[to]);
  const next = allowed.find((to) => to !== "CANCELLED" && !(to === "IN_PROGRESS" && reopening));
  const others = allowed.filter((to) => to !== next);

  // Ce que l'API exige (ticketTransitions.ts) : technicien et créneau pour planifier, note pour résoudre une intervention.
  const needsDialog = (to: TicketStatus) => to === "SCHEDULED" || to === "CANCELLED" || (to === "RESOLVED" && ticket.status === "IN_PROGRESS");

  const send = (to: TicketStatus, body: object = {}) =>
    run(
      () => apiFetch(`/api/tickets/${ticket.id}/transition`, { method: "POST", body: { to, ...body } }),
      () => {
        toast(`Nouveau statut : ${TICKET_STATUS_LABELS[to].toLowerCase()}.`);
        setPending(null);
        setNote("");
        onDone();
      },
    );

  const click = (to: TicketStatus) => (needsDialog(to) ? setPending(to) : void send(to));

  return (
    <div className="mt-6 border-t border-slate-100 pt-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        {next && (
          <button type="button" disabled={busy} className={`${buttonClass} h-10`} onClick={() => click(next)}>
            {label(next)}
          </button>
        )}
        {others.map((to) => (
          <button key={to} type="button" disabled={busy} className={`${smallButtonClass} h-10 px-4`} onClick={() => click(to)}>
            {label(to)}
          </button>
        ))}
      </div>
      {!pending && <ErrorText message={error} />}

      {pending === "SCHEDULED" && (
        <InterventionDialog
          ticket={ticket}
          required
          title="Planifier l'intervention"
          label="Planifier"
          busy={busy}
          error={error}
          onSubmit={(values) => void send("SCHEDULED", values)}
          onClose={() => setPending(null)}
        />
      )}
      {pending === "RESOLVED" && (
        <Dialog title="Marquer comme résolue" description="Un brouillon de message est préparé pour le locataire." onClose={() => setPending(null)}>
          <form
            onSubmit={(e: SubmitEvent<HTMLFormElement>) => {
              e.preventDefault();
              void send("RESOLVED", { note: note.trim() });
            }}
          >
            <Field label="Ce qui a été fait">
              <textarea
                required
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={1000}
                rows={4}
                placeholder="Ex. Joint du siphon remplacé, plus aucune fuite."
                className={inputClass}
              />
            </Field>
            <DialogActions label="Marquer comme résolue" busy={busy} error={error} onCancel={() => setPending(null)} />
          </form>
        </Dialog>
      )}
      {pending === "CANCELLED" && (
        <ConfirmDialog
          title="Annuler cette demande ?"
          label="Annuler la demande"
          busy={busy}
          error={error}
          onConfirm={() => void send("CANCELLED")}
          onClose={() => setPending(null)}
        >
          Le locataire sera prévenu. Une demande annulée ne peut pas être rouverte.
        </ConfirmDialog>
      )}
    </div>
  );
}

// --- Messages au locataire -------------------------------------------------------------------

function Messages({ ticketId, updates, onDone }: { ticketId: string; updates: StatusUpdate[]; onDone: () => void }) {
  const drafts = updates.filter((u) => !u.is_published);
  const published = updates.filter((u) => u.is_published);
  return (
    <Section title="Messages au locataire">
      {updates.length === 0 && (
        <p className="text-sm text-slate-600">Aucun message. Un brouillon est préparé après chaque action (statut, intervention, note).</p>
      )}
      <div className="space-y-4">
        {drafts.map((u) => (
          <Draft key={u.id} ticketId={ticketId} update={u} onDone={onDone} />
        ))}
        {published.map((u) => (
          <article key={u.id} className="rounded-lg border border-slate-200 px-4 py-3">
            <h3 className="font-medium text-slate-900">{u.title}</h3>
            <p className="mt-1 whitespace-pre-line text-sm text-slate-700">{u.body}</p>
            {u.published_at && <p className="mt-2 text-xs text-slate-500">Publié {formatOn(u.published_at)}</p>}
          </article>
        ))}
      </div>
    </Section>
  );
}

function Draft({ ticketId, update, onDone }: { ticketId: string; update: StatusUpdate; onDone: () => void }) {
  const toast = useToast();
  const { busy, error, run } = useAction();
  const [title, setTitle] = useState(update.title);
  const [body, setBody] = useState(update.body);
  const changed = title !== update.title || body !== update.body;
  const path = `/api/tickets/${ticketId}/updates/${update.id}`;

  const save = () => apiFetch(path, { method: "PATCH", body: { title: title.trim(), body: body.trim() } });
  function done(message: string) {
    toast(message);
    onDone();
  }

  // Publier : si le texte a été corrigé, il est d'abord enregistré (source STAFF), puis publié.
  const publish = () =>
    run(
      async () => {
        if (changed) await save();
        await apiFetch(`${path}/publish`, { method: "POST" });
      },
      () => done("Message publié. Le locataire est prévenu."),
    );

  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm">
        <p className="font-semibold text-amber-900">Brouillon à relire</p>
        <p className="text-slate-700">
          Écrit par : <SourceLabel source={update.source} />
        </p>
      </div>
      <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={60} className={`${inputClass} font-medium`} aria-label="Titre du message" />
      <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={500} rows={4} className={`${inputClass} mt-2`} aria-label="Message" />
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" disabled={busy || !title.trim() || !body.trim()} className={buttonClass} onClick={() => void publish()}>
          Publier pour le locataire
        </button>
        {changed && (
          <button type="button" disabled={busy} className={smallButtonClass} onClick={() => void run(save, () => done("Brouillon enregistré."))}>
            Enregistrer sans publier
          </button>
        )}
      </div>
      <ErrorText message={error} />
    </div>
  );
}

// --- Checklist remplie par le locataire --------------------------------------------------------

function ChecklistResult({ checklist, needsVisit }: { checklist: TicketChecklist; needsVisit: boolean | null }) {
  const completed = checklist.completed_at;
  return (
    <Section title="Vérifications du locataire">
      <p className="text-sm text-slate-600">
        {completed
          ? `Rendues ${formatOn(completed)} : ${needsVisit ? "le locataire demande une visite." : "pas de visite demandée."}`
          : "Pas encore remplies par le locataire."}
      </p>
      <ol className="mt-4 space-y-2.5 text-sm">
        {checklist.steps.map((s) => (
          <li key={s.order} className="flex gap-3">
            <span
              className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-xs font-medium ${
                completed && s.done ? "bg-green-100 text-green-800" : "bg-slate-100 text-slate-600"
              }`}
            >
              {completed && s.done ? <Icon name="check" className="h-3.5 w-3.5" /> : s.order}
            </span>
            <span className="text-slate-800">
              {s.text}
              {completed && !s.done && <span className="text-slate-500"> (non fait)</span>}
            </span>
          </li>
        ))}
      </ol>
      <div className="mt-4">
        <Notice tone="warning" icon="alert">
          {checklist.safety_warning}
        </Notice>
      </div>
      <p className="mt-3 text-xs text-slate-500">
        Étapes proposées par : <SourceLabel source={checklist.source} />
      </p>
    </Section>
  );
}

// --- Intervention ----------------------------------------------------------------------------

interface InterventionValues {
  technician_name: string | null;
  technician_phone: string | null;
  scheduled_for: string | null;
}

function Intervention({ ticket, editable, onDone }: { ticket: Ticket; editable: boolean; onDone: () => void }) {
  const toast = useToast();
  const { busy, error, run } = useAction();
  const [editing, setEditing] = useState(false);
  const planned = ticket.technician_name !== null || ticket.scheduled_for !== null;

  const save = (values: InterventionValues) =>
    run(
      () => apiFetch(`/api/tickets/${ticket.id}/assignment`, { method: "PATCH", body: values }),
      () => {
        toast("Intervention mise à jour.");
        setEditing(false);
        onDone();
      },
    );

  return (
    <Section
      title="Intervention"
      action={
        editable && (
          <button type="button" className={smallButtonClass} aria-label="Modifier l'intervention" onClick={() => setEditing(true)}>
            {planned ? "Modifier" : "Renseigner"}
          </button>
        )
      }
    >
      {planned ? (
        <ul className="space-y-3 text-sm">
          {ticket.scheduled_for && (
            <li className="flex gap-3">
              <Icon name="calendar" className="h-5 w-5 text-slate-500" />
              <span className="first-letter:uppercase">{formatSlot(ticket.scheduled_for)}</span>
            </li>
          )}
          {ticket.technician_name && (
            <li className="flex gap-3">
              <Icon name="user" className="h-5 w-5 text-slate-500" />
              {ticket.technician_name}
            </li>
          )}
          {ticket.technician_phone && (
            <li className="flex gap-3">
              <Icon name="phone" className="h-5 w-5 text-slate-500" />
              <a href={`tel:${ticket.technician_phone.replace(/\s/g, "")}`} className="font-medium">
                {ticket.technician_phone}
              </a>
            </li>
          )}
        </ul>
      ) : (
        <p className="text-sm text-slate-600">Ni technicien ni créneau pour l&apos;instant.</p>
      )}
      {editing && (
        <InterventionDialog
          ticket={ticket}
          title="Modifier l'intervention"
          label="Enregistrer"
          busy={busy}
          error={error}
          onSubmit={(values) => void save(values)}
          onClose={() => setEditing(false)}
        />
      )}
    </Section>
  );
}

// Technicien, téléphone, créneau : pour planifier (obligatoire) ou pour corriger l'intervention.
function InterventionDialog({
  ticket,
  title,
  label,
  required = false,
  busy,
  error,
  onSubmit,
  onClose,
}: {
  ticket: Ticket;
  title: string;
  label: string;
  required?: boolean;
  busy: boolean;
  error: string | null;
  onSubmit: (values: InterventionValues) => void;
  onClose: () => void;
}) {
  const [technician, setTechnician] = useState(ticket.technician_name ?? "");
  const [phone, setPhone] = useState(ticket.technician_phone ?? "");
  const [slot, setSlot] = useState(slotToInput(ticket.scheduled_for));

  function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    onSubmit({ technician_name: technician.trim() || null, technician_phone: phone.trim() || null, scheduled_for: inputToSlot(slot) });
  }

  return (
    <Dialog title={title} description="Un brouillon de message est préparé pour le locataire." onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Technicien">
          <input required={required} value={technician} onChange={(e) => setTechnician(e.target.value)} maxLength={100} className={inputClass} />
        </Field>
        <Field label="Téléphone (facultatif)">
          <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={30} className={inputClass} />
        </Field>
        <Field label="Date et heure" hint="Heure du Maroc.">
          <input required={required} type="datetime-local" value={slot} onChange={(e) => setSlot(e.target.value)} className={inputClass} />
        </Field>
        <DialogActions label={label} busy={busy} error={error} onCancel={onClose} />
      </form>
    </Dialog>
  );
}

// --- Gravité ---------------------------------------------------------------------------------

function SeverityCard({ ticket, editable, onDone }: { ticket: Ticket; editable: boolean; onDone: () => void }) {
  const toast = useToast();
  const { busy, error, run } = useAction();
  const [editing, setEditing] = useState(false);
  const [severity, setSeverity] = useState<Severity>(ticket.severity);
  const [reason, setReason] = useState("");

  function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    void run(
      () => apiFetch(`/api/tickets/${ticket.id}/severity`, { method: "PATCH", body: { severity, reason: reason.trim() } }),
      () => {
        toast(`Gravité corrigée : ${SEVERITY_LABELS[severity].toLowerCase()}.`);
        setEditing(false);
        onDone();
      },
    );
  }

  return (
    <Section
      title="Gravité"
      action={
        editable && (
          <button
            type="button"
            className={smallButtonClass}
            aria-label="Corriger la gravité"
            onClick={() => {
              setSeverity(ticket.severity);
              setReason("");
              setEditing(true);
            }}
          >
            Corriger
          </button>
        )
      }
    >
      <SeverityBadge severity={ticket.severity} />
      <p className="mt-2 text-sm text-slate-700">{severityReason(ticket.severity_rationale)}</p>
      <p className="mt-2 text-xs text-slate-500">
        Évaluée par : <SourceLabel source={ticket.severity_source} />
      </p>

      {editing && (
        <Dialog title="Corriger la gravité" description="Le changement et sa raison restent dans l'historique." onClose={() => setEditing(false)}>
          <form onSubmit={submit} className="space-y-4">
            <Field label="Gravité">
              <select value={severity} onChange={(e) => setSeverity(e.target.value as Severity)} className={inputClass}>
                {SEVERITIES.map((s) => (
                  <option key={s} value={s}>
                    {SEVERITY_LABELS[s]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Raison">
              <input required value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} className={inputClass} />
            </Field>
            <DialogActions label="Enregistrer" busy={busy} disabled={severity === ticket.severity} error={error} onCancel={() => setEditing(false)} />
          </form>
        </Dialog>
      )}
    </Section>
  );
}

// --- Historique et notes ------------------------------------------------------------------------

function History({ ticketId, events, editable, onDone }: { ticketId: string; events: TicketEvent[]; editable: boolean; onDone: () => void }) {
  const toast = useToast();
  const { busy, error, run } = useAction();
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState("");

  function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    void run(
      () => apiFetch(`/api/tickets/${ticketId}/notes`, { method: "POST", body: { note: note.trim() } }),
      () => {
        toast("Note ajoutée.");
        setNote("");
        setAdding(false);
        onDone();
      },
    );
  }

  return (
    <Section
      title="Historique"
      action={
        editable && (
          <button type="button" className={smallButtonClass} onClick={() => setAdding(true)}>
            Ajouter une note
          </button>
        )
      }
    >
      <Timeline events={events} />
      {adding && (
        <Dialog title="Ajouter une note" description="Elle reste dans l'historique, et un brouillon de message est préparé pour le locataire." onClose={() => setAdding(false)}>
          <form onSubmit={submit}>
            <Field label="Note">
              <textarea
                required
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={1000}
                rows={4}
                placeholder="Ex. Pièce commandée, arrivée prévue jeudi."
                className={inputClass}
              />
            </Field>
            <DialogActions label="Ajouter la note" busy={busy} error={error} onCancel={() => setAdding(false)} />
          </form>
        </Dialog>
      )}
    </Section>
  );
}
