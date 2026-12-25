"use client";

// Une action de l'utilisateur (formulaire, bouton) : bouton bloqué pendant l'appel, message d'erreur, puis suite.
// Exemple : const { busy, error, run } = useAction();
//           run(() => apiFetch("/api/properties", { method: "POST", body }), () => { onSaved(); onClose(); });

import { useState } from "react";
import { errorMessage } from "./useApi";

export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run<T>(action: () => Promise<T>, onSuccess?: (result: T) => void): Promise<void> {
    setError(null);
    setBusy(true);
    try {
      const result = await action();
      onSuccess?.(result);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return { busy, error, run };
}
