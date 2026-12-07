"use client";

// Espace de gestion : toutes les pages sous /manage sont réservées à ADMIN et MANAGER.

import type { ReactNode } from "react";
import { RequireRole } from "@/lib/auth";
import { SubNav } from "@/components/SubNav";

const LINKS = [
  { href: "/manage", label: "Accueil" },
  { href: "/manage/tickets", label: "Demandes" },
  { href: "/manage/properties", label: "Biens" },
  { href: "/manage/leases", label: "Baux" },
  { href: "/manage/rents", label: "Loyers" },
];

export default function ManageLayout({ children }: { children: ReactNode }) {
  return (
    <RequireRole roles={["ADMIN", "MANAGER"]}>
      <SubNav links={LINKS} />
      <div className="mx-auto w-full max-w-6xl">{children}</div>
    </RequireRole>
  );
}
