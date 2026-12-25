"use client";

// Garde de connexion + utilisateur courant pour toutes les pages protégées.
// Placé dans app/(app)/layout.tsx : chaque page de ce groupe est protégée sans rien ajouter.
// Dans une page : const { user, logout } = useAuth();  puis user.role === "TENANT", etc.

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Logo, smallButtonClass } from "@/components/ui";
import { ApiError, apiFetch, getToken, logout, type Role, type User } from "./api";

const AuthContext = createContext<{ user: User; logout: () => void } | null>(null);

export function AuthGuard({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Chaque clic sur « Réessayer » augmente ce compteur, ce qui relance l'effet ci-dessous.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    // Pas de jeton : directement vers /login.
    if (!getToken()) {
      router.replace("/login");
      return;
    }
    // Jeton présent : /api/auth/me dit qui on est (et si le jeton est encore valide).
    // 401 : apiFetch oublie le jeton et renvoie vers /login.
    // Autre erreur (API injoignable, 500) : on l'affiche avec « Réessayer », sinon la page resterait
    // sur « Chargement… » pour toujours.
    apiFetch<{ user: User }>("/api/auth/me")
      .then(({ user }) => setUser(user))
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) return;
        setError(err instanceof ApiError ? err.message : "Erreur inattendue");
      });
  }, [router, attempt]);

  function retry() {
    setError(null);
    setAttempt((n) => n + 1);
  }

  if (error) {
    return (
      <Splash>
        <p role="alert" className="text-slate-700">
          {error}
        </p>
        <button type="button" onClick={retry} className={`${smallButtonClass} h-10 px-4`}>
          Réessayer
        </button>
      </Splash>
    );
  }

  if (!user) {
    return (
      <Splash>
        <p className="animate-pulse text-sm text-slate-500">Chargement…</p>
      </Splash>
    );
  }

  return <AuthContext.Provider value={{ user, logout }}>{children}</AuthContext.Provider>;
}

// Écran d'attente avant de savoir qui est connecté : le logo, au centre.
function Splash({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6 p-8 text-center">
      <Logo className="h-10" />
      {children}
    </div>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth doit être utilisé dans une page du groupe (app)");
  return ctx;
}

// Page d'accueil de chaque rôle : le locataire a son portail, le personnel son espace de gestion.
export function homeFor(role: Role): string {
  return role === "TENANT" ? "/portal" : "/manage";
}

// Réservé à certains rôles (dans le layout de /portal et de /manage).
// Un autre rôle est renvoyé vers son propre espace. Ce n'est que de l'affichage :
// l'API vérifie de toute façon le rôle (requireRole) et la propriété des données.
export function RequireRole({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { user } = useAuth();
  const router = useRouter();
  const allowed = roles.includes(user.role);

  useEffect(() => {
    if (!allowed) router.replace(homeFor(user.role));
  }, [allowed, user.role, router]);

  return allowed ? <>{children}</> : null;
}
