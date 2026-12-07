"use client";

// /portal/tickets/[id] : une demande du locataire.
// Parcours : gravité et consigne de sécurité → « Commencer les vérifications » (OPEN → TROUBLESHOOTING)
// → cocher les étapes → « C'est réglé » (résultat sans visite, puis RESOLVED) ou « J'ai besoin d'une visite »
// (le personnel est prévenu et planifie). Ensuite : visite prévue, messages publiés par le personnel, historique.
// Les boutons de statut viennent de allowed_transitions (calculé par l'API) : jamais de bouton refusé ensuite.

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { CATEGORY_LABELS, SEVERITY_LABELS, TICKET_STATUS_LABELS, formatDateTime } from "@/lib/format";
import { errorMessage, useApi } from "@/lib/useApi";
import type { TicketChecklist, TicketDetail, TicketEvent, TicketStatus } from "@/lib/types";
import {
  Empty,
  ErrorText,
  Loading,
  PageTitle,
  Section,
  SeverityBadge,
  TicketStatusBadge,
  buttonClass,
  smallButtonClass,
} from "@/components/ui";

export default function TenantTicketPage() {
  const { id } = useParams<{ id: string }>();
  const { data, error, reload } = useApi<TicketDetail>(`/api/tickets/${id}`);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Une action (passage de statut, checklist) : bouton bloqué pendant l'appel, puis la page est rechargée.
  async function run(action: () => Promise<unknown>) {
    setActionError(null);
    setBusy(true);
    try {
      await action();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusy(false);
      reload();
    }
  }

  const transition = (to: TicketStatus) =>
    apiFetch(`/api/tickets/${id}/transition`, { method: "POST", body: { to } });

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
  const canCancel = allowed.includes("CANCELLED");
  // « Résolu » passe par la checklist ; le bouton seul ne sert que si la checklist est déjà remplie sans visite.
  const canResolveAlone = allowed.includes("RESOLVED") && checklist?.completed_at && ticket.needs_visit === false;

  return (
    <main className="max-w-3xl p-8">
      <BackLink />
      <p className="mt-4 text-sm text-gray-500">
        {ticket.reference} · {CATEGORY_LABELS[ticket.category]}
        {ticket.location && ` · ${ticket.location}`} · créée le {formatDateTime(ticket.created_at)}
      </p>
      <PageTitle>{ticket.title}</PageTitle>
      <div className="mt-2 flex flex-wrap gap-2">
        <TicketStatusBadge status={ticket.status} />
        <SeverityBadge severity={ticket.severity} />
      </div>
      <p className="mt-3 whitespace-pre-line text-gray-700">{ticket.description}</p>

      {ticket.severity === "URGENT" && (
        <div role="alert" className="mt-4 rounded border border-red-300 bg-red-50 p-3 text-red-900">
          <p className="font-semibold">Danger possible : mettez-vous d&apos;abord en sécurité.</p>
          <p className="text-sm">
            En cas de danger immédiat, appelez les secours (15 ou 112, voir le bandeau en haut). Le gestionnaire a été
            prévenu en priorité.
          </p>
        </div>
      )}

      <p className="mt-4 text-sm text-gray-600">
        <span className="font-medium">Gravité {SEVERITY_LABELS[ticket.severity].toLowerCase()}</span> :{" "}
        {ticket.severity_rationale}
      </p>

      <Visit technician={ticket.technician_name} phone={ticket.technician_phone} scheduledFor={ticket.scheduled_for} />

      <ErrorText message={actionError} />

      {checklist && (
        <Checklist
          checklist={checklist}
          status={ticket.status}
          needsVisit={ticket.needs_visit}
          canStart={allowed.includes("TROUBLESHOOTING")}
          busy={busy}
          onStart={() => run(() => transition("TROUBLESHOOTING"))}
          onSubmit={(doneSteps, needsVisit) =>
            run(async () => {
              await apiFetch(`/api/tickets/${id}/checklist`, {
                method: "POST",
                body: { done_steps: doneSteps, needs_visit: needsVisit },
              });
              // « C'est réglé » : le résultat est enregistré, puis la demande passe en RESOLVED.
              if (!needsVisit && allowed.includes("RESOLVED")) await transition("RESOLVED");
            })
          }
        />
      )}

      {(canCancel || canResolveAlone) && (
        <div className="mt-6 flex gap-2">
          {canResolveAlone && (
            <button type="button" disabled={busy} className={smallButtonClass} onClick={() => run(() => transition("RESOLVED"))}>
              Marquer comme réglé
            </button>
          )}
          {canCancel && (
            <button
              type="button"
              disabled={busy}
              className={smallButtonClass}
              onClick={() => {
                if (window.confirm("Annuler cette demande ?")) void run(() => transition("CANCELLED"));
              }}
            >
              Annuler la demande
            </button>
          )}
        </div>
      )}

      <Section title="Messages du gestionnaire">
        {updates.length === 0 ? (
          <Empty>Aucun message pour l&apos;instant.</Empty>
        ) : (
          <ul className="space-y-3">
            {updates.map((u) => (
              <li key={u.id} className="rounded border p-3">
                <p className="font-medium">{u.title}</p>
                <p className="mt-1 whitespace-pre-line text-sm text-gray-700">{u.body}</p>
                {u.published_at && <p className="mt-1 text-xs text-gray-500">{formatDateTime(u.published_at)}</p>}
              </li>
            ))}
          </ul>
        )}
      </Section>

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
    <Link href="/portal/tickets" className="text-sm underline">
      ← Mes demandes
    </Link>
  );
}

