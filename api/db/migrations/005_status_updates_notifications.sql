-- 005_status_updates_notifications.sql : messages de suivi des tickets et notifications in-app.
-- Copié du doc « RentWise, Conception du J1 ». Les 001 à 004 ne sont pas modifiées (déjà appliquées).
-- Seul écart avec le doc : status_updates a une colonne title, car le contrat IA (/ai/status-update)
-- et les gabarits de secours renvoient un titre ET un message.

-- Message de suivi destiné au locataire (décision n° 6 du 3 décembre 2026) :
-- créé en brouillon (is_published = false) par l'IA ou le gabarit de secours, relu et modifiable
-- par ADMIN ou MANAGER, puis publié. Le locataire ne voit que les messages publiés.
-- source : AI (le modèle), FALLBACK (gabarit), STAFF (modifié à la main par le personnel avant publication).
CREATE TABLE status_updates (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id    uuid NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  event_id     uuid REFERENCES ticket_events(id),   -- l'événement (passage, affectation, note) qui l'a déclenché
  title        text NOT NULL,
  body         text NOT NULL,
  source       ai_source NOT NULL,
  is_published boolean NOT NULL DEFAULT false,
  published_at timestamptz,
  published_by uuid REFERENCES users(id),
  created_by   uuid REFERENCES users(id),           -- le membre du personnel dont l'action a déclenché le brouillon
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  -- Publié = date de publication renseignée ; brouillon = pas de date.
  CHECK (is_published = (published_at IS NOT NULL))
);
CREATE INDEX status_updates_ticket_id_idx ON status_updates (ticket_id);

-- Notifications in-app : une ligne par destinataire. Lue = read_at renseigné.
-- Le cloisonnement est simple : chacun ne voit que les siennes (user_id = id du jeton).
CREATE TABLE notifications (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type       text NOT NULL CHECK (type IN ('TICKET_NEW', 'TICKET_URGENT', 'TICKET_UPDATE', 'RENT_DUE', 'RENT_OVERDUE', 'RENT_PAID')),
  title      text NOT NULL,
  body       text NOT NULL,
  link       text,                                  -- page du front à ouvrir, ex. /portal/tickets/<id>
  read_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Lecture la plus fréquente : les notifications d'un utilisateur, les plus récentes d'abord.
CREATE INDEX notifications_user_id_created_at_idx ON notifications (user_id, created_at DESC);
