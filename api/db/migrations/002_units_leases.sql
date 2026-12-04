-- 002_units_leases.sql : logements et baux (débloque le J3 de P2 : routes units et leases).
-- Copié du doc « RentWise, Conception du J1 ». La 001 n'est pas modifiée (déjà appliquée).

CREATE TYPE lease_status AS ENUM ('PENDING', 'ACTIVE', 'EXPIRED', 'TERMINATED');

-- Un logement appartient à un bien. Le cloisonnement passe par ce bien :
-- les requêtes font JOIN properties p ON p.id = u.property_id puis PROPERTY_SCOPE.
CREATE TABLE units (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  label       text NOT NULL,            -- ex. « Apt 3B »
  floor       int,
  UNIQUE (property_id, label)           -- sert aussi d'index sur property_id
);

-- Un bail relie un locataire (users, rôle TENANT) à un logement.
-- Pas de ON DELETE CASCADE sur unit_id : on ne supprime pas un logement qui a un historique de baux.
-- Le rôle TENANT de tenant_id est vérifié par la route (une contrainte CHECK ne peut pas lire une autre table).
CREATE TABLE leases (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id      uuid NOT NULL REFERENCES units(id),
  tenant_id    uuid NOT NULL REFERENCES users(id),
  start_date   date NOT NULL,
  end_date     date NOT NULL CHECK (end_date > start_date),
  status       lease_status NOT NULL DEFAULT 'PENDING',
  monthly_rent numeric(10,2) NOT NULL CHECK (monthly_rent > 0),
  due_day      smallint NOT NULL CHECK (due_day BETWEEN 1 AND 28),   -- 28 : existe tous les mois
  grace_days   smallint NOT NULL DEFAULT 5 CHECK (grace_days >= 0),
  notes        text,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- Un seul bail ACTIVE par logement ; les anciens baux (EXPIRED, TERMINATED) restent pour l'historique.
CREATE UNIQUE INDEX one_active_lease_per_unit ON leases (unit_id) WHERE status = 'ACTIVE';

-- Statut du bail lu par les routes (option A, Rachiid le 4 décembre 2026, après la relecture d'Anas) :
-- la colonne status garde les décisions humaines (PENDING = créé, pas encore confirmé ; ACTIVE ; TERMINATED).
-- EXPIRED se calcule à la lecture, comme le statut des loyers : pas de tâche planifiée, écrans toujours justes.
-- Les routes lisent leases_with_status ; « bail actif » (création de ticket) = status = 'ACTIVE' dans cette vue.
-- Activer un nouveau bail passe l'ancien à EXPIRED dans la même transaction (one_active_lease_per_unit
-- porte sur la colonne stockée), avec une ligne audit_logs.
CREATE VIEW leases_with_status AS
SELECT
  l.id, l.unit_id, l.tenant_id, l.start_date, l.end_date,
  CASE
    WHEN l.status = 'ACTIVE' AND l.end_date < CURRENT_DATE THEN 'EXPIRED'
    ELSE l.status
  END::lease_status AS status,
  l.monthly_rent, l.due_day, l.grace_days, l.notes, l.created_at
FROM leases l;

-- Index pour les lectures fréquentes :
-- TENANT lit ses baux par l.tenant_id = $1 (choix A : il n'est pas dans PROPERTY_SCOPE),
-- et la liste des baux d'un logement filtre par unit_id.
CREATE INDEX leases_tenant_id_idx ON leases (tenant_id);
CREATE INDEX leases_unit_id_idx ON leases (unit_id);

-- Notés pour la 002 dans contexte-qg.md :
-- 1) PROPERTY_SCOPE cherche un MANAGER par user_id ; la clé primaire (property_id, user_id)
--    ne sert pas pour une recherche par user_id seul.
CREATE INDEX property_managers_user_id_idx ON property_managers (user_id);

-- 2) audit_logs.entity_type n'accepte que les valeurs prévues par le doc du J1.
ALTER TABLE audit_logs
  ADD CONSTRAINT audit_logs_entity_type_check
  CHECK (entity_type IN ('LEASE', 'PAYMENT', 'USER', 'PROPERTY'));
