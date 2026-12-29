"use client";

// Page de connexion en deux colonnes : présentation (LoginShowcase) et formulaire.
// Sous le formulaire, « Tester la démo » ouvre un compte de démo en un clic (POST /api/auth/demo) :
// le navigateur n'envoie qu'un rôle, aucun mot de passe n'est dans le code du front.

import { useEffect, useState, type SubmitEvent } from "react";
import { useRouter } from "next/navigation";
import { ApiError, getToken, login, loginDemo, type Role } from "@/lib/api";
import { ROLE_LABELS } from "@/lib/format";
import { LoginShowcase } from "@/components/LoginShowcase";
import { ErrorText, buttonClass, inputClass, smallButtonClass } from "@/components/ui";

const DEMO_ROLES: { role: Role; description: string }[] = [
  { role: "ADMIN", description: "Tout le parc : biens, baux, loyers et demandes." },
  { role: "MANAGER", description: "Les biens confiés : demandes à traiter, loyers à suivre." },
  { role: "TENANT", description: "Votre logement : signaler un problème, voir vos loyers." },
];

// text-base sur téléphone : en dessous de 16 px, iOS zoome sur le champ.
const fieldClass = `${inputClass} h-11 max-sm:text-base`;

type Action = "login" | "demo";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [demoRole, setDemoRole] = useState<Role>("ADMIN");
  // Une seule action à la fois ; l'erreur s'affiche à côté du bouton concerné.
  const [pending, setPending] = useState<Action | null>(null);
  const [error, setError] = useState<{ from: Action; message: string } | null>(null);

  // Déjà connecté : inutile de rester sur /login.
  useEffect(() => {
    if (getToken()) router.replace("/");
  }, [router]);

  async function run(from: Action, connect: () => Promise<unknown>) {
    setError(null);
    setPending(from);
    try {
      await connect();
      router.replace("/");
    } catch (err) {
      // Message de l'API (« E-mail ou mot de passe incorrect ») ou erreur réseau.
      setError({ from, message: err instanceof ApiError ? err.message : "Erreur inattendue" });
      setPending(null);
    }
  }

  function handleSubmit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    void run("login", () => login(email, password));
  }

  return (
    <div className="grid flex-1 grid-rows-[auto_1fr] bg-white lg:grid-cols-[1.15fr_1fr] lg:grid-rows-1">
      <LoginShowcase />

      <main className="flex flex-col items-center px-6 py-10 lg:justify-center sm:px-10">
        <div className="w-full max-w-sm">
          <h1 className="text-3xl font-semibold tracking-tight text-brand">Connexion</h1>
          <p className="mt-2 text-slate-600">Entrez dans votre espace RentWise.</p>

          <form onSubmit={handleSubmit} className="mt-8 space-y-5">
            <div>
              <label htmlFor="email" className="text-sm font-medium text-slate-700">
                E-mail
              </label>
              <input
                id="email"
                type="email"
                required
                autoComplete="email"
                placeholder="vous@exemple.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={`${fieldClass} mt-1.5`}
              />
            </div>

            <div>
              <label htmlFor="password" className="text-sm font-medium text-slate-700">
                Mot de passe
              </label>
              <div className="relative mt-1.5">
                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={`${fieldClass} pr-24`}
                />
                <button
                  type="button"
                  aria-controls="password"
                  aria-label={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}
                  onClick={() => setShowPassword((shown) => !shown)}
                  className="absolute inset-y-1 right-1 rounded-md px-3 text-sm font-medium text-primary-700 hover:bg-primary-50"
                >
                  {showPassword ? "Masquer" : "Afficher"}
                </button>
              </div>
            </div>

            <ErrorText message={error?.from === "login" ? error.message : null} />

            <button type="submit" disabled={pending !== null} className={`${buttonClass} h-11 w-full`}>
              {pending === "login" ? "Connexion…" : "Se connecter"}
            </button>
          </form>

          <section aria-labelledby="demo-title" className="mt-8 border-t border-slate-200 pt-6">
            <h2 id="demo-title" className="font-semibold text-slate-900">
              Pas de compte ? Testez la démo
            </h2>
            <p className="mt-1 text-sm text-slate-600">Choisissez un rôle et entrez, sans inscription.</p>

            <fieldset className="mt-4">
              <legend className="sr-only">Rôle à tester</legend>
              <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1">
                {DEMO_ROLES.map(({ role }) => (
                  <label
                    key={role}
                    className="cursor-pointer rounded-md px-2 py-2 text-center text-sm font-medium text-slate-600 hover:text-slate-900 has-checked:bg-white has-checked:text-primary-800 has-checked:shadow-sm has-focus-visible:outline-2 has-focus-visible:outline-primary-600"
                  >
                    <input
                      type="radio"
                      name="demo-role"
                      value={role}
                      checked={demoRole === role}
                      onChange={() => setDemoRole(role)}
                      className="sr-only"
                    />
                    {ROLE_LABELS[role]}
                  </label>
                ))}
              </div>
            </fieldset>
            <p aria-live="polite" className="mt-2 text-sm text-slate-600">
              {DEMO_ROLES.find((r) => r.role === demoRole)?.description}
            </p>

            <button
              type="button"
              disabled={pending !== null}
              onClick={() => void run("demo", () => loginDemo(demoRole))}
              className={`${smallButtonClass} mt-4 h-11 w-full`}
            >
              {pending === "demo" ? "Ouverture de la démo…" : "Tester la démo"}
            </button>
            <ErrorText message={error?.from === "demo" ? error.message : null} />
            <p className="mt-3 text-xs text-slate-500">Données fictives, partagées entre tous les visiteurs.</p>
          </section>
        </div>
      </main>
    </div>
  );
}
