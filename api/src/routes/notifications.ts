import { Router } from "express";
import { pool } from "../db";
import { requireAuth } from "../auth/requireAuth";
import { validateId } from "../middleware/validateId";
import { HttpError, notFound } from "./helpers";

// Notifications in-app (P1). Tous les rôles connectés, chacun ne voit que les siennes :
// le filtre user_id = $1 (id du jeton, jamais du corps ni de l'URL) est dans le WHERE de chaque requête.
// La notification d'un autre utilisateur n'est pas trouvée : 404.
// Elles sont créées par les routes tickets et loyers (src/notifications/notify.ts).
export const notificationsRouter = Router();

notificationsRouter.param("id", validateId);

const COLUMNS = "id, type, title, body, link, read_at, created_at";
const LIMIT = 50; // la cloche du front affiche les plus récentes ; pas de pagination pour la démo

// GET /api/notifications?unread=true
// Renvoie aussi unread_count, pour le badge de la cloche.
notificationsRouter.get("/api/notifications", requireAuth, async (req, res) => {
  const unread = req.query.unread;
  if (unread !== undefined && unread !== "true" && unread !== "false") {
    throw new HttpError(400, "VALIDATION_ERROR", "unread doit valoir true ou false");
  }
  const { rows } = await pool.query(
    `SELECT ${COLUMNS} FROM notifications
      WHERE user_id = $1 AND (NOT $2::boolean OR read_at IS NULL)
      ORDER BY created_at DESC, id
      LIMIT ${LIMIT}`,
    [req.user!.id, unread === "true"],
  );
  const { rows: count } = await pool.query(
    "SELECT count(*)::int AS unread_count FROM notifications WHERE user_id = $1 AND read_at IS NULL",
    [req.user!.id],
  );
  res.json({ notifications: rows, unread_count: count[0].unread_count });
});

// PATCH /api/notifications/:id/read : marque une notification comme lue (la date de 1re lecture est gardée).
notificationsRouter.patch("/api/notifications/:id/read", requireAuth, async (req, res) => {
  const { rows } = await pool.query(
    `UPDATE notifications SET read_at = COALESCE(read_at, now())
      WHERE user_id = $1 AND id = $2
      RETURNING ${COLUMNS}`,
    [req.user!.id, req.params.id],
  );
  if (!rows[0]) throw notFound("Notification");
  res.json({ notification: rows[0] });
});

// POST /api/notifications/read-all : tout marquer comme lu. Renvoie le nombre de notifications changées.
notificationsRouter.post("/api/notifications/read-all", requireAuth, async (req, res) => {
  const { rowCount } = await pool.query(
    "UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL",
    [req.user!.id],
  );
  res.json({ updated: rowCount ?? 0 });
});
