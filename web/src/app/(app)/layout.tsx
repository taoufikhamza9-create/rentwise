"use client";

// Toutes les pages sous app/(app)/ demandent d'être connecté.
// Le dossier « (app) » n'apparaît pas dans l'URL : (app)/page.tsx répond sur « / ».

import { Suspense, type ReactNode } from "react";
import { AuthGuard } from "@/lib/auth";
import { AppShell } from "@/components/AppShell";
import { ToastProvider } from "@/components/Toast";

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <AuthGuard>
      <ToastProvider>
        <AppShell>
          {/* Suspense : demandé par useSearchParams (filtres dans l'URL, voir useQueryParam). */}
          <Suspense>{children}</Suspense>
        </AppShell>
      </ToastProvider>
    </AuthGuard>
  );
}
