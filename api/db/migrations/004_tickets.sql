-- 004_tickets.sql : demandes de maintenance, leur checklist et leur historique.
-- Copié du doc « RentWise, Conception du J1 ». Les 001 à 003 ne sont pas modifiées (déjà appliquées).
-- status_updates (messages de suivi) et notifications viendront dans une migration suivante.

-- Les 7 statuts du brief. Les passages permis sont dans api/src/tickets/ticketTransitions.ts, nulle part ailleurs.
CREATE TYPE ticket_status   AS ENUM ('OPEN', 'TROUBLESHOOTING', 'SCHEDULED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED', 'CANCELLED');
CREATE TYPE ticket_category AS ENUM ('PLUMBING', 'ELECTRICAL', 'HVAC', 'APPLIANCE', 'LOCK_ACCESS', 'STRUCTURAL', 'GENERAL');
CREATE TYPE severity        AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'URGENT');
-- Qui a produit une donnée : le modèle (AI), le repli par règles (FALLBACK), ou le personnel (STAFF).
CREATE TYPE ai_source       AS ENUM ('AI', 'FALLBACK', 'STAFF');

-- Référence lisible donnée au locataire (RW-0001, RW-0002...) : une séquence, sans trou à gérer à la main.
-- Au moins 4 chiffres, sans jamais tronquer : le n° 10 000 donne RW-10000 (lpad seul couperait en RW-1000, un doublon).
CREATE SEQUENCE ticket_reference_seq;
CREATE FUNCTION next_ticket_reference() RETURNS text LANGUAGE sql AS $$
  SELECT 'RW-' || lpad(n::text, greatest(4, length(n::text)), '0') FROM nextval('ticket_reference_seq') AS n
$$;

-- Un ticket est créé par un locataire sur son bail actif (vérifié par la route, INSERT ... SELECT).
-- unit_id et tenant_id sont recopiés du bail : les écrans filtrent par logement ou locataire sans jointure de plus.
-- Le cloisonnement passe par le bail et le bien : JOIN leases l, units u, properties p (PROPERTY_SCOPE ;
-- TENANT : l.tenant_id = $1). Pas de ON DELETE CASCADE : on ne supprime pas un logement ou un bail qui a des tickets.
-- Le technicien n'a pas de compte (doc du J1) : nom, téléphone et créneau sont sur le ticket.
CREATE TABLE tickets (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference          text UNIQUE NOT NULL DEFAULT next_ticket_reference(),
  unit_id            uuid NOT NULL REFERENCES units(id),
  lease_id           uuid NOT NULL REFERENCES leases(id),
  tenant_id          uuid NOT NULL REFERENCES users(id),
  category           ticket_category NOT NULL,
  title              text NOT NULL,
  description        text NOT NULL,
  location           text,                      -- pièce, ex. « Cuisine »
  photo_url          text,
  status             ticket_status NOT NULL DEFAULT 'OPEN',
  severity           severity NOT NULL,
  severity_rationale text NOT NULL,
  severity_source    ai_source NOT NULL,
  risk_signals       jsonb NOT NULL DEFAULT '[]',
  needs_visit        boolean,                   -- réponse du locataire après la checklist (route de P2)
  technician_name    text,
  technician_phone   text,
  scheduled_for      timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);

-- Lectures fréquentes : les tickets d'un bail (locataire) et d'un logement (personnel, par le bien).
CREATE INDEX tickets_lease_id_idx ON tickets (lease_id);
CREATE INDEX tickets_unit_id_idx ON tickets (unit_id);

-- Checklist du ticket (1 pour 1), créée avec lui. Étapes en jsonb (doc du J1, pour aller vite) :
-- [{ "order": 1, "text": "...", "done": false }]. Remplie par le locataire (route de P2).
CREATE TABLE ticket_checklists (
  ticket_id      uuid PRIMARY KEY REFERENCES tickets(id) ON DELETE CASCADE,
  source         ai_source NOT NULL,
  safety_warning text NOT NULL,
  steps          jsonb NOT NULL,
  completed_at   timestamptz
);

-- Historique du ticket : chaque passage de statut (CLAUDE.md), création comprise, et les autres événements.
-- audit_logs ne couvre que baux et paiements (doc du J1) : l'historique des tickets n'est écrit qu'ici.
CREATE TABLE ticket_events (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id   uuid NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  actor_id    uuid REFERENCES users(id),        -- null = système
  type        text NOT NULL CHECK (type IN ('STATUS_CHANGE', 'SEVERITY_CHANGE', 'ASSIGNMENT', 'NOTE', 'CHECKLIST_RESULT')),
  from_status ticket_status,                    -- null à la création du ticket
  to_status   ticket_status,
  data        jsonb NOT NULL DEFAULT '{}',
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ticket_events_ticket_id_idx ON ticket_events (ticket_id);
