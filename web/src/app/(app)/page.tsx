"use client";

// Accueil provisoire (après connexion). Le tableau de bord d'Anas remplacera ce contenu.

import { useAuth } from "@/lib/auth";

export default function Home() {
  const { user } = useAuth();
  return (
    <main className="p-8">
      <h1 className="text-2xl font-bold">Bonjour {user.fullName}</h1>
      <p className="mt-2 text-gray-600">
        Connecté en tant que {user.email} (rôle {user.role}).
      </p>
    </main>
  );
}
