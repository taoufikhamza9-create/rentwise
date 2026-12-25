"use client";

// Accueil du portail locataire : bienvenue et raccourcis vers les sections (aucun appel à l'API ici).
// Action principale mise en avant : signaler un problème.

import { useAuth } from "@/lib/auth";
import { PageTitle, ShortcutCard } from "@/components/ui";

export default function Page() {
  const { user } = useAuth();
  const firstName = user.full_name.split(" ")[0];
  return (
    <main className="p-4 sm:p-8">
      <PageTitle>Bonjour {firstName}</PageTitle>
      <p className="mt-1 text-slate-500">Que souhaitez-vous faire ?</p>
      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <ShortcutCard
          href="/portal/tickets"
          title="Signaler un problème"
          description="Fuite, panne, serrure… Vous recevez tout de suite les premières vérifications à faire."
          highlight
        />
        <ShortcutCard href="/portal/tickets" title="Mes demandes" description="Suivre vos demandes, la visite prévue et les messages du gestionnaire." />
        <ShortcutCard href="/portal/rents" title="Mes loyers" description="Ce qui reste à payer et l'historique de vos paiements." />
        <ShortcutCard href="/portal/lease" title="Mon bail" description="Votre logement, les dates du bail et le loyer mensuel." />
      </div>
    </main>
  );
}
