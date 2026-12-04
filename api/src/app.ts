import express, { type ErrorRequestHandler } from "express";
import cors from "cors";
import { env } from "./env";
import { healthRouter } from "./routes/health";
import { authRouter } from "./routes/auth";

export const app = express();

// CORS : seul le front (FRONT_URL) peut appeler l'API depuis un navigateur.
// Pas de credentials : le JWT voyage dans l'en-tête Authorization, pas en cookie.
app.use(cors({ origin: env.frontUrls }));
app.use(express.json());

app.use(healthRouter);
app.use(authRouter);

// Route inconnue : 404 au format d'erreur du projet.
app.use((_req, res) => {
  res.status(404).json({ error: { code: "NOT_FOUND", message: "Route introuvable" } });
});

// Erreur non prévue : 500, sans détail technique envoyé au client.
const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: { code: "INTERNAL_ERROR", message: "Erreur interne" } });
};
app.use(errorHandler);
