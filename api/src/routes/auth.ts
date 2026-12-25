import { Router } from "express";
import bcrypt from "bcryptjs";
import { pool } from "../db";
import { env } from "../env";
import { signToken, type Role } from "../auth/jwt";
import { requireAuth } from "../auth/requireAuth";

export const authRouter = Router();

interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  full_name: string;
  role: Role;
  is_active: boolean;
}

// Hash d'un mot de passe quelconque : quand l'e-mail n'existe pas, on fait quand même
// un bcrypt.compare, pour que la réponse prenne le même temps (on ne révèle pas
// quels e-mails ont un compte).
const DUMMY_HASH = bcrypt.hashSync("dummy-password-for-timing", 10);

const INVALID = {
  error: { code: "INVALID_CREDENTIALS", message: "E-mail ou mot de passe incorrect" },
};

// POST /api/auth/login  { email, password }  ->  { token, user }
authRouter.post("/api/auth/login", async (req, res) => {
  const { email, password } = req.body ?? {};
  if (typeof email !== "string" || typeof password !== "string" || !email || !password) {
    res.status(400).json({
      error: { code: "VALIDATION_ERROR", message: "email et password sont obligatoires" },
    });
    return;
  }

  const { rows } = await pool.query<UserRow>(
    "SELECT id, email, password_hash, full_name, role, is_active FROM users WHERE email = $1",
    [email.trim().toLowerCase()],
  );
  const user = rows[0];
  const passwordOk = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH);

  // Même réponse pour : e-mail inconnu, mauvais mot de passe, compte désactivé.
  if (!user || !passwordOk || !user.is_active) {
    res.status(401).json(INVALID);
    return;
  }

  res.json({
    token: signToken({ id: user.id, role: user.role }),
    user: { id: user.id, email: user.email, full_name: user.full_name, role: user.role },
  });
});

// Comptes ouverts par le bouton « Tester la démo » : un par rôle, créés par npm run db:seed.
// Liste fixe : la route ne peut jamais ouvrir un autre compte, quel que soit le corps de la requête.
const DEMO_EMAILS: Record<Role, string> = {
  ADMIN: "admin@example.com",
  MANAGER: "manager@example.com",
  TENANT: "tenant@example.com",
};

// POST /api/auth/demo  { role }  ->  { token, user }  (même réponse que le login)
// Le visiteur choisit un rôle, jamais un e-mail ; aucun mot de passe n'est envoyé au navigateur.
authRouter.post("/api/auth/demo", async (req, res) => {
  if (!env.demoLogin) {
    res.status(404).json({
      error: { code: "DEMO_DISABLED", message: "La démo n'est pas activée sur ce serveur" },
    });
    return;
  }

  const role: unknown = req.body?.role;
  if (role !== "ADMIN" && role !== "MANAGER" && role !== "TENANT") {
    res.status(400).json({
      error: { code: "VALIDATION_ERROR", message: "role doit valoir ADMIN, MANAGER ou TENANT" },
    });
    return;
  }

  // Le rôle est aussi vérifié en base : si le compte a changé de rôle, il n'est pas ouvert.
  const { rows } = await pool.query<UserRow>(
    "SELECT id, email, full_name, role FROM users WHERE email = $1 AND role = $2 AND is_active",
    [DEMO_EMAILS[role], role],
  );
  const user = rows[0];
  if (!user) {
    res.status(404).json({
      error: { code: "DEMO_UNAVAILABLE", message: "Le compte de démo n'existe pas encore sur ce serveur" },
    });
    return;
  }

  res.json({
    token: signToken({ id: user.id, role: user.role }),
    user: { id: user.id, email: user.email, full_name: user.full_name, role: user.role },
  });
});

// GET /api/auth/me  ->  profil de l'utilisateur connecté
authRouter.get("/api/auth/me", requireAuth, async (req, res) => {
  const { rows } = await pool.query<UserRow>(
    "SELECT id, email, full_name, role, is_active FROM users WHERE id = $1",
    [req.user!.id],
  );
  const user = rows[0];
  // Compte supprimé ou désactivé depuis la connexion : le jeton ne sert plus.
  if (!user || !user.is_active) {
    res.status(401).json({
      error: { code: "UNAUTHENTICATED", message: "Compte introuvable ou désactivé" },
    });
    return;
  }
  res.json({ user: { id: user.id, email: user.email, full_name: user.full_name, role: user.role } });
});
