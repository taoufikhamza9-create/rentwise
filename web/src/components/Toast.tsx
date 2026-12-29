"use client";

// Message court qui confirme une action réussie (« Paiement enregistré »), puis disparaît.
// Les erreurs restent à côté du formulaire concerné : elles ne doivent pas disparaître.
// Dans une page : const toast = useToast();  puis toast("Bail activé.");

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { BrandCheck } from "./ui";

const ToastContext = createContext<(message: string) => void>(() => {});
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ id: number; message: string } | null>(null);
  const show = useCallback((message: string) => setToast({ id: Date.now(), message }), []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(timer);
  }, [toast]);

  return (
    <ToastContext.Provider value={show}>
      {children}
      {/* Zone toujours présente : un lecteur d'écran annonce le texte quand il change. */}
      <div role="status" className="pointer-events-none fixed inset-x-4 bottom-24 z-40 flex justify-center lg:bottom-8 lg:left-64">
        {toast && (
          <p
            key={toast.id}
            className="flex max-w-lg items-center gap-3 rounded-xl bg-night px-4 py-3 text-sm font-medium text-white shadow-xl motion-safe:animate-rise"
          >
            <BrandCheck className="h-4 w-5 text-mint" />
            {toast.message}
          </p>
        )}
      </div>
    </ToastContext.Provider>
  );
}
