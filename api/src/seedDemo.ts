import type { PoolClient } from "pg";
import type { Category, Severity, TicketStatus } from "./ai/contract";
import { fallbackChecklist } from "./ai/fallback/checklist";
import { severityFromRules } from "./ai/fallback/severityRules";
import type { Role } from "./auth/jwt";
import { findTransition } from "./tickets/ticketTransitions";

// Données de démo (npm run db:seed) : biens, logements, baux, loyers, paiements et tickets.
// Tout est fictif (loi 09-08) : noms inventés, adresses inventées, téléphones 06 00 00 00 0x.
//
// Trois règles guident ce fichier :
// 1) Les dates sont calculées à partir du jour où le seed tourne (CURRENT_DATE de la base) :
//    les statuts de loyer restent variés quel que soit le jour de la démo.
// 2) Les mêmes règles que les routes : pas de mois futur, un loyer dans les dates du bail et sur un bail
//    ACTIVE, un paiement ne dépasse pas le reste dû et n'est pas daté dans le futur, chaque passage de
//    ticket est vérifié par ticketTransitions.ts. Une règle violée arrête le seed (rien n'est écrit).
// 3) Relançable : chaque élément est cherché avant d'être créé (bien par nom, bail par logement +
//    locataire, ticket par bail + titre). Ce qui existe déjà n'est pas recréé ni modifié.
//
// Ne touche pas aux messages de suivi ni aux notifications (autre tâche).

export type Accounts = Record<"admin" | "manager" | "tenant" | "sara" | "youssef" | "imane" | "mehdi", string>;

interface Clock {
  today: string; // AAAA-MM-JJ, CURRENT_DATE de la base
  now: Date; // now() de la base
}

// --- Dates (calcul en UTC, sur des chaînes AAAA-MM-JJ) ---------------------------------

const iso = (d: Date) => d.toISOString().slice(0, 10);
const parse = (day: string) => new Date(`${day}T00:00:00Z`);

// 1er jour du mois, décalé de `offset` mois par rapport au mois de `day` (0 = ce mois, -1 = le mois dernier).
function monthStart(day: string, offset: number): string {
  const d = parse(day);
  return iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offset, 1)));
}

function addDays(day: string, days: number): string {
  const d = parse(day);
  d.setUTCDate(d.getUTCDate() + days);
  return iso(d);
}

const minDay = (a: string, b: string) => (a < b ? a : b);
const hoursAgo = (clock: Clock, h: number) => new Date(clock.now.getTime() - h * 3_600_000).toISOString();

// --- Biens et logements ----------------------------------------------------------------

const PROPERTIES = [
  // Affecté au gestionnaire de démo : il ne voit que celui-ci (décision 5).
  {
    key: "orangers",
    name: "Résidence Les Orangers",
    address: "12 rue des Orangers (adresse fictive)",
    city: "Casablanca",
    managed: true,
    units: [
      { label: "Apt A1", floor: 1 },
      { label: "Apt A2", floor: 1 },
      { label: "Apt B1", floor: 2 },
    ],
  },
  // Non affecté : seul l'ADMIN le voit (le gestionnaire reçoit 404).
  {
    key: "atlas",
    name: "Immeuble Atlas",
    address: "5 avenue de l'Atlas (adresse fictive)",
    city: "Rabat",
    managed: false,
    units: [
      { label: "Apt 1", floor: 0 },
      { label: "Apt 2", floor: 3 },
    ],
  },
] as const;

type UnitKey = `${(typeof PROPERTIES)[number]["key"]}:${string}`;

