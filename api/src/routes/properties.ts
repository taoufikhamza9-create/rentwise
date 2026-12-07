import { Router } from "express";
import { pool } from "../db";
import { requireAuth } from "../auth/requireAuth";
import { requireRole } from "../auth/requireRole";
import { PROPERTY_SCOPE, scopeParams } from "../auth/scope";
import { validateId } from "../middleware/validateId";
import { HttpError, audit, id, inTransaction, integer, notFound, optionalText, pgCode, readBody, text } from "./helpers";

// Biens, affectation des gestionnaires et logements (J3, P2).
// Cloisonnement (CLAUDE.md) : chaque requête filtre dans son WHERE avec PROPERTY_SCOPE ($1 = id, $2 = rôle),
// les paramètres de la route commencent à $3. Aucune ligne = 404.
// TENANT n'a pas accès aux biens (choix A) : il lit ses baux (routes leases).
export const propertiesRouter = Router();

// Un id d'URL mal formé : 404 avant toute requête SQL (PR #15).
propertiesRouter.param("id", validateId);
propertiesRouter.param("userId", validateId);

const staff = requireRole("ADMIN", "MANAGER");
const adminOnly = requireRole("ADMIN");

const PROPERTY_COLUMNS = "p.id, p.name, p.address, p.city, p.created_at";

// GET /api/properties : les biens visibles par l'appelant, avec leur nombre de logements.
propertiesRouter.get("/api/properties", requireAuth, staff, async (req, res) => {
  const { rows } = await pool.query(
    `SELECT ${PROPERTY_COLUMNS},
            (SELECT count(*) FROM units u WHERE u.property_id = p.id)::int AS unit_count
       FROM properties p
      WHERE ${PROPERTY_SCOPE}
      ORDER BY p.name`,
    scopeParams(req.user!),
  );
  res.json({ properties: rows });
});

// GET /api/properties/:id : un bien, ses logements et ses gestionnaires.
propertiesRouter.get("/api/properties/:id", requireAuth, staff, async (req, res) => {
  const params = [...scopeParams(req.user!), req.params.id];
  const { rows } = await pool.query(
    `SELECT ${PROPERTY_COLUMNS} FROM properties p WHERE ${PROPERTY_SCOPE} AND p.id = $3`,
    params,
  );
  if (!rows[0]) throw notFound("Bien");

  // Le bien est visible : ses logements et ses gestionnaires le sont aussi.
  const units = await pool.query(
    "SELECT id, label, floor FROM units WHERE property_id = $1 ORDER BY label",
    [req.params.id],
  );
  const managers = await pool.query(
    `SELECT m.id, m.full_name, m.email
       FROM property_managers pm JOIN users m ON m.id = pm.user_id
      WHERE pm.property_id = $1
      ORDER BY m.full_name`,
    [req.params.id],
  );
  res.json({ property: { ...rows[0], units: units.rows, managers: managers.rows } });
});

// POST /api/properties  { name, address, city } : ADMIN seulement, propriétaire = l'appelant (jeton).
propertiesRouter.post("/api/properties", requireAuth, adminOnly, async (req, res) => {
  const body = readBody(req);
  const name = text(body, "name");
  const address = text(body, "address", 300);
  const city = text(body, "city", 100);

  const property = await inTransaction(async (client) => {
    const { rows } = await client.query(
      `INSERT INTO properties (owner_id, name, address, city)
       VALUES ($1, $2, $3, $4)
       RETURNING id, name, address, city, created_at`,
      [req.user!.id, name, address, city],
    );
    await audit(client, req.user!.id, "PROPERTY", rows[0].id, "CREATE", { name });
    return rows[0];
  });
  res.status(201).json({ property });
});

