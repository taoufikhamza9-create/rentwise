// Types des réponses de l'API pour les biens, logements et baux (champs en snake_case, comme l'API).

export interface Person {
  id: string;
  full_name: string;
  email: string;
}

export interface Unit {
  id: string;
  label: string;
  floor: number | null;
}

export interface PropertySummary {
  id: string;
  name: string;
  address: string;
  city: string;
  created_at: string;
  unit_count: number;
}

export interface PropertyDetail extends Omit<PropertySummary, "unit_count"> {
  units: Unit[];
  managers: Person[];
}

export type LeaseStatus = "PENDING" | "ACTIVE" | "EXPIRED" | "TERMINATED";

export interface Lease {
  id: string;
  status: LeaseStatus;
  start_date: string; // AAAA-MM-JJ
  end_date: string;
  monthly_rent: number;
  due_day: number;
  grace_days: number;
  notes: string | null;
  created_at: string;
  unit_id: string;
  unit_label: string;
  property_id: string;
  property_name: string;
  tenant_id: string;
  tenant_name: string;
  tenant_email: string;
}

// --- Tickets (routes /api/tickets, PR #20, #23 et #25) ---

export type TicketStatus = "OPEN" | "TROUBLESHOOTING" | "SCHEDULED" | "IN_PROGRESS" | "RESOLVED" | "CLOSED" | "CANCELLED";
export type Severity = "LOW" | "MEDIUM" | "HIGH" | "URGENT";
export type Category = "PLUMBING" | "ELECTRICAL" | "HVAC" | "APPLIANCE" | "LOCK_ACCESS" | "STRUCTURAL" | "GENERAL";
export type AiSource = "AI" | "FALLBACK" | "STAFF";

export interface Ticket {
  id: string;
  reference: string; // RW-0001
  status: TicketStatus;
  severity: Severity;
  severity_rationale: string;
  severity_source: AiSource;
  risk_signals: string[];
  category: Category;
  title: string;
  description: string;
  location: string | null;
  photo_url: string | null;
  needs_visit: boolean | null;
  technician_name: string | null;
  technician_phone: string | null;
  scheduled_for: string | null; // horodatage ISO
  created_at: string;
  updated_at: string;
  lease_id: string;
  tenant_id: string;
  tenant_name: string;
  unit_id: string;
  unit_label: string;
  property_id: string;
  property_name: string;
}

export interface ChecklistStep {
  order: number;
  text: string;
  done: boolean;
}

export interface TicketChecklist {
  source: AiSource;
  safety_warning: string;
  steps: ChecklistStep[];
  completed_at: string | null;
}

export interface TicketEvent {
  id: string;
  type: "STATUS_CHANGE" | "SEVERITY_CHANGE" | "ASSIGNMENT" | "NOTE" | "CHECKLIST_RESULT";
  from_status: TicketStatus | null;
  to_status: TicketStatus | null;
  data: Record<string, unknown>;
  created_at: string;
  actor_id: string | null;
  actor_name: string | null;
}

export interface StatusUpdate {
  id: string;
  title: string;
  body: string;
  source: AiSource;
  is_published: boolean;
  published_at: string | null;
  created_at: string;
}

// Réponse de GET /api/tickets/:id (et des actions sur un ticket).
export interface TicketDetail {
  ticket: Ticket;
  checklist: TicketChecklist | null;
  events: TicketEvent[];
  updates: StatusUpdate[];
  allowed_transitions: TicketStatus[];
}
