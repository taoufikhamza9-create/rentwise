"use client";

// Filtre gardé dans l'URL (?view=visit) : un lien peut ouvrir une liste déjà filtrée, et le retour arrière
// retrouve le filtre. Une valeur inconnue dans l'URL est remplacée par la valeur par défaut.
// useSearchParams demande une limite <Suspense> : elle est dans app/(app)/layout.tsx.

import { useSearchParams } from "next/navigation";

export function useQueryParam<T extends string>(name: string, allowed: readonly T[], fallback: T): [T, (value: T) => void] {
  const raw = useSearchParams().get(name);
  const value = allowed.find((v) => v === raw) ?? fallback;

  function setValue(next: T) {
    const query = new URLSearchParams(window.location.search);
    if (next === fallback) query.delete(name);
    else query.set(name, next);
    window.history.replaceState(null, "", query.size ? `?${query}` : window.location.pathname);
  }

  return [value, setValue];
}