// PATCH /api/properties/:id  { name?, address?, city? } : ADMIN seulement, filtre dans le WHERE de l'UPDATE.
propertiesRouter.patch("/api/properties/:id", requireAuth, adminOnly, async (req, res) => {
  const body = readBody(req);
  const name = body.name === undefined ? null : text(body, "name");
  const address = body.address === undefined ? null : text(body, "address", 300);
  const city = body.city === undefined ? null : text(body, "city", 100);
  if (name === null && address === null && city === null) {
    throw new HttpError(400, "VALIDATION_ERROR", "Rien à modifier : name, address ou city");
  }

  const property = await inTransaction(async (client) => {
    const { rows } = await client.query(
      `UPDATE properties p
          SET name    = COALESCE($4, p.name),
              address = COALESCE($5, p.address),
              city    = COALESCE($6, p.city)
        WHERE ${PROPERTY_SCOPE} AND p.id = $3
        RETURNING ${PROPERTY_COLUMNS}`,
      [...scopeParams(req.user!), req.params.id, name, address, city],
    );
    if (!rows[0]) throw notFound("Bien");
    await audit(client, req.user!.id, "PROPERTY", rows[0].id, "UPDATE", { name, address, city });
    return rows[0];
  });
  res.json({ property });
});

// POST /api/properties/:id/managers  { user_id } : ADMIN affecte un gestionnaire à son bien.
// INSERT ... SELECT : le bien doit passer PROPERTY_SCOPE et user_id doit être un MANAGER actif, sinon 404.
// Déjà affecté : la même réponse (l'appel peut être rejoué sans erreur).
propertiesRouter.post("/api/properties/:id/managers", requireAuth, adminOnly, async (req, res) => {
  const userId = id(readBody(req), "user_id", "Gestionnaire");

  await inTransaction(async (client) => {
    const { rows } = await client.query(
      `INSERT INTO property_managers (property_id, user_id)
       SELECT p.id, m.id
         FROM properties p, users m
        WHERE ${PROPERTY_SCOPE} AND p.id = $3
          AND m.id = $4 AND m.role = 'MANAGER' AND m.is_active
       ON CONFLICT (property_id, user_id) DO UPDATE SET user_id = EXCLUDED.user_id
       RETURNING property_id`,
      [...scopeParams(req.user!), req.params.id, userId],
    );
    if (!rows[0]) throw notFound("Bien ou gestionnaire");
    await audit(client, req.user!.id, "PROPERTY", req.params.id as string, "MANAGER_ASSIGNED", { user_id: userId });
  });
  res.status(201).json({ property_id: req.params.id, user_id: userId });
});

// DELETE /api/properties/:id/managers/:userId : ADMIN retire un gestionnaire de son bien.
propertiesRouter.delete("/api/properties/:id/managers/:userId", requireAuth, adminOnly, async (req, res) => {
  await inTransaction(async (client) => {
    const { rows } = await client.query(
      `DELETE FROM property_managers pm
        USING properties p
        WHERE pm.property_id = p.id
          AND ${PROPERTY_SCOPE} AND p.id = $3 AND pm.user_id = $4
        RETURNING pm.property_id`,
      [...scopeParams(req.user!), req.params.id, req.params.userId],
    );
    if (!rows[0]) throw notFound("Affectation");
    await audit(client, req.user!.id, "PROPERTY", req.params.id as string, "MANAGER_REMOVED", {
      user_id: req.params.userId,
    });
  });
  res.status(204).end();
});

// POST /api/properties/:id/units  { label, floor? } : ADMIN ou MANAGER du bien ajoute un logement.
propertiesRouter.post("/api/properties/:id/units", requireAuth, adminOnly, async (req, res) => {
  const body = readBody(req);
  const label = text(body, "label", 50);
  const floor = body.floor === undefined || body.floor === null ? null : integer(body, "floor", -5, 200);

  try {
    // Les types sont donnés ($4::text, $5::int) : dans un INSERT ... SELECT,
    // PostgreSQL ne les déduit pas des colonnes de destination.
    const { rows } = await pool.query(
      `INSERT INTO units (property_id, label, floor)
       SELECT p.id, $4::text, $5::int
         FROM properties p
        WHERE ${PROPERTY_SCOPE} AND p.id = $3
       RETURNING id, property_id, label, floor`,
      [...scopeParams(req.user!), req.params.id, label, floor],
    );
    if (!rows[0]) throw notFound("Bien");
    res.status(201).json({ unit: rows[0] });
  } catch (err) {
    if (pgCode(err) === "23505") {
      throw new HttpError(409, "CONFLICT", `Le logement « ${label} » existe déjà dans ce bien`);
    }
    throw err;
  }
});
