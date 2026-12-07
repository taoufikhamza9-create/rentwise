import { Router } from "express";
import { pool } from "../db";
import { requireAuth } from "../auth/requireAuth";
import { requireRole } from "../auth/requireRole";

// Listes de personnes pour les formulaires de l'espace de gestion :
// - les gestionnaires, pour l'affectation à un bien (ADMIN) ;
// - les locataires, pour la création d'un bail (ADMIN seulement, choix A de Rachiid : seul l'ADMIN crée un bail ;
//   un MANAGER ne voit pas les données des locataires des biens qu'il ne gère pas, loi 09-08).
// Comptes actifs seulement ; on ne renvoie que l'id, le nom et l'e-mail (jamais le hash, ni le téléphone).
export const peopleRouter = Router();

function listByRole(role: "MANAGER" | "TENANT") {
  return pool.query(
    `SELECT id, full_name, email FROM users
      WHERE role = $1 AND is_active
      ORDER BY full_name`,
    [role],
  );
}

// GET /api/managers
peopleRouter.get("/api/managers", requireAuth, requireRole("ADMIN"), async (_req, res) => {
  res.json({ managers: (await listByRole("MANAGER")).rows });
});

// GET /api/tenants
peopleRouter.get("/api/tenants", requireAuth, requireRole("ADMIN"), async (_req, res) => {
  res.json({ tenants: (await listByRole("TENANT")).rows });
});
