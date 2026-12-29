"use client";

// Espace de gestion : toutes les pages sous /manage sont réservées à ADMIN et MANAGER.
// Le menu est dans components/AppShell.tsx.

import type { ReactNode } from "react";
import { RequireRole } from "@/lib/auth";

export default function ManageLayout({ children }: { children: ReactNode }) {
  return <RequireRole roles={["ADMIN", "MANAGER"]}>{children}</RequireRole>;
}
