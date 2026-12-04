import type { RequestHandler } from "express";
import type { Role } from "./jwt";

// Fabrique un middleware qui laisse passer seulement les rôles donnés.
// Utilisation : router.get("/api/properties", requireAuth, requireRole("ADMIN", "MANAGER"), handler)
//
// requireRole n'est pas lui-même un middleware : il reçoit les rôles autorisés
// et renvoie le middleware. Celui-ci « se souvient » de roles (closure).
// Ne vérifie PAS la propriété de la donnée : chaque route filtre aussi par propriétaire.
export function requireRole(...roles: Role[]): RequestHandler {
  return (req, res, next) => {
    // Cas 1 : requireAuth a été oublié avant requireRole. Par sécurité, on refuse.
    if (!req.user) {
      res.status(401).json({
        error: { code: "UNAUTHENTICATED", message: "Connexion requise ou jeton expiré" },
      });
      return;
    }

    // Cas 2 : connecté, mais ce rôle n'a pas accès à cette route.
    if (!roles.includes(req.user.role)) {
      res.status(403).json({
        error: { code: "FORBIDDEN", message: "Votre rôle ne permet pas cette action" },
      });
      return;
    }

    // Cas 3 : rôle autorisé, on passe au middleware suivant.
    next();
  };
}
