"use client";

// Charge une route GET de l'API pour une page : { data, error, reload }.
// reload() relance la requête (après une création ou une action, par exemple).

import { useCallback, useEffect, useState } from "react";
import { ApiError, apiFetch } from "./api";

export function useApi<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!path) return;
    let cancelled = false; // la page a changé entre-temps : on ignore l'ancienne réponse
    apiFetch<T>(path)
      .then((result) => {
        if (cancelled) return;
        setData(result);
        setError(null);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof ApiError ? err.message : "Erreur inattendue");
      });
    return () => {
      cancelled = true;
    };
  }, [path, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { data, error, reload };
}

// Message d'erreur à afficher pour une action (création, activation…).
export function errorMessage(err: unknown): string {
  return err instanceof ApiError ? err.message : "Erreur inattendue";
}
