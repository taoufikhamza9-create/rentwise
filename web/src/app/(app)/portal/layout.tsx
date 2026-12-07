"use client";

// Portail du locataire : toutes les pages sous /portal sont réservées au rôle TENANT.
// Le bandeau d'urgence est en haut de chaque page du portail.

import type { ReactNode } from "react";
import { RequireRole } from "@/lib/auth";
import { EmergencyBanner } from "@/components/EmergencyBanner";
import { SubNav } from "@/components/SubNav";

const LINKS = [
  { href: "/portal", label: "Accueil" },
  { href: "/portal/tickets", label: "Mes demandes" },
  { href: "/portal/lease", label: "Mon bail" },
  { href: "/portal/rents", label: "Mes loyers" },
];

export default function PortalLayout({ children }: { children: ReactNode }) {
  return (
    <RequireRole roles={["TENANT"]}>
      <EmergencyBanner />
      <SubNav links={LINKS} />
      <div className="mx-auto w-full max-w-6xl">{children}</div>
    </RequireRole>
  );
}
