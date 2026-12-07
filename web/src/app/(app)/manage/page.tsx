"use client";

// Accueil de l'espace de gestion (ADMIN, MANAGER) : bienvenue et raccourcis vers les sections
// (aucun appel à l'API ici). Action principale mise en avant : traiter les demandes.

import { useAuth } from "@/lib/auth";
import { PageTitle, ShortcutCard } from "@/components/ui";

export default function Page() {
  const { user } = useAuth();
  const firstName = user.full_name.split(" ")[0];
  return (
    <main className="p-8">
      <PageTitle>Bonjour {firstName}</PageTitle>
      <p className="mt-1 text-slate-500">
        {user.role === "ADMIN" ? "Votre parc en un coup d'œil." : "Les biens qui vous sont confiés."}
      </p>
      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <ShortcutCard
          href="/manage/tickets"
          title="Demandes"
          description="Les demandes de maintenance, les plus urgentes en premier."
          highlight
        />
        <ShortcutCard href="/manage/rents" title="Loyers" description="Retards, paiements reçus, loyer du mois." />
        <ShortcutCard href="/manage/leases" title="Baux" description="Baux en cours, à activer ou terminés." />
        <ShortcutCard href="/manage/properties" title="Biens" description="Biens et logements." />
      </div>
    </main>
  );
}
