"use client";

// Accueil provisoire de l'espace de gestion. Le tableau de bord d'Anas remplacera ce contenu.

import { useAuth } from "@/lib/auth";

export default function Page() {
  const { user } = useAuth();
  return (
    <main className="p-8">
      <h1 className="text-2xl font-bold">Espace de gestion</h1>
      <p className="mt-2 text-gray-600">
        Bonjour {user.full_name}, connecté en tant que {user.email} (rôle {user.role}).
      </p>
    </main>
  );
}
