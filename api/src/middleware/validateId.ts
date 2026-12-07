import type { RequestParamHandler } from "express";

// Format d'un UUID (les id de toutes nos tables) : 8-4-4-4-12 caractères hexadécimaux.
export const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Vérifie le paramètre :id avant la route. Sans ça, PostgreSQL rejette "abc"
// (ce n'est pas un uuid) et la route renverrait une erreur 500.
// Id mal formé : 404 et pas 400, pour ne rien révéler sur ce qui existe.
//
// Utilisation, une fois par routeur : router.param("id", validateId);
// toutes les routes du routeur en /:id sont alors couvertes.
export const validateId: RequestParamHandler = (_req, res, next, id) => {
  if (typeof id !== "string" || !UUID_REGEX.test(id)) {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "Ressource introuvable" } });
    return;
  }
  next();
};
