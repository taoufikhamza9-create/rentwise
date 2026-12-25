"use client";

// /manage/rents : les loyers des biens visibles (filtrés par l'API : bailleur propriétaire ou gestionnaire affecté).
// - Le statut vient de l'API (calculé par la vue SQL) ; la page filtre et cherche dans la liste déjà chargée.
// - Saisir un paiement reçu (POST /api/rent-periods/:id/payments) : ADMIN et MANAGER.
// - Créer le loyer d'un mois (POST /api/leases/:id/rent-periods) : un mois à la fois, jamais à l'avance
//   (choix de Rachiid, 6 décembre 2026). Les refus (mois futur, déjà créé, hors du bail) viennent de l'API.

import { useState, type SubmitEvent } from "react";
import { apiFetch } from "@/lib/api";
import { daysFromToday, formatDate, formatMoney, matches, place } from "@/lib/format";
import { RENT_STATUSES, RENT_STATUS_LABELS, currentMonth, formatMonth, remaining, today, type RentPeriod, type RentStatus } from "@/lib/rents";
import type { Lease } from "@/lib/types";
import { useAction } from "@/lib/useAction";
import { useApi } from "@/lib/useApi";
import { useQueryParam } from "@/lib/useQueryParam";
import { Dialog, DialogActions } from "@/components/Dialog";
import { useToast } from "@/components/Toast";
import { Icon } from "@/components/icons";
import { PaidBar, RentStatusBadge, RentSummary } from "@/components/rents";
import {
  Empty,
  ErrorText,
  Field,
  FilterTabs,
  LoadError,
  Loading,
  Page,
  PageHeader,
  SearchInput,
  buttonClass,
  cardClass,
  inputClass,
  smallButtonClass,
} from "@/components/ui";

const VIEWS: (RentStatus | "ALL")[] = ["ALL", ...RENT_STATUSES];

