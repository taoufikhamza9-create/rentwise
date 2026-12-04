import jwt from "jsonwebtoken";
import { env } from "../env";

export type Role = "ADMIN" | "MANAGER" | "TENANT";

// Ce que l'API sait de l'utilisateur connecté, rempli par requireAuth.
export interface AuthUser {
  id: string;
  role: Role;
}

// Décision 2 (CLAUDE.md) : un seul jeton de 8 h, la durée d'une journée de travail,
// sans refresh token. En production : 15 min + refresh token en cookie httpOnly.
const TOKEN_LIFETIME = "8h";

export function signToken(user: AuthUser): string {
  // sub = identifiant de l'utilisateur (nom standard dans un JWT).
  return jwt.sign({ role: user.role }, env.jwtSecret, {
    subject: user.id,
    expiresIn: TOKEN_LIFETIME,
    algorithm: "HS256",
  });
}

// Renvoie l'utilisateur si le jeton est valide, null sinon (signature fausse,
// jeton expiré, contenu inattendu). On impose HS256 : un jeton signé autrement est refusé.
export function verifyToken(token: string): AuthUser | null {
  try {
    const payload = jwt.verify(token, env.jwtSecret, { algorithms: ["HS256"] });
    if (typeof payload === "string" || typeof payload.sub !== "string") return null;
    const role = payload.role;
    if (role !== "ADMIN" && role !== "MANAGER" && role !== "TENANT") return null;
    return { id: payload.sub, role };
  } catch {
    return null;
  }
}
