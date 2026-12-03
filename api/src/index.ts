import { app } from "./app";
import { env } from "./env";

// Railway fournit PORT ; en local on prend 4000.
app.listen(env.port, () => {
  console.log(`API RentWise sur le port ${env.port}`);
});
