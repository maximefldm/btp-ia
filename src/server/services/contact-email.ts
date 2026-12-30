import "server-only";
import { cache } from "react";
import { eq } from "drizzle-orm";
import { withSystem } from "../db";
import { connectSettings } from "../db/schema";
import type { PlatformAdmin } from "../auth/session";
import { publisher } from "@/lib/publisher";
import { audit } from "./platform";
import { parse, zEmail } from "./_base";

/** Adresse publique de l'équipe BTP IA, réglée dans Administration > Support (D-068). Rien n'est affiché tant qu'elle manque. */
const saved = cache(async () => (await withSystem((tx) => tx.select({ email: connectSettings.contactEmail }).from(connectSettings).where(eq(connectSettings.id, "support"))))[0]?.email ?? null);

export const contactEmail = async () => (await saved()) ?? publisher().email;

export const contactSettings = async () => ({ saved: await saved(), shown: await contactEmail(), canSend: !!process.env.EMAIL_PROVIDER });

export async function saveContactEmail(admin: PlatformAdmin, raw: string | null) {
  const email = raw?.trim() ? parse(zEmail, raw) : null;
  await withSystem(async (tx) => {
    const values = { contactEmail: email, updatedAt: new Date() };
    await tx.insert(connectSettings).values({ id: "support", ...values }).onConflictDoUpdate({ target: connectSettings.id, set: values });
    await audit(tx, admin, null, "platform.contact_email", { email });
  });
  return email;
}
