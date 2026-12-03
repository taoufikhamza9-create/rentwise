-- 001_init.sql : tables du J1-J2 (comptes, biens, affectations, audit).
-- Copié du doc « RentWise, Conception du J1 ». Les autres tables
-- (units, leases, rent_periods, tickets...) viendront dans les migrations suivantes.
-- gen_random_uuid() est inclus dans PostgreSQL 13+ (Neon) : aucune extension à activer.

CREATE TYPE user_role AS ENUM ('ADMIN', 'MANAGER', 'TENANT');

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text UNIQUE NOT NULL,
  password_hash text NOT NULL,
  full_name     text NOT NULL,
  phone         text,
  role          user_role NOT NULL,
  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE properties (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id   uuid NOT NULL REFERENCES users(id),
  name       text NOT NULL,
  address    text NOT NULL,
  city       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Portée du gestionnaire (décision 5) : un MANAGER ne voit que les biens listés ici.
CREATE TABLE property_managers (
  property_id uuid REFERENCES properties(id) ON DELETE CASCADE,
  user_id     uuid REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (property_id, user_id)
);

-- Journal des actions sur baux et paiements (et comptes, biens).
CREATE TABLE audit_logs (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id    uuid REFERENCES users(id),
  entity_type text NOT NULL,   -- LEASE | PAYMENT | USER | PROPERTY
  entity_id   uuid NOT NULL,
  action      text NOT NULL,
  details     jsonb NOT NULL DEFAULT '{}',
  created_at  timestamptz NOT NULL DEFAULT now()
);
