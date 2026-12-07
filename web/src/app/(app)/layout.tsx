"use client";

// Toutes les pages sous app/(app)/ demandent d'être connecté.
// Le dossier « (app) » n'apparaît pas dans l'URL : (app)/page.tsx répond sur « / ».

import type { ReactNode } from "react";
import Link from "next/link";
import { AuthGuard, useAuth } from "@/lib/auth";
import { NotificationBell } from "@/components/Notifications";
import { Logo, smallButtonClass } from "@/components/ui";

const ROLE_LABELS = { ADMIN: "Bailleur", MANAGER: "Gestionnaire", TENANT: "Locataire" } as const;

// « Amina El Idrissi » → « AE » : pastille de l'utilisateur dans l'en-tête.
function initials(fullName: string): string {
  return fullName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join("");
}

function Header() {
  const { user, logout } = useAuth();
  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-8 py-3">
        <Link href="/" aria-label="Accueil">
          <Logo />
        </Link>
        <div className="flex items-center gap-3 text-sm">
          <NotificationBell />
          <div className="hidden items-center gap-2 sm:flex">
            <span className="grid h-8 w-8 place-items-center rounded-full bg-slate-100 text-xs font-semibold text-slate-600">
              {initials(user.full_name)}
            </span>
            <span className="leading-tight">
              <span className="block font-medium text-slate-900">{user.full_name}</span>
              <span className="block text-xs text-slate-500">{ROLE_LABELS[user.role]}</span>
            </span>
          </div>
          <button type="button" onClick={logout} className={smallButtonClass}>
            Se déconnecter
          </button>
        </div>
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
