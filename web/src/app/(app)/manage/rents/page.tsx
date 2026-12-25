"use client";

// /manage/rents : les loyers des biens visibles (filtrés par l'API : bailleur propriétaire ou gestionnaire affecté).
// - Filtre par statut, envoyé à l'API (GET /api/rent-periods?status=...) : statut calculé par la vue SQL.
// - Saisir un paiement reçu (POST /api/rent-periods/:id/payments) : ADMIN et MANAGER.
// - Créer le loyer d'un mois (POST /api/leases/:id/rent-periods) : un mois à la fois, jamais à l'avance
//   (choix de Rachiid, 6 décembre 2026). Les refus (mois futur, déjà créé, hors du bail) viennent de l'API.

import { Fragment, useState, type SubmitEvent } from "react";
import { apiFetch } from "@/lib/api";
import { formatDate, formatMoney } from "@/lib/format";
import {
  RENT_STATUSES,
  RENT_STATUS_LABELS,
  currentMonth,
  formatMonth,
  remaining,
  today,
  type RentPeriod,
  type RentStatus,
} from "@/lib/rents";
import type { Lease } from "@/lib/types";
import { errorMessage, useApi } from "@/lib/useApi";
import {
  Empty,
  ErrorText,
  Field,
  Loading,
  PageTitle,
  Section,
  buttonClass,
  inputClass,
  smallButtonClass,
  tableClass,
  tdClass,
  thClass,
  selectClass,
} from "@/components/ui";
import { PaymentList, RentStatusBadge } from "@/components/rents";

