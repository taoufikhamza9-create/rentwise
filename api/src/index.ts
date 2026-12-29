import { app } from "./app";
import { env } from "./env";

// Lancement en local (port 4000) ou sur un hébergeur classique qui fournit PORT.
// Sur Vercel, ce fichier ne sert pas : Vercel charge directement app.ts.
app.listen(env.port, () => {
  console.log(`API RentWise sur le port ${env.port}`);
});
