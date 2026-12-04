import type { RequestHandler } from "express";
import { verifyToken, type AuthUser } from "./jwt";

// Ajoute req.user au type Request d'Express.
declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

// Vérifie l'en-tête "Authorization: Bearer <jeton>" et remplit req.user (id, rôle).
// Ne vérifie PAS le rôle ni la propriété de la donnée : c'est le rôle de requireRole
// et des filtres par propriétaire, à placer après ce middleware.
export const requireAuth: RequestHandler = (req, res, next) => {
  const header = req.headers.authorization ?? "";
  const [scheme, token] = header.split(" ");
  const user = scheme === "Bearer" && token ? verifyToken(token) : null;

  if (!user) {
    res.status(401).json({
      error: { code: "UNAUTHENTICATED", message: "Connexion requise ou jeton expiré" },
    });
    return;
  }
  req.user = user;
  next();
};
