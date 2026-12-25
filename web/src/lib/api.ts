// Appels à l'API Express depuis le navigateur.
// Le front n'appelle que l'API (jamais Flask). Le JWT voyage dans l'en-tête Authorization.

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

export type Role = "ADMIN" | "MANAGER" | "TENANT";

export interface User {
  id: string;
  email: string;
  full_name: string;
  role: Role;
}

// ----- Jeton -----
// Décision n° 2 (3 décembre) : un seul JWT de 8 h, stocké côté front, sans refresh token.
// Stocké dans sessionStorage (choix B, 6 décembre) : effacé à la fermeture de l'onglet, et chaque onglet
// a sa propre session (on peut montrer admin et locataire côte à côte). Toujours passer par ces 3 fonctions.
const TOKEN_KEY = "rentwise_token";

export function getToken(): string | null {
  return sessionStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string): void {
  sessionStorage.setItem(TOKEN_KEY, token);
}

export function clearToken(): void {
  sessionStorage.removeItem(TOKEN_KEY);
}

// ----- Erreurs -----
// L'API répond { "error": { "code": "...", "message": "..." } } : on garde les deux.
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

// ----- apiFetch -----
// fetch vers l'API avec le jeton ajouté, le JSON lu, et les erreurs transformées en ApiError.
// Exemple : const { properties } = await apiFetch<{ properties: Property[] }>("/api/properties");
//           await apiFetch("/api/properties", { method: "POST", body: { name: "Résidence A" } });
// 401 (jeton absent, expiré ou compte désactivé) : on oublie le jeton et on renvoie vers /login.
export async function apiFetch<T = unknown>(
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (options.body !== undefined) headers["Content-Type"] = "application/json";

  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: options.method ?? "GET",
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError(0, "NETWORK_ERROR", "API injoignable, réessayez dans un instant");
  }

  // 204 No Content : rien à lire.
  const data = res.status === 204 ? null : await res.json().catch(() => null);

  if (!res.ok) {
    const code = data?.error?.code ?? "UNKNOWN_ERROR";
    const message = data?.error?.message ?? `Erreur ${res.status}`;
    // Sur /login, un 401 veut dire « mauvais mot de passe » : on laisse la page l'afficher.
    if (res.status === 401 && path !== "/api/auth/login") {
      clearToken();
      // Rechargement complet voulu (hors composant React, pas de router ici) : on repart d'un état vide.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.href = "/login";
    }
    throw new ApiError(res.status, code, message);
  }
  return data as T;
}

// ----- Connexion / déconnexion -----
export async function login(email: string, password: string): Promise<User> {
  const { token, user } = await apiFetch<{ token: string; user: User }>("/api/auth/login", {
    method: "POST",
    body: { email, password },
  });
  setToken(token);
  return user;
}

// Bouton « Tester la démo » : l'API ouvre le compte de démo du rôle choisi, sans mot de passe.
// Refusé (404) si la démo n'est pas activée sur l'API (variable DEMO_LOGIN).
export async function loginDemo(role: Role): Promise<User> {
  const { token, user } = await apiFetch<{ token: string; user: User }>("/api/auth/demo", {
    method: "POST",
    body: { role },
  });
  setToken(token);
  return user;
}

// Pas de route logout côté API : le JWT reste valide jusqu'à son expiration (8 h),
// le front l'oublie simplement.
export function logout(): void {
  clearToken();
  // Rechargement complet voulu : aucune donnée de l'utilisateur précédent ne reste en mémoire.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.href = "/login";
}
