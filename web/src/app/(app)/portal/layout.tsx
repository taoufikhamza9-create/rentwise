"use client";

// Portail du locataire : toutes les pages sous /portal sont réservées au rôle TENANT.

import type { ReactNode } from "react";
import { RequireRole } from "@/lib/auth";

export default function PortalLayout({ children }: { children: ReactNode }) {
  return <RequireRole roles={["TENANT"]}>{children}</RequireRole>;
}
