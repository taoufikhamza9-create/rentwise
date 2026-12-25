"use client";

// /portal/tickets/[id] : une demande du locataire.
// Parcours : gravité et consigne de sécurité → « Commencer les vérifications » (OPEN → TROUBLESHOOTING)
// → cocher les étapes → « C'est réglé » (résultat sans visite, puis RESOLVED) ou « J'ai besoin d'une visite »
// (le personnel est prévenu et planifie). Ensuite : visite prévue, messages publiés par le personnel, historique.
// Les boutons de statut viennent de allowed_transitions (calculé par l'API) : jamais de bouton refusé ensuite.

import { useState } from "react";
import { useParams } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { CATEGORY_LABELS, formatOn, formatSlot, severityReason } from "@/lib/format";
import { useAction } from "@/lib/useAction";
import { useApi } from "@/lib/useApi";
import type { StatusUpdate, Ticket, TicketChecklist, TicketDetail, TicketStatus } from "@/lib/types";
import { ConfirmDialog } from "@/components/Dialog";
import { useToast } from "@/components/Toast";
import { Icon } from "@/components/icons";
import { TicketProgress, Timeline } from "@/components/tickets";
import {
  BackLink,
  ErrorText,
  LoadError,
  Loading,
  Notice,
  Page,
  PageHeader,
  Section,
  SeverityBadge,
  SourceLabel,
  TicketStatusBadge,
  buttonClass,
  cardClass,
  smallButtonClass,
} from "@/components/ui";

const BACK = { href: "/portal/tickets", label: "Mes demandes" };

export default function TenantTicketPage() {
  const { id } = useParams<{ id: string }>();
  const toast = useToast();
  const { data, error, reload } = useApi<TicketDetail>(`/api/tickets/${id}`);
  const { busy, error: actionError, run } = useAction();
  const [cancelling, setCancelling] = useState(false);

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
  const canCancel = allowed.includes("CANCELLED");
  // « Résolu » passe par la checklist ; le bouton seul ne sert que si la checklist est déjà remplie sans visite.
  const canResolveAlone = allowed.includes("RESOLVED") && checklist?.completed_at && ticket.needs_visit === false;

  const transition = (to: TicketStatus) => apiFetch(`/api/tickets/${id}/transition`, { method: "POST", body: { to } });

  // La page est relue même après une erreur : une partie de l'action a pu réussir (checklist rendue, statut refusé).
  function act(action: () => Promise<unknown>, message?: string) {
    void run(action, () => {
      setCancelling(false);
      if (message) toast(message);
    }).then(reload);
  }

  function submitChecklist(doneSteps: number[], needsVisit: boolean) {
    act(
      async () => {
        await apiFetch(`/api/tickets/${id}/checklist`, { method: "POST", body: { done_steps: doneSteps, needs_visit: needsVisit } });
        // « C'est réglé » : le résultat est enregistré, puis la demande passe en RESOLVED.
        if (!needsVisit && allowed.includes("RESOLVED")) await transition("RESOLVED");
      },
      needsVisit ? "Visite demandée. Le gestionnaire va la planifier." : "Merci, la demande est marquée comme résolue.",
    );
  }

  return (
    <Page>
      <PageHeader
        back={BACK}
        title={ticket.title}
        subtitle={
          <div className="mt-2 flex flex-wrap gap-2">
            <SeverityBadge severity={ticket.severity} />
            <TicketStatusBadge status={ticket.status} />
          </div>
        }
        action={
          canCancel && (
            <button type="button" disabled={busy} className={`${smallButtonClass} h-10`} onClick={() => setCancelling(true)}>
              Annuler la demande
            </button>
          )
        }
      />
      <LoadError message={error} onRetry={reload} />

      <div className="space-y-6">
        {ticket.severity === "URGENT" && !["RESOLVED", "CLOSED", "CANCELLED"].includes(ticket.status) && (
          <div role="alert">
            <Notice tone="danger" icon="alert">
              <p className="font-semibold">Danger possible : mettez-vous d&apos;abord en sécurité.</p>
              <p className="mt-0.5">En cas de danger immédiat, appelez les secours (15 ou 112). Le gestionnaire a été prévenu en priorité.</p>
            </Notice>
          </div>
        )}

        <div className={`${cardClass} p-5`}>
          <TicketProgress status={ticket.status} events={events} />
        </div>

        <div className="grid items-start gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            <Visit ticket={ticket} />
            {!cancelling && <ErrorText message={actionError} />}
            {checklist && (
              <Checklist
                checklist={checklist}
                status={ticket.status}
                needsVisit={ticket.needs_visit}
                canStart={allowed.includes("TROUBLESHOOTING")}
                busy={busy}
                onStart={() => act(() => transition("TROUBLESHOOTING"))}
                onSubmit={submitChecklist}
              />
            )}
            {canResolveAlone && (
              <button
                type="button"
                disabled={busy}
                className={`${buttonClass} h-10`}
                onClick={() => act(() => transition("RESOLVED"), "Merci, la demande est marquée comme résolue.")}
              >
                Marquer comme réglé
              </button>
            )}
            <Messages updates={updates} />
          </div>

          <div className="space-y-6">
            <Section title="Votre demande">
              <p className="whitespace-pre-line text-sm text-slate-800">{ticket.description}</p>
              <p className="mt-3 text-xs text-slate-500">
                {ticket.reference}, {CATEGORY_LABELS[ticket.category].toLowerCase()}
                {ticket.location && `, ${ticket.location}`}, envoyée {formatOn(ticket.created_at)}
              </p>
              <h3 className="mt-5 text-sm font-semibold text-slate-900">Pourquoi cette gravité ?</h3>
              <p className="mt-1 text-sm text-slate-700">{severityReason(ticket.severity_rationale)}</p>
              <p className="mt-2 text-xs text-slate-500">
                Évaluée par : <SourceLabel source={ticket.severity_source} />
              </p>
            </Section>
            <Section title="Historique">
              <Timeline events={events} />
            </Section>
          </div>
        </div>
      </div>

      {cancelling && (
        <ConfirmDialog
          title="Annuler cette demande ?"
          label="Annuler la demande"
          busy={busy}
          error={actionError}
          onConfirm={() => act(() => transition("CANCELLED"), "Demande annulée.")}
          onClose={() => setCancelling(false)}
        >
          Personne n&apos;interviendra pour ce problème. Si besoin, vous pourrez le signaler de nouveau.
        </ConfirmDialog>
      )}
    </Page>
  );
}

