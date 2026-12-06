"use client";

// Accueil provisoire du portail locataire (bail, loyers, tickets à venir).

import { useAuth } from "@/lib/auth";

export default function Page() {
  const { user } = useAuth();
  return (
    <main className="p-8">
      <h1 className="text-2xl font-bold">Mon espace locataire</h1>
      <p className="mt-2 text-gray-600">
        Bonjour {user.full_name}, connecté en tant que {user.email} (rôle {user.role}).
      </p>
    </main>
  );
}