export default function RentsPage() {
  const [filter, setFilter] = useState<RentStatus | "">("");
  const { data, error, reload } = useApi<{ rent_periods: RentPeriod[] }>(
    filter ? `/api/rent-periods?status=${filter}` : "/api/rent-periods",
  );
  const [openId, setOpenId] = useState<string | null>(null);
  // Augmente après chaque paiement : recrée la liste des paiements ouverte (prop key).
  const [paymentsVersion, setPaymentsVersion] = useState(0);

  const rents = data?.rent_periods ?? [];

  function paid() {
    reload();
    setPaymentsVersion((v) => v + 1);
  }

  return (
    <main className="p-4 sm:p-8">
      <PageTitle>Loyers</PageTitle>
      <ErrorText message={error} />

      <div className="mt-4 flex items-center gap-2 text-sm">
        <span className="text-slate-600">Statut :</span>
        <select value={filter} onChange={(e) => setFilter(e.target.value as RentStatus | "")} className={selectClass}>
          <option value="">Tous</option>
          {RENT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {RENT_STATUS_LABELS[s]}
            </option>
          ))}
        </select>
      </div>

      {!data && !error && <Loading />}
      {data && rents.length === 0 && (
        <div className="mt-4">
          <Empty>Aucun loyer{filter ? " avec ce statut" : ""}.</Empty>
        </div>
      )}
      {rents.length > 0 && (
        <table className={`${tableClass} mt-4`}>
          <thead>
            <tr>
              <th className={thClass}>Bien · logement</th>
              <th className={thClass}>Locataire</th>
              <th className={thClass}>Mois</th>
              <th className={thClass}>Échéance</th>
              <th className={thClass}>Montant</th>
              <th className={thClass}>Payé</th>
              <th className={thClass}>Statut</th>
              <th className={thClass}>Paiements</th>
            </tr>
          </thead>
          <tbody>
            {rents.map((r) => (
              <Fragment key={r.id}>
                <tr className={r.status === "OVERDUE" ? "bg-red-50" : undefined}>
                  <td className={tdClass}>
                    {r.property_name} · {r.unit_label}
                  </td>
                  <td className={tdClass}>{r.tenant_name}</td>
                  <td className={`${tdClass} capitalize`}>{formatMonth(r.period_month)}</td>
                  <td className={tdClass}>{formatDate(r.due_date)}</td>
                  <td className={tdClass}>{formatMoney(r.amount_due)}</td>
                  <td className={tdClass}>{formatMoney(r.amount_paid)}</td>
                  <td className={tdClass}>
                    <RentStatusBadge status={r.status} />
                  </td>
                  <td className={tdClass}>
                    <button type="button" className={smallButtonClass} onClick={() => setOpenId(openId === r.id ? null : r.id)}>
                      {openId === r.id ? "Fermer" : remaining(r) > 0 ? "Voir / saisir" : "Voir"}
                    </button>
                  </td>
                </tr>
                {openId === r.id && (
                  <tr>
                    <td colSpan={8} className={`${tdClass} bg-slate-50`}>
                      <PaymentList key={paymentsVersion} rentPeriodId={r.id} />
                      {r.note && <p className="mt-2 text-sm text-slate-600">Note : {r.note}</p>}
                      {remaining(r) > 0 && <PaymentForm rent={r} onPaid={paid} />}
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      )}

      <CreateRentPeriod onCreated={reload} />
    </main>
  );
}

// Saisie d'un paiement reçu. Montant proposé = reste à payer ; date proposée = aujourd'hui.
// L'API refuse un paiement qui dépasse le reste (409) ou daté dans le futur (400).
function PaymentForm({ rent, onPaid }: { rent: RentPeriod; onPaid: () => void }) {
  const [amount, setAmount] = useState(String(remaining(rent)));
  const [paidOn, setPaidOn] = useState(today());
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await apiFetch(`/api/rent-periods/${rent.id}/payments`, {
        method: "POST",
        body: { amount: Number(amount), paid_on: paidOn, reference: reference.trim() || null, note: note.trim() || null },
      });
      onPaid();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-4 grid max-w-3xl grid-cols-1 gap-3 sm:grid-cols-4">
      <p className="text-sm font-semibold sm:col-span-4">
        Saisir un paiement (reste à payer : {formatMoney(remaining(rent))})
      </p>
      <Field label="Montant (MAD)">
        <input
          type="number"
          required
          min="0.01"
          max={remaining(rent)}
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
      <div className="sm:col-span-4">
        <button type="submit" disabled={saving} className={buttonClass}>
          {saving ? "Enregistrement…" : "Enregistrer le paiement"}
        </button>
        <ErrorText message={error} />
      </div>
    </form>
  );
}

// Création du loyer d'un mois pour un bail. Seuls les baux activés sont proposés (ACTIVE, ou EXPIRED pour
// rattraper un ancien mois) ; l'API vérifie de nouveau tout (statut, dates du bail, mois futur, doublon).
function CreateRentPeriod({ onCreated }: { onCreated: () => void }) {
  const leases = useApi<{ leases: Lease[] }>("/api/leases");
  const choices = (leases.data?.leases ?? []).filter((l) => l.status === "ACTIVE" || l.status === "EXPIRED");

  const [leaseId, setLeaseId] = useState("");
  const [month, setMonth] = useState(currentMonth());
  const [amountDue, setAmountDue] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const lease = choices.find((l) => l.id === leaseId);

  async function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setDone(null);
    setSaving(true);
    try {
      const { rent_period } = await apiFetch<{ rent_period: RentPeriod }>(`/api/leases/${leaseId}/rent-periods`, {
        method: "POST",
        // Montant vide : l'API prend le loyer mensuel du bail.
        body: { period_month: month, ...(amountDue ? { amount_due: Number(amountDue) } : {}), note: note.trim() || null },
      });
      setDone(
        `Loyer de ${formatMonth(rent_period.period_month)} créé pour ${rent_period.tenant_name} (${formatMoney(rent_period.amount_due)}). Le locataire a reçu une notification.`,
      );
      setAmountDue("");
      setNote("");
      onCreated();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Section title="Créer le loyer d'un mois">
      <p className="mb-3 text-sm text-slate-600">Un mois à la fois, au plus le mois en cours.</p>
      <ErrorText message={leases.error} />
      <form onSubmit={submit} className="grid max-w-3xl grid-cols-1 gap-3 sm:grid-cols-4">
        <div className="sm:col-span-2">
          <Field label="Bail">
            <select required value={leaseId} onChange={(e) => setLeaseId(e.target.value)} className={inputClass}>
              <option value="">{leases.data && choices.length === 0 ? "Aucun bail activé" : "Choisir…"}</option>
              {choices.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.property_name} · {l.unit_label} · {l.tenant_name}
                  {l.status === "EXPIRED" ? " (expiré)" : ""}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Mois">
          <input type="month" required max={currentMonth()} value={month} onChange={(e) => setMonth(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Montant (MAD)">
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
        <div className="sm:col-span-4">
          <Field label="Note (facultatif)">
            <input value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} />
          </Field>
        </div>
        <div className="sm:col-span-4">
          <button type="submit" disabled={saving} className={buttonClass}>
            {saving ? "Création…" : "Créer le loyer"}
          </button>
          <ErrorText message={error} />
          {done && <p className="mt-2 text-sm text-green-700">{done}</p>}
        </div>
      </form>
    </Section>
  );
}
