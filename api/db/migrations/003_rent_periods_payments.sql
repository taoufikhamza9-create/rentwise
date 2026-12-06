-- 003_rent_periods_payments.sql : loyers et paiements (débloque les routes des loyers de P1).
-- Copié du doc « RentWise, Conception du J1 ». Les 001 et 002 ne sont pas modifiées (déjà appliquées).

-- Les 5 statuts du brief. Ce type sert seulement à la vue : aucune table n'a de colonne status de loyer.
CREATE TYPE rent_status AS ENUM ('UPCOMING', 'DUE', 'PAID', 'PARTIALLY_PAID', 'OVERDUE');

-- Un loyer par bail et par mois.
-- Pas de colonne status (décision 3 du 3 décembre 2026) : il se calcule à la lecture, dans la vue plus bas.
-- Pas de ON DELETE CASCADE ici ni sur payments (option A, Rachiid le 6 décembre 2026, après la relecture d'Anas) :
-- supprimer un bail ou une période qui a des paiements est refusé par la base. L'historique d'argent ne
-- disparaît jamais par accident ; une période fausse se corrige (PATCH), elle ne se supprime pas.
-- amount_paid = somme des payments de la période : la route qui enregistre un paiement fait l'INSERT
-- dans payments ET recalcule amount_paid dans la même transaction (avec une ligne audit_logs),
-- après avoir verrouillé la période (SELECT ... FOR UPDATE) pour que deux paiements simultanés ne faussent pas la somme.
CREATE TABLE rent_periods (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lease_id     uuid NOT NULL REFERENCES leases(id),
  period_month date NOT NULL CHECK (EXTRACT(DAY FROM period_month) = 1),   -- 1er jour du mois
  due_date     date NOT NULL,
  amount_due   numeric(10,2) NOT NULL CHECK (amount_due > 0),
  amount_paid  numeric(10,2) NOT NULL DEFAULT 0 CHECK (amount_paid >= 0),
  note         text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (lease_id, period_month)       -- un seul loyer par mois ; sert aussi d'index sur lease_id
);

-- Un paiement (partiel ou complet) enregistré par ADMIN ou MANAGER.
-- recorded_by vient de req.user.id, jamais du corps de la requête.
CREATE TABLE payments (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rent_period_id uuid NOT NULL REFERENCES rent_periods(id),
  amount         numeric(10,2) NOT NULL CHECK (amount > 0),
  paid_on        date NOT NULL,
  reference      text,                  -- ex. numéro de virement
  note           text,
  recorded_by    uuid NOT NULL REFERENCES users(id),
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- Lister les paiements d'une période et recalculer amount_paid (SUM ... WHERE rent_period_id = $n).
CREATE INDEX payments_rent_period_id_idx ON payments (rent_period_id);

-- Statut du loyer calculé à la lecture (décision 3) : pas de tâche planifiée, l'écran est juste chaque jour.
-- L'ordre des WHEN compte, le premier vrai gagne :
--   PAID           : tout est payé, quelle que soit la date ;
--   OVERDUE        : date du jour > due_date + grace_days et pas tout payé (même si un acompte existe) ;
--   PARTIALLY_PAID : un acompte, et on est encore dans le délai ;
--   DUE            : échéance atteinte, rien payé, délai de grâce pas fini ;
--   UPCOMING       : échéance pas encore atteinte.
-- grace_days vient du bail. Les routes lisent cette vue et joignent leases l puis units u puis
-- properties p pour le cloisonnement (PROPERTY_SCOPE ; TENANT : l.tenant_id = $1).
CREATE VIEW rent_periods_with_status AS
SELECT
  rp.id, rp.lease_id, rp.period_month, rp.due_date, rp.amount_due, rp.amount_paid, rp.note, rp.created_at,
  CASE
    WHEN rp.amount_paid >= rp.amount_due           THEN 'PAID'
    WHEN CURRENT_DATE > rp.due_date + l.grace_days THEN 'OVERDUE'
    WHEN rp.amount_paid > 0                        THEN 'PARTIALLY_PAID'
    WHEN CURRENT_DATE >= rp.due_date               THEN 'DUE'
    ELSE 'UPCOMING'
  END::rent_status AS status
FROM rent_periods rp
JOIN leases l ON l.id = rp.lease_id;