export default function RentsPage() {
  const { data, error, reload } = useApi<{ rent_periods: RentPeriod[] }>("/api/rent-periods");
  const [view, setView] = useQueryParam<RentStatus | "ALL">("status", VIEWS, "ALL");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<RentPeriod | null>(null);
  const [creating, setCreating] = useState(false);

  const found = (data?.rent_periods ?? []).filter((r) => matches(search, r.tenant_name, r.property_name, r.unit_label, formatMonth(r.period_month)));
  const inView = (v: RentStatus | "ALL") => found.filter((r) => v === "ALL" || r.status === v);
  const rents = inView(view);

  return (
    <Page>
      <PageHeader
        title="Loyers"
        subtitle="Suivez les retards et enregistrez les paiements reçus."
        action={
          <button type="button" onClick={() => setCreating(true)} className={`${buttonClass} h-10 gap-2`}>
            <Icon name="plus" className="h-4 w-4" />
            Créer un loyer
          </button>
        }
      />
      <LoadError message={error} onRetry={reload} />
      {!data && !error && <Loading rows={6} />}

      {data && (
        <>
          <div className="mb-4 space-y-3">
            <FilterTabs
              label="Filtrer les loyers"
              value={view}
              onChange={setView}
              options={VIEWS.map((v) => ({ value: v, label: v === "ALL" ? "Tous" : RENT_STATUS_LABELS[v], count: inView(v).length }))}
            />
            <SearchInput value={search} onChange={setSearch} placeholder="Locataire, bien, mois…" />
          </div>
          <div className={`${cardClass} overflow-hidden`}>
            {rents.length === 0 ? (
              <Empty icon="rent">{found.length === 0 && !search ? "Aucun loyer pour l'instant. Créez le loyer du mois pour commencer." : "Aucun loyer dans cette liste."}</Empty>
            ) : (
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Locataire</th>
                    <th>Mois</th>
                    <th>Échéance</th>
                    <th>Payé</th>
                    <th>Statut</th>
                    <th>
                      <span className="sr-only">Action</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rents.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <span className="block font-medium text-slate-900">{r.tenant_name}</span>
                        <span className="text-slate-500">
                          {place(r)}
                        </span>
                      </td>
                      <td data-label="Mois">
                        <span className="inline-block first-letter:uppercase">{formatMonth(r.period_month)}</span>
                      </td>
                      <td data-label="Échéance">
                        <DueDate rent={r} />
                      </td>
                      <td data-label="Payé">
                        <div className="w-40 tabular-nums">
                          <p className="mb-1.5">
                            <span className="font-medium text-slate-900">{formatMoney(r.amount_paid)}</span>
                            <span className="block text-xs text-slate-500">sur {formatMoney(r.amount_due)}</span>
                          </p>
                          <PaidBar paid={r.amount_paid} due={r.amount_due} />
                        </div>
                      </td>
                      <td data-label="Statut">
                        <RentStatusBadge status={r.status} />
                      </td>
                      <td className="md:text-right">
                        <button type="button" className={`${smallButtonClass} max-md:mt-2 max-md:h-10 max-md:w-full`} onClick={() => setOpen(r)}>
                          {remaining(r) > 0 ? "Enregistrer un paiement" : "Voir le détail"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}

      {open && <RentDialog rent={open} onPaid={reload} onClose={() => setOpen(null)} />}
      {creating && <CreateRentDialog onCreated={reload} onClose={() => setCreating(false)} />}
    </Page>
  );
}

function DueDate({ rent }: { rent: RentPeriod }) {
  const late = -daysFromToday(rent.due_date);
  return (
    <div>
      {formatDate(rent.due_date)}
      {rent.status === "OVERDUE" && (
        <span className="block text-xs font-medium text-red-700">
          il y a {late} jour{late > 1 ? "s" : ""}
        </span>
      )}
    </div>
  );
}

// Détail d'un loyer et saisie d'un paiement reçu. Montant proposé = reste à payer ; date proposée = aujourd'hui.
// L'API refuse un paiement qui dépasse le reste (409) ou daté dans le futur (400).
function RentDialog({ rent, onPaid, onClose }: { rent: RentPeriod; onPaid: () => void; onClose: () => void }) {
  const toast = useToast();
  const { busy, error, run } = useAction();
  const left = remaining(rent);
  const [amount, setAmount] = useState(String(left));
  const [paidOn, setPaidOn] = useState(today());
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");

  function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    void run(
      () =>
        apiFetch(`/api/rent-periods/${rent.id}/payments`, {
          method: "POST",
          body: { amount: Number(amount), paid_on: paidOn, reference: reference.trim() || null, note: note.trim() || null },
        }),
      () => {
        toast(`Paiement de ${formatMoney(Number(amount))} enregistré pour ${rent.tenant_name}.`);
        onPaid();
        onClose();
      },
    );
  }

  return (
    <Dialog
      title={`Loyer de ${formatMonth(rent.period_month)}`}
      description={`${rent.tenant_name}, ${place(rent)}`}
      onClose={onClose}
    >
      <RentSummary rent={rent} />
      {left > 0 && (
        <form onSubmit={submit} className="mt-6 border-t border-slate-200 pt-5">
          <h3 className="mb-3 text-sm font-semibold text-slate-900">Nouveau paiement</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Montant (MAD)">
              <input
                type="number"
                required
                min="0.01"
                max={left}
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className={inputClass}
              />
            </Field>
            <Field label="Payé le">
              <input type="date" required max={today()} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} className={inputClass} />
            </Field>
            <Field label="Référence (facultatif)">
              <input value={reference} maxLength={100} onChange={(e) => setReference(e.target.value)} className={inputClass} />
            </Field>
            <Field label="Note (facultatif)">
              <input value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} />
            </Field>
          </div>
          <DialogActions label="Enregistrer le paiement" busy={busy} error={error} onCancel={onClose} />
        </form>
      )}
    </Dialog>
  );
}

// Création du loyer d'un mois pour un bail. Seuls les baux activés sont proposés (ACTIVE, ou EXPIRED pour
// rattraper un ancien mois) ; l'API vérifie de nouveau tout (statut, dates du bail, mois futur, doublon).
function CreateRentDialog({ onCreated, onClose }: { onCreated: () => void; onClose: () => void }) {
  const toast = useToast();
  const { busy, error, run } = useAction();
  const leases = useApi<{ leases: Lease[] }>("/api/leases");
  const choices = (leases.data?.leases ?? []).filter((l) => l.status === "ACTIVE" || l.status === "EXPIRED");

  const [leaseId, setLeaseId] = useState("");
  const [month, setMonth] = useState(currentMonth());
  const [amountDue, setAmountDue] = useState("");
  const [note, setNote] = useState("");
  const lease = choices.find((l) => l.id === leaseId);

  function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    void run(
      () =>
        apiFetch<{ rent_period: RentPeriod }>(`/api/leases/${leaseId}/rent-periods`, {
          method: "POST",
          // Montant vide : l'API prend le loyer mensuel du bail.
          body: { period_month: month, ...(amountDue ? { amount_due: Number(amountDue) } : {}), note: note.trim() || null },
        }),
      ({ rent_period }) => {
        toast(`Loyer de ${formatMonth(rent_period.period_month)} créé pour ${rent_period.tenant_name}, qui a reçu une notification.`);
        onCreated();
        onClose();
      },
    );
  }

  return (
    <Dialog title="Créer un loyer" description="Un mois à la fois, au plus le mois en cours. Le locataire est prévenu." onClose={onClose}>
      <ErrorText message={leases.error} />
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field label="Bail">
            <select required value={leaseId} onChange={(e) => setLeaseId(e.target.value)} className={inputClass}>
              <option value="">{leases.data && choices.length === 0 ? "Aucun bail activé" : "Choisir…"}</option>
              {choices.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.tenant_name}, {place(l)}
                  {l.status === "EXPIRED" ? " (expiré)" : ""}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Mois">
          <input type="month" required max={currentMonth()} value={month} onChange={(e) => setMonth(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Montant (MAD)" hint={lease ? "Vide : le loyer du bail." : undefined}>
          <input
            type="number"
            min="0.01"
            step="0.01"
            placeholder={lease ? String(lease.monthly_rent) : "loyer du bail"}
            value={amountDue}
            onChange={(e) => setAmountDue(e.target.value)}
            className={inputClass}
          />
        </Field>
        <div className="sm:col-span-2">
          <Field label="Note (facultatif)">
            <input value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} />
          </Field>
          <DialogActions label="Créer le loyer" busyLabel="Création…" busy={busy} error={error} onCancel={onClose} />
        </div>
      </form>
    </Dialog>
  );
}