async function seedProperties(client: PoolClient, accounts: Accounts): Promise<Map<UnitKey, string>> {
  const units = new Map<UnitKey, string>();
  for (const prop of PROPERTIES) {
    // Pas de contrainte UNIQUE sur le nom : on cherche d'abord (même propriétaire, même nom).
    let { rows } = await client.query(`SELECT id FROM properties WHERE owner_id = $1 AND name = $2`, [
      accounts.admin,
      prop.name,
    ]);
    if (!rows[0]) {
      ({ rows } = await client.query(
        `INSERT INTO properties (owner_id, name, address, city) VALUES ($1, $2, $3, $4) RETURNING id`,
        [accounts.admin, prop.name, prop.address, prop.city],
      ));
      await audit(client, accounts.admin, "PROPERTY", rows[0].id, "CREATE", { name: prop.name });
      console.log(`bien créé : ${prop.name}`);
    }
    const propertyId = rows[0].id as string;

    if (prop.managed) {
      const assigned = await client.query(
        `INSERT INTO property_managers (property_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [propertyId, accounts.manager],
      );
      if (assigned.rowCount === 1) {
        await audit(client, accounts.admin, "PROPERTY", propertyId, "MANAGER_ASSIGNED", { user_id: accounts.manager });
      }
    }

    for (const unit of prop.units) {
      // UNIQUE (property_id, label) : ON CONFLICT ne change rien, puis on relit l'id.
      await client.query(
        `INSERT INTO units (property_id, label, floor) VALUES ($1, $2, $3) ON CONFLICT (property_id, label) DO NOTHING`,
        [propertyId, unit.label, unit.floor],
      );
      const { rows: u } = await client.query(`SELECT id FROM units WHERE property_id = $1 AND label = $2`, [
        propertyId,
        unit.label,
      ]);
      units.set(`${prop.key}:${unit.label}`, u[0].id);
    }
  }
  return units;
}

// --- Baux, loyers et paiements ---------------------------------------------------------

// Un paiement : `afterDue` jours après l'échéance (négatif = en avance). Jamais après aujourd'hui.
interface PaymentPlan {
  amount: number;
  afterDue: number;
  reference?: string;
}
// Un mois de loyer : `month` relatif au mois en cours (0 = ce mois). Aucun mois > 0 (pas de loyer d'avance).
interface PeriodPlan {
  month: number;
  payments: PaymentPlan[];
  note?: string;
}
interface LeasePlan {
  unit: UnitKey;
  tenant: keyof Accounts;
  recordedBy: "admin" | "manager"; // qui saisit loyers et paiements (le gestionnaire seulement sur ses biens)
  startMonth: number; // début du bail, relatif au mois en cours
  monthlyRent: number;
  dueDay: number;
  graceDays: number;
  periods: PeriodPlan[];
  terminate?: boolean; // résilié APRÈS la saisie des loyers (un loyer ne se crée pas sur un bail résilié)
  notes?: string;
}

const full = (amount: number, afterDue: number, reference?: string): PaymentPlan[] => [
  { amount, afterDue, reference },
];

// Statuts attendus le 7 ou le 8 décembre 2026 (ils sont recalculés à chaque lecture par la vue).
const LEASES: LeasePlan[] = [
  // Locataire de démo : un mois en retard avec acompte, le mois en cours dû. C'est le compte montré en démo.
  {
    unit: "orangers:Apt A1",
    tenant: "tenant",
    recordedBy: "manager",
    startMonth: -6,
    monthlyRent: 4500,
    dueDay: 5,
    graceDays: 5,
    periods: [
      { month: -4, payments: full(4500, -2, "VIR-0801") }, // PAID
      { month: -3, payments: full(4500, 0, "VIR-0902") }, // PAID
      { month: -2, payments: full(4500, 8, "VIR-1003"), note: "Payé avec 8 jours de retard" }, // PAID
      { month: -1, payments: [{ amount: 2000, afterDue: 3, reference: "VIR-1104" }] }, // OVERDUE (acompte)
      { month: 0, payments: [] }, // DUE (échéance le 5, délai jusqu'au 10)
    ],
  },
  // Paiements en deux fois ; ce mois-ci un acompte dans le délai.
  {
    unit: "orangers:Apt A2",
    tenant: "sara",
    recordedBy: "manager",
    startMonth: -3,
    monthlyRent: 3800,
    dueDay: 5,
    graceDays: 5,
    periods: [
      { month: -2, payments: full(3800, 1, "VIR-1011") }, // PAID
      {
        month: -1,
        payments: [
          { amount: 1900, afterDue: 0, reference: "VIR-1112" },
          { amount: 1900, afterDue: 4, reference: "VIR-1113" },
        ],
      }, // PAID en deux fois
      { month: 0, payments: [{ amount: 1500, afterDue: -1, reference: "VIR-1214" }] }, // PARTIALLY_PAID
    ],
  },
  // Échéance le 15 : le mois dernier impayé, celui-ci à venir.
  {
    unit: "orangers:Apt B1",
    tenant: "youssef",
    recordedBy: "manager",
    startMonth: -2,
    monthlyRent: 5200,
    dueDay: 15,
    graceDays: 5,
    periods: [
      { month: -2, payments: full(5200, 0, "CHQ-2210") }, // PAID
      { month: -1, payments: [] }, // OVERDUE
      { month: 0, payments: [] }, // UPCOMING (échéance le 15)
    ],
  },
  // Bien non affecté au gestionnaire : tout payé, saisi par l'ADMIN.
  {
    unit: "atlas:Apt 1",
    tenant: "imane",
    recordedBy: "admin",
    startMonth: -10,
    monthlyRent: 6000,
    dueDay: 1,
    graceDays: 3,
    periods: [
      { month: -2, payments: full(6000, 0, "VIR-1020") },
      { month: -1, payments: full(6000, 1, "VIR-1121") },
      { month: 0, payments: full(6000, 0, "VIR-1222") },
    ], // PAID ×3
  },
  // Bail résilié : le dernier mois impayé a été saisi AVANT la résiliation, la dette reste visible.
  {
    unit: "atlas:Apt 2",
    tenant: "mehdi",
    recordedBy: "admin",
    startMonth: -9,
    monthlyRent: 5500,
    dueDay: 1,
    graceDays: 5,
    periods: [
      { month: -8, payments: full(5500, 0, "VIR-0430") },
      { month: -7, payments: full(5500, 2, "VIR-0531") },
      { month: -6, payments: full(5500, 0, "VIR-0632") },
      { month: -5, payments: [], note: "Impayé au départ du locataire" }, // OVERDUE
    ],
    terminate: true,
    notes: "Résilié à la demande du locataire (départ anticipé)",
  },
];

async function seedLeases(client: PoolClient, clock: Clock, accounts: Accounts, units: Map<UnitKey, string>) {
  const leaseIds = new Map<keyof Accounts, string>();
  for (const plan of LEASES) {
    const unitId = units.get(plan.unit)!;
    const tenantId = accounts[plan.tenant];
    const actor = accounts[plan.recordedBy];

    // Déjà créé par un seed précédent (même logement, même locataire) : on n'y touche plus.
    const existing = await client.query(`SELECT id FROM leases WHERE unit_id = $1 AND tenant_id = $2`, [
      unitId,
      tenantId,
    ]);
    if (existing.rows[0]) {
      leaseIds.set(plan.tenant, existing.rows[0].id);
      continue;
    }

    // Bail d'un an : du 1er du mois de début à la veille du même jour un an plus tard.
    const startDate = monthStart(clock.today, plan.startMonth);
    const endDate = addDays(monthStart(clock.today, plan.startMonth + 12), -1);

    // Créé PENDING puis activé, comme par les routes (deux lignes audit_logs).
    const { rows } = await client.query(
      `INSERT INTO leases (unit_id, tenant_id, start_date, end_date, monthly_rent, due_day, grace_days, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [unitId, tenantId, startDate, endDate, plan.monthlyRent, plan.dueDay, plan.graceDays, plan.notes ?? null],
    );
    const leaseId = rows[0].id as string;
    await audit(client, accounts.admin, "LEASE", leaseId, "CREATE", {
      unit_id: unitId,
      tenant_id: tenantId,
      start_date: startDate,
      end_date: endDate,
      monthly_rent: plan.monthlyRent,
    });
    // Si un autre bail est déjà ACTIVE sur ce logement, l'index one_active_lease_per_unit refuse : le seed s'arrête.
    await client.query(`UPDATE leases SET status = 'ACTIVE' WHERE id = $1`, [leaseId]);
    await audit(client, accounts.admin, "LEASE", leaseId, "ACTIVATE", { expired: [] });

    for (const period of plan.periods) {
      await addRentPeriod(client, clock, leaseId, actor, period);
    }

    if (plan.terminate) {
      await client.query(`UPDATE leases SET status = 'TERMINATED' WHERE id = $1`, [leaseId]);
      await audit(client, accounts.admin, "LEASE", leaseId, "TERMINATE", { previous_status: "ACTIVE" });
    }
    leaseIds.set(plan.tenant, leaseId);
    console.log(`bail créé : ${plan.unit} (${plan.periods.length} loyers)${plan.terminate ? ", résilié" : ""}`);
  }
  return leaseIds;
}

// Mêmes contrôles que POST /api/leases/:id/rent-periods puis POST /api/rent-periods/:id/payments.
async function addRentPeriod(client: PoolClient, clock: Clock, leaseId: string, actor: string, plan: PeriodPlan) {
  const periodMonth = monthStart(clock.today, plan.month);

  const { rows: leases } = await client.query(
    `SELECT status, $2::date < date_trunc('month', start_date)::date OR $2::date > end_date AS outside_lease,
            $2::date > date_trunc('month', CURRENT_DATE)::date AS future
       FROM leases_with_status WHERE id = $1`,
    [leaseId, periodMonth],
  );
  const lease = leases[0];
  if (lease.status !== "ACTIVE" && lease.status !== "EXPIRED") throw new Error(`Loyer ${periodMonth} : bail ${lease.status}`);
  if (lease.outside_lease) throw new Error(`Loyer ${periodMonth} : en dehors des dates du bail`);
  if (lease.future) throw new Error(`Loyer ${periodMonth} : mois futur refusé`);

  const { rows } = await client.query(
    `INSERT INTO rent_periods (lease_id, period_month, due_date, amount_due, note)
     SELECT l.id, $2::date, $2::date + (l.due_day - 1), l.monthly_rent, $3::text FROM leases l WHERE l.id = $1
     RETURNING id, due_date::text AS due_date, amount_due::float8 AS amount_due`,
    [leaseId, periodMonth, plan.note ?? null],
  );
  const period = rows[0];
  await audit(client, actor, "LEASE", leaseId, "RENT_PERIOD_CREATE", {
    rent_period_id: period.id,
    period_month: periodMonth,
    amount_due: period.amount_due,
  });

  // En centimes, comme la route : pas d'erreur d'arrondi sur les flottants.
  let remaining = Math.round(period.amount_due * 100);
  for (const payment of plan.payments) {
    const cents = Math.round(payment.amount * 100);
    if (cents <= 0 || cents > remaining) throw new Error(`Paiement ${periodMonth} : dépasse le reste à payer`);
    remaining -= cents;
    // Jamais dans le futur : si l'échéance + décalage tombe après aujourd'hui, le paiement est daté d'aujourd'hui.
    const paidOn = minDay(addDays(period.due_date, payment.afterDue), clock.today);

    const { rows: p } = await client.query(
      `INSERT INTO payments (rent_period_id, amount, paid_on, reference, recorded_by)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [period.id, payment.amount, paidOn, payment.reference ?? null, actor],
    );
    await client.query(
      `UPDATE rent_periods
          SET amount_paid = (SELECT COALESCE(SUM(amount), 0) FROM payments WHERE rent_period_id = $1)
        WHERE id = $1`,
      [period.id],
    );
    await audit(client, actor, "PAYMENT", p[0].id, "CREATE", {
      rent_period_id: period.id,
      amount: payment.amount,
      paid_on: paidOn,
    });
  }
}

// --- Tickets ---------------------------------------------------------------------------

// Une étape de l'historique : passage de statut ou changement de gravité, `at` heures avant maintenant.
type TicketStep =
  | {
      at: number;
      by: keyof Accounts;
      to: TicketStatus;
      note?: string;
      technician?: { name: string; phone: string; scheduledInHours: number }; // créneau relatif à maintenant
    }
  | { at: number; by: keyof Accounts; severity: Severity; reason: string };

interface TicketPlan {
  tenant: keyof Accounts; // le ticket est créé sur son bail ACTIVE
  createdAt: number; // heures avant maintenant
  category: Category;
  title: string;
  description: string;
  location: string;
  checklist?: { done: boolean; needsVisit: boolean }; // réponse du locataire à la checklist
  steps: TicketStep[];
}

const ROLES: Record<keyof Accounts, Role> = {
  admin: "ADMIN",
  manager: "MANAGER",
  tenant: "TENANT",
  sara: "TENANT",
  youssef: "TENANT",
  imane: "TENANT",
  mehdi: "TENANT",
};

// La gravité vient du repli par règles (source FALLBACK) : le seed n'appelle pas l'IA.
const TICKETS: TicketPlan[] = [
  // OPEN, gravité relevée par le gestionnaire (événement SEVERITY_CHANGE, source STAFF).
  {
    tenant: "tenant",
    createdAt: 3,
    category: "PLUMBING",
    title: "Fuite sous l'évier de la cuisine",
    description: "De l'eau goutte sous l'évier depuis ce matin, le fond du placard est mouillé.",
    location: "Cuisine",
    steps: [{ at: 2, by: "manager", severity: "HIGH", reason: "L'eau coule près de la prise du lave-vaisselle" }],
  },
  // URGENT : directement planifié par le personnel (OPEN → SCHEDULED), visite demain matin.
  {
    tenant: "tenant",
    createdAt: 26,
    category: "ELECTRICAL",
    title: "Prise du salon qui fait des étincelles",
    description: "La prise près de la télévision a fait des étincelles et sent le brûlé. Je n'y touche plus.",
    location: "Salon",
    steps: [
      {
        at: 25,
        by: "manager",
        to: "SCHEDULED",
        technician: { name: "Électricité Service (fictif)", phone: "06 00 00 00 01", scheduledInHours: 20 },
      },
    ],
  },
  // Chemin complet jusqu'à l'intervention : checklist faite, visite nécessaire, technicien sur place.
  {
    tenant: "sara",
    createdAt: 72,
    category: "HVAC",
    title: "Chauffage en panne dans la chambre",
    description: "Le radiateur de la chambre reste froid depuis deux jours, la chaudière affiche un voyant rouge.",
    location: "Chambre",
    checklist: { done: true, needsVisit: true },
    steps: [
      { at: 71, by: "sara", to: "TROUBLESHOOTING" },
      {
        at: 48,
        by: "manager",
        to: "SCHEDULED",
        technician: { name: "Chauffage Plus (fictif)", phone: "06 00 00 00 02", scheduledInHours: -3 },
      },
      { at: 2, by: "manager", to: "IN_PROGRESS" },
    ],
  },
  // Réglé par la checklist, puis clôturé par le gestionnaire.
  {
    tenant: "youssef",
    createdAt: 8 * 24,
    category: "APPLIANCE",
    title: "Le four ne chauffe plus",
    description: "Le four électrique ne chauffe plus du tout, les plaques de cuisson fonctionnent.",
    location: "Cuisine",
    checklist: { done: true, needsVisit: false },
    steps: [
      { at: 8 * 24 - 1, by: "youssef", to: "TROUBLESHOOTING" },
      { at: 8 * 24 - 2, by: "youssef", to: "RESOLVED", note: "Le four était débranché, rebranché." },
      { at: 7 * 24, by: "manager", to: "CLOSED" },
    ],
  },
  // Annulé par le locataire.
  {
    tenant: "tenant",
    createdAt: 5 * 24,
    category: "GENERAL",
    title: "Porte de placard décrochée",
    description: "La porte du placard de l'entrée s'est décrochée d'une charnière.",
    location: "Entrée",
    steps: [{ at: 4 * 24, by: "tenant", to: "CANCELLED", note: "Réparé moi-même, une vis était desserrée." }],
  },
  // Bien non affecté au gestionnaire : seul l'ADMIN le voit. Résolu, en attente de clôture.
  {
    tenant: "imane",
    createdAt: 4 * 24,
    category: "LOCK_ACCESS",
    title: "Serrure de la porte d'entrée qui force",
    description: "La clé tourne difficilement dans la serrure de la porte d'entrée, il faut forcer pour fermer.",
    location: "Entrée",
    steps: [
      {
        at: 4 * 24 - 2,
        by: "admin",
        to: "SCHEDULED",
        technician: { name: "Serrurerie Atlas (fictif)", phone: "06 00 00 00 03", scheduledInHours: -3 * 24 },
      },
      { at: 3 * 24, by: "admin", to: "IN_PROGRESS" },
      { at: 3 * 24 - 1, by: "admin", to: "RESOLVED", note: "Cylindre nettoyé et lubrifié, la clé tourne normalement." },
    ],
  },
];

async function seedTickets(client: PoolClient, clock: Clock, accounts: Accounts) {
  for (const plan of TICKETS) {
    // Comme POST /api/tickets : sur le bail ACTIVE du locataire.
    const { rows: leases } = await client.query(
      `SELECT l.id, l.unit_id, p.name || ' / ' || u.label AS place
         FROM leases_with_status l
         JOIN units u ON u.id = l.unit_id
         JOIN properties p ON p.id = u.property_id
        WHERE l.tenant_id = $1 AND l.status = 'ACTIVE'`,
      [accounts[plan.tenant]],
    );
    // Un autre bail actif (ex. données de test saisies à la main) : le seed s'arrête et dit lequel,
    // sinon en démo le locataire ne pourrait pas créer de ticket (« précisez lease_id »).
    if (leases.length !== 1) {
      const places = leases.map((l) => l.place).join(", ") || "aucun";
      throw new Error(`Ticket « ${plan.title} » : le locataire doit avoir un seul bail actif (trouvés : ${places})`);
    }
    const lease = leases[0];

    // Déjà créé (même bail, même titre) : on n'y touche plus.
    const existing = await client.query(`SELECT 1 FROM tickets WHERE lease_id = $1 AND title = $2`, [lease.id, plan.title]);
    if (existing.rows[0]) continue;

    const assessment = severityFromRules({ ...plan });
    const checklist = fallbackChecklist({ ...plan, severity: assessment.severity });
    const steps = [...checklist.steps]
      .sort((a, b) => a.order - b.order)
      .map((s, i) => ({ order: i + 1, text: s.text, done: plan.checklist?.done ?? false }));

    const createdAt = hoursAgo(clock, plan.createdAt);
    const { rows } = await client.query(
      `INSERT INTO tickets (unit_id, lease_id, tenant_id, category, title, description, location,
                            severity, severity_rationale, severity_source, risk_signals, needs_visit,
                            created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'FALLBACK', $10, $11, $12, $12)
       RETURNING id, reference`,
      [
        lease.unit_id,
        lease.id,
        accounts[plan.tenant],
        plan.category,
        plan.title,
        plan.description,
        plan.location,
        assessment.severity,
        assessment.rationale,
        JSON.stringify(assessment.risk_signals),
        plan.checklist?.needsVisit ?? null,
        createdAt,
      ],
    );
    const ticket = rows[0];

    await client.query(
      `INSERT INTO ticket_checklists (ticket_id, source, safety_warning, steps, completed_at)
       VALUES ($1, 'FALLBACK', $2, $3, $4)`,
      [ticket.id, checklist.safety_warning, JSON.stringify(steps), plan.checklist?.done ? createdAt : null],
    );
    await addEvent(client, ticket.id, accounts[plan.tenant], "STATUS_CHANGE", null, "OPEN", createdAt, {
      severity: assessment.severity,
      severity_source: "FALLBACK",
      checklist_source: "FALLBACK",
    });

    let status: TicketStatus = "OPEN";
    let lastAt = createdAt;
    for (const step of plan.steps) {
      const at = hoursAgo(clock, step.at);
      if (at < lastAt) throw new Error(`Ticket « ${plan.title} » : étapes dans le désordre`);
      lastAt = at;

      if ("severity" in step) {
        await client.query(
          `UPDATE tickets SET severity = $2, severity_rationale = $3, severity_source = 'STAFF', updated_at = $4 WHERE id = $1`,
          [ticket.id, step.severity, step.reason, at],
        );
        await addEvent(client, ticket.id, accounts[step.by], "SEVERITY_CHANGE", null, null, at, {
          from: assessment.severity,
          to: step.severity,
          reason: step.reason,
        });
        continue;
      }

      // La machine à états décide, comme POST /api/tickets/:id/transition : un passage interdit arrête le seed.
      const transition = findTransition(status, step.to, ROLES[step.by]);
      if (!transition) throw new Error(`Ticket « ${plan.title} » : passage ${status} → ${step.to} interdit`);
      if (transition.requires === "assignment" && !step.technician) throw new Error(`Ticket « ${plan.title} » : technicien manquant`);
      if (transition.requires === "note" && !step.note) throw new Error(`Ticket « ${plan.title} » : note manquante`);

      const tech = step.technician;
      const scheduledFor = tech ? hoursAgo(clock, -tech.scheduledInHours) : null;
      await client.query(
        `UPDATE tickets
            SET status = $2,
                technician_name = COALESCE($3, technician_name),
                technician_phone = COALESCE($4, technician_phone),
                scheduled_for = COALESCE($5::timestamptz, scheduled_for),
                updated_at = $6
          WHERE id = $1`,
        [ticket.id, step.to, tech?.name ?? null, tech?.phone ?? null, scheduledFor, at],
      );
      await addEvent(client, ticket.id, accounts[step.by], "STATUS_CHANGE", status, step.to, at, {
        ...(step.note ? { note: step.note } : {}),
        ...(tech ? { technician_name: tech.name, technician_phone: tech.phone, scheduled_for: scheduledFor } : {}),
      });
      status = step.to;
    }
    console.log(`ticket créé : ${ticket.reference} ${plan.title} (${status})`);
  }
}

// --- Écritures communes ----------------------------------------------------------------

async function audit(
  client: PoolClient,
  actorId: string,
  entityType: "LEASE" | "PAYMENT" | "PROPERTY",
  entityId: string,
  action: string,
  details: Record<string, unknown>,
) {
  await client.query(
    `INSERT INTO audit_logs (actor_id, entity_type, entity_id, action, details) VALUES ($1, $2, $3, $4, $5)`,
    [actorId, entityType, entityId, action, JSON.stringify(details)],
  );
}

async function addEvent(
  client: PoolClient,
  ticketId: string,
  actorId: string,
  type: "STATUS_CHANGE" | "SEVERITY_CHANGE",
  fromStatus: TicketStatus | null,
  toStatus: TicketStatus | null,
  at: string,
  data: Record<string, unknown>,
) {
  await client.query(
    `INSERT INTO ticket_events (ticket_id, actor_id, type, from_status, to_status, data, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [ticketId, actorId, type, fromStatus, toStatus, JSON.stringify(data), at],
  );
}

// --- Point d'entrée --------------------------------------------------------------------

// Tout dans une seule transaction (ouverte par l'appelant) : si une règle est violée, rien n'est écrit.
export async function seedDemo(client: PoolClient, accounts: Accounts) {
  const { rows } = await client.query(`SELECT CURRENT_DATE::text AS today, now() AS now`);
  const clock: Clock = { today: rows[0].today, now: rows[0].now };

  const units = await seedProperties(client, accounts);
  await seedLeases(client, clock, accounts, units);
  await seedTickets(client, clock, accounts);
  console.log("données de démo prêtes (ce qui existait déjà n'a pas été recréé)");
}
