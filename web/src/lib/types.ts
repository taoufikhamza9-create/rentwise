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
