"use client";

// Garde de connexion + utilisateur courant pour toutes les pages protégées.
// Placé dans app/(app)/layout.tsx : chaque page de ce groupe est protégée sans rien ajouter.
// Dans une page : const { user, logout } = useAuth();  puis user.role === "TENANT", etc.

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { apiFetch, getToken, logout, type User } from "./api";

const AuthContext = createContext<{ user: User; logout: () => void } | null>(null);

export function AuthGuard({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);

  useEffect(() => {
    // Pas de jeton : directement vers /login.
    if (!getToken()) {
      router.replace("/login");
      return;
    }
    // Jeton présent : /api/auth/me dit qui on est (et si le jeton est encore valide).
    // Si 401, apiFetch oublie le jeton et renvoie vers /login.
    apiFetch<{ user: User }>("/api/auth/me")
      .then(({ user }) => setUser(user))
      .catch(() => {});
  }, [router]);

  if (!user) {
    return <p className="p-8 text-gray-500">Chargement…</p>;
  }

  return <AuthContext.Provider value={{ user, logout }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth doit être utilisé dans une page du groupe (app)");
  return ctx;
}
