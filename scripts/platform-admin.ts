/**
 * Donne ou retire le rôle d'admin plateforme à un compte existant.
 * npm run platform:admin -- email@exemple.fr        (donner)
 * npm run platform:admin -- email@exemple.fr --revoke
 */
import "dotenv/config";
import { eq } from "drizzle-orm";
import { db } from "../src/server/db";
import { users } from "../src/server/db/schema";

async function main() {
  const email = process.argv[2]?.trim().toLowerCase();
  const revoke = process.argv.includes("--revoke");
  if (!email || !email.includes("@")) throw new Error("Usage : npm run platform:admin -- email [--revoke]");
  const [u] = await db.update(users).set({ isPlatformAdmin: !revoke }).where(eq(users.email, email)).returning({ id: users.id });
  if (!u) throw new Error("Aucun compte avec cet email. La personne doit d'abord s'inscrire.");
  console.log(revoke ? "Rôle retiré." : "Rôle d'admin plateforme accordé. La 2FA sera exigée à la prochaine visite de /admin.");
  process.exit(0);
}
main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
