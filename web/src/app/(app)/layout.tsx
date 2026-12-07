"use client";

// Toutes les pages sous app/(app)/ demandent d'être connecté.
// Le dossier « (app) » n'apparaît pas dans l'URL : (app)/page.tsx répond sur « / ».

import type { ReactNode } from "react";
import { AuthGuard, useAuth } from "@/lib/auth";
import { NotificationBell } from "@/components/Notifications";

const ROLE_LABELS = { ADMIN: "Bailleur", MANAGER: "Gestionnaire", TENANT: "Locataire" } as const;

function Header() {
  const { user, logout } = useAuth();
  return (
    <header className="flex items-center justify-between border-b px-8 py-4">
      <span className="text-lg font-bold">RentWise</span>
      <div className="flex items-center gap-4 text-sm">
        <span>
          {user.full_name} · {ROLE_LABELS[user.role]}
        </span>
        <NotificationBell />
        <button type="button" onClick={logout} className="rounded border px-3 py-1 hover:bg-gray-100">
          Se déconnecter
        </button>
      </div>
    </header>
  );
}

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <AuthGuard>
      <Header />
      {children}
    </AuthGuard>
  );
}
