"use client";

// Portail du locataire : toutes les pages sous /portal sont réservées au rôle TENANT.
// Le bandeau d'urgence est en haut de chaque page du portail. Le menu est dans components/AppShell.tsx.

import type { ReactNode } from "react";
import { RequireRole } from "@/lib/auth";
import { EmergencyBanner } from "@/components/EmergencyBanner";

export default function PortalLayout({ children }: { children: ReactNode }) {
  return (
    <RequireRole roles={["TENANT"]}>
      <EmergencyBanner />
      {children}
    </RequireRole>
  );
}