// Intervention prévue : affichée seulement quand le personnel l'a renseignée (rien n'est inventé).
function Visit({ technician, phone, scheduledFor }: { technician: string | null; phone: string | null; scheduledFor: string | null }) {
  if (!technician && !scheduledFor) return null;
  return (
    <div className="mt-4 rounded border border-purple-200 bg-purple-50 p-3 text-sm">
      <p className="font-semibold">Intervention prévue</p>
      {scheduledFor && <p>Le {formatDateTime(scheduledFor)}</p>}
      {technician && (
        <p>
          Technicien : {technician}
          {phone && (
            <>
              {" "}
              (<a href={`tel:${phone.replace(/\s/g, "")}`} className="underline">{phone}</a>)
            </>
          )}
        </p>
      )}
    </div>
  );
}

function Checklist({
  checklist,
  status,
  needsVisit,
  canStart,
  busy,
  onStart,
  onSubmit,
}: {
  checklist: TicketChecklist;
  status: TicketStatus;
  needsVisit: boolean | null;
  canStart: boolean;
  busy: boolean;
  onStart: () => void;
  onSubmit: (doneSteps: number[], needsVisit: boolean) => void;
}) {
  const [done, setDone] = useState<number[]>([]);
  const editable = status === "TROUBLESHOOTING" && !checklist.completed_at;
  const toggle = (order: number) =>
    setDone((current) => (current.includes(order) ? current.filter((n) => n !== order) : [...current, order]));

  return (
    <Section title="Premières vérifications">
      <div className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
        <span className="font-semibold">Sécurité : </span>
        {checklist.safety_warning}
      </div>

      <ol className="mt-3 space-y-2">
        {checklist.steps.map((step) => (
          <li key={step.order} className="flex items-start gap-2">
            {editable ? (
              <input
                type="checkbox"
                className="mt-1"
                checked={done.includes(step.order)}
                onChange={() => toggle(step.order)}
                aria-label={`Étape ${step.order} faite`}
              />
            ) : (
              <span className="w-4 text-center">{checklist.completed_at ? (step.done ? "✓" : "–") : `${step.order}.`}</span>
            )}
            <span>{step.text}</span>
          </li>
        ))}
      </ol>
      <p className="mt-2 text-xs text-gray-500">
        {checklist.source === "AI" ? "Étapes proposées par l'assistant IA." : "Étapes standard pour ce type de problème."}
      </p>

      {status === "OPEN" && canStart && (
        <button type="button" disabled={busy} className={`${buttonClass} mt-4`} onClick={onStart}>
          Commencer les vérifications
        </button>
      )}

      {editable && (
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" disabled={busy} className={buttonClass} onClick={() => onSubmit(done, false)}>
            C&apos;est réglé
          </button>
          <button type="button" disabled={busy} className={buttonClass} onClick={() => onSubmit(done, true)}>
            J&apos;ai besoin d&apos;une visite
          </button>
        </div>
      )}

      {checklist.completed_at && (
        <p className="mt-3 text-sm text-gray-700">
          Vérifications terminées le {formatDateTime(checklist.completed_at)} :{" "}
          {needsVisit ? "visite demandée, le gestionnaire va la planifier." : "pas de visite demandée."}
        </p>
      )}
    </Section>
  );
}

// Une ligne d'historique en français, à partir de l'événement de l'API.
function describeEvent(e: TicketEvent): string {
  const note = typeof e.data.note === "string" ? ` Note : ${e.data.note}` : "";
  switch (e.type) {
    case "STATUS_CHANGE":
      if (!e.from_status) return "Demande créée";
      return `${TICKET_STATUS_LABELS[e.from_status]} → ${e.to_status ? TICKET_STATUS_LABELS[e.to_status] : "?"}.${note}`;
    case "SEVERITY_CHANGE": {
      const to = e.data.to as keyof typeof SEVERITY_LABELS | undefined;
      const reason = typeof e.data.reason === "string" ? ` (${e.data.reason})` : "";
      return `Gravité modifiée : ${to ? SEVERITY_LABELS[to].toLowerCase() : "?"}${reason}`;
    }
    case "ASSIGNMENT":
      return "Intervention mise à jour (technicien ou créneau)";
    case "NOTE":
      return `Note du gestionnaire.${note}`;
    case "CHECKLIST_RESULT": {
      const doneCount = Array.isArray(e.data.done_steps) ? e.data.done_steps.length : 0;
      const total = typeof e.data.steps_total === "number" ? e.data.steps_total : "?";
      return `Vérifications : ${doneCount} sur ${total}, ${e.data.needs_visit ? "visite demandée" : "pas de visite"}`;
    }
  }
}
