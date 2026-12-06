"use client";

// « / » renvoie chaque utilisateur vers l'espace de son rôle : /portal (TENANT) ou /manage (ADMIN, MANAGER).

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { homeFor, useAuth } from "@/lib/auth";

export default function Home() {
  const { user } = useAuth();
  const router = useRouter();

  useEffect(() => {
    router.replace(homeFor(user.role));
  }, [user.role, router]);

  return null;
}
