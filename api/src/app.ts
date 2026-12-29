import express, { type ErrorRequestHandler } from "express";
import cors from "cors";
import { env } from "./env";
import { healthRouter } from "./routes/health";
import { authRouter } from "./routes/auth";
import { propertiesRouter } from "./routes/properties";
import { leasesRouter } from "./routes/leases";
import { rentsRouter } from "./routes/rents";
import { peopleRouter } from "./routes/people";
import { ticketsRouter } from "./routes/tickets";
import { notificationsRouter } from "./routes/notifications";
import { HttpError } from "./routes/helpers";

export const app = express();

// CORS : seul le front (FRONT_URL) peut appeler l'API depuis un navigateur.
// Pas de credentials : le JWT voyage dans l'en-tête Authorization, pas en cookie.
app.use(cors({ origin: env.frontUrls }));
app.use(express.json());

app.use(healthRouter);
app.use(authRouter);
app.use(propertiesRouter);
app.use(leasesRouter);
app.use(rentsRouter);
app.use(peopleRouter);
app.use(ticketsRouter);
app.use(notificationsRouter);

// Route inconnue : 404 au format d'erreur du projet.
app.use((_req, res) => {
  res.status(404).json({ error: { code: "NOT_FOUND", message: "Route introuvable" } });
});

// Erreur prévue (HttpError lancée par une route : 400, 404, 409…) : son code et son message.
// Erreur non prévue : 500, sans détail technique envoyé au client.
const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message } });
    return;
  }
  console.error(err);
  res.status(500).json({ error: { code: "INTERNAL_ERROR", message: "Erreur interne" } });
};
app.use(errorHandler);

// Vercel cherche un export par défaut dans ce fichier : il lance l'application lui-même,
// sans passer par index.ts (app.listen ne sert qu'en local).
export default app;