// Intervention prévue : affichée seulement quand le personnel l'a renseignée (rien n'est inventé).
function Visit({ ticket }: { ticket: Ticket }) {
  const { technician_name: technician, technician_phone: phone, scheduled_for: slot, status } = ticket;
  if ((!technician && !slot) || status === "CANCELLED") return null;
  const over = status === "RESOLVED" || status === "CLOSED";
  return (
    <Notice tone="info" icon="calendar">
      <p className="font-semibold">{over ? "Intervention" : "Intervention prévue"}</p>
      {slot && <p className="text-base first-letter:uppercase">{formatSlot(slot)}</p>}
      {technician && (
        <p>
          Technicien : {technician}
          {phone && (
            <>
              {", "}
              <a href={`tel:${phone.replace(/\s/g, "")}`} className="font-medium underline">
                {phone}
              </a>
            </>
          )}
        </p>
      )}
    </Notice>
  );
}

function Messages({ updates }: { updates: StatusUpdate[] }) {
  return (
    <Section title="Messages du gestionnaire">
      {updates.length === 0 ? (
        <p className="text-sm text-slate-600">Aucun message pour l&apos;instant. Vous serez prévenu ici dès qu&apos;il y a du nouveau.</p>
      ) : (
        <ul className="space-y-5">
          {updates.map((u) => (
            <li key={u.id} className="flex gap-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-slate-100 text-slate-600">
                <Icon name="message" className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="font-medium text-slate-900">{u.title}</p>
                <p className="mt-0.5 whitespace-pre-line text-sm text-slate-700">{u.body}</p>
                {u.published_at && <p className="mt-1 text-xs text-slate-500">Reçu {formatOn(u.published_at)}</p>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Section>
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
  const completed = checklist.completed_at;
  const editable = status === "TROUBLESHOOTING" && !completed;
  const toggle = (order: number) => setDone((current) => (current.includes(order) ? current.filter((n) => n !== order) : [...current, order]));

  return (
    <Section title="Premières vérifications">
      <Notice tone="warning" icon="alert">
        <span className="font-semibold">Votre sécurité d&apos;abord. </span>
        {checklist.safety_warning}
      </Notice>

      <ol className="mt-4 space-y-2">
        {checklist.steps.map((step) =>
          editable ? (
            <li key={step.order}>
              <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 px-4 py-3 hover:border-slate-300 has-checked:border-primary-200 has-checked:bg-primary-50">
                <input
                  type="checkbox"
                  className="mt-0.5 h-5 w-5 shrink-0"
                  checked={done.includes(step.order)}
                  onChange={() => toggle(step.order)}
                />
                {step.text}
              </label>
            </li>
          ) : (
            <li key={step.order} className="flex items-start gap-3 py-1.5">
              <span
                className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-semibold ${
                  completed && step.done ? "bg-green-100 text-green-800" : "bg-slate-100 text-slate-600"
                }`}
              >
                {completed && step.done ? <Icon name="check" className="h-4 w-4" /> : step.order}
              </span>
              <span>
                {step.text}
                {completed && !step.done && <span className="text-slate-500"> (non fait)</span>}
              </span>
            </li>
          ),
        )}
      </ol>
      <p className="mt-3 text-xs text-slate-500">
        {checklist.source === "AI" ? (
          <>
            Étapes proposées par : <SourceLabel source="AI" />
          </>
        ) : (
          "Étapes standard pour ce type de problème."
        )}
      </p>

      {status === "OPEN" && canStart && (
        <button type="button" disabled={busy} className={`${buttonClass} mt-4 h-11 w-full sm:w-auto`} onClick={onStart}>
          Commencer les vérifications
        </button>
      )}

      {editable && (
        <div className="mt-5 border-t border-slate-100 pt-4">
          <p className="font-medium text-slate-900">Le problème est-il réglé ?</p>
          <p className="mt-0.5 text-sm text-slate-600">Cochez ce que vous avez fait, puis répondez.</p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <button type="button" disabled={busy} className={`${buttonClass} h-11`} onClick={() => onSubmit(done, false)}>
              Oui, c&apos;est réglé
            </button>
            <button type="button" disabled={busy} className={`${smallButtonClass} h-11 px-4`} onClick={() => onSubmit(done, true)}>
              Non, j&apos;ai besoin d&apos;une visite
            </button>
          </div>
        </div>
      )}

      {completed && (
        <p className="mt-4 border-t border-slate-100 pt-4 text-sm text-slate-700">
          Vérifications rendues {formatOn(completed)}.{" "}
          {!needsVisit
            ? "Vous n'avez pas demandé de visite."
            : status === "TROUBLESHOOTING"
              ? "Visite demandée : le gestionnaire va la planifier."
              : "Vous avez demandé une visite."}
        </p>
      )}
    </Section>
  );
}
