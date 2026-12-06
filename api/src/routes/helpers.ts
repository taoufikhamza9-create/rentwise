import type { Request } from "express";
import type { PoolClient } from "pg";
import { pool } from "../db";

// Petits outils partagés par les routes biens, logements et baux.

// Erreur à renvoyer au client, au format du projet : { error: { code, message } }.
// Lancée dans une route, elle est transformée en réponse par le gestionnaire d'erreurs de app.ts.
export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

// Aucune ligne trouvée avec le filtre par propriétaire : 404, jamais 403 (on ne révèle pas que la donnée existe).
export const notFound = (what: string) => new HttpError(404, "NOT_FOUND", `${what} introuvable`);
const invalid = (message: string) => new HttpError(400, "VALIDATION_ERROR", message);

// --- Lecture du corps de la requête -----------------------------------------

type Body = Record<string, unknown>;

export function readBody(req: Request): Body {
  const body: unknown = req.body;
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw invalid("Le corps de la requête doit être un objet JSON");
  }
  return body as Body;
}

// Texte obligatoire, sans espaces autour, de 1 à max caractères.
export function text(body: Body, field: string, max = 200): string {
  const value = body[field];
  if (typeof value !== "string" || !value.trim()) throw invalid(`${field} est obligatoire`);
  if (value.trim().length > max) throw invalid(`${field} : ${max} caractères au plus`);
  return value.trim();
}

// Texte facultatif : absent ou null donne null.
export function optionalText(body: Body, field: string, max = 1000): string | null {
  if (body[field] === undefined || body[field] === null) return null;
  return text(body, field, max);
}

// Entier entre min et max.
export function integer(body: Body, field: string, min: number, max: number): number {
  const value = body[field];
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw invalid(`${field} doit être un entier entre ${min} et ${max}`);
  }
  return value;
}

// Montant strictement positif, 2 décimales au plus.
export function amount(body: Body, field: string): number {
  const value = body[field];
  const cents = typeof value === "number" ? value * 100 : NaN;
  if (typeof value !== "number" || !(value > 0) || value > 99_999_999 || Math.abs(Math.round(cents) - cents) > 1e-6) {
    throw invalid(`${field} doit être un montant positif (2 décimales au plus)`);
  }
  return value;
}

// Date au format AAAA-MM-JJ, qui existe vraiment (pas de 31 février).
export function date(body: Body, field: string): string {
  const value = body[field];
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw invalid(`${field} doit être une date AAAA-MM-JJ`);
  }
  const d = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) {
    throw invalid(`${field} n'est pas une date valide`);
  }
  return value;
}

// Identifiant venu du corps (property_id, unit_id, tenant_id, user_id).
// Un id mal formé donnerait l'erreur PostgreSQL 22P02 (500) : on répond 404, comme pour un id d'URL.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function id(body: Body, field: string, what: string): string {
  const value = body[field];
  if (typeof value !== "string" || !value) throw invalid(`${field} est obligatoire`);
  if (!UUID.test(value)) throw notFound(what);
  return value;
}

// --- Base de données ----------------------------------------------------------

// Plusieurs requêtes qui passent toutes, ou aucune (ex. action sur un bail + sa ligne audit_logs).
export async function inTransaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

// CLAUDE.md : toute action sur un bail, un paiement (ou un bien) écrit une ligne audit_logs, dans la même transaction.
export async function audit(
  client: PoolClient,
  actorId: string,
  entityType: "LEASE" | "PAYMENT" | "PROPERTY",
  entityId: string,
  action: string,
  details: Record<string, unknown> = {},
): Promise<void> {
  await client.query(
    `INSERT INTO audit_logs (actor_id, entity_type, entity_id, action, details)
     VALUES ($1, $2, $3, $4, $5)`,
    [actorId, entityType, entityId, action, JSON.stringify(details)],
  );
}

// Code d'erreur PostgreSQL (ex. 23505 = doublon sur une contrainte unique).
export function pgCode(err: unknown): string | undefined {
  return typeof err === "object" && err !== null && "code" in err ? String(err.code) : undefined;
}
