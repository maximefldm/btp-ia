import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { nativeApp } from "@/server/lib/native";
import { getSession } from "@/server/auth/session";
import { SignupGuide } from "@/components/signup-guide";

export const metadata = { title: "Bienvenue" };

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ nouveau?: string }> }) {
  // Compte créé à l'instant : Next.js refait cette page dans la réponse de l'action, et `useGo` ouvre la suite.
  if ((await getSession()) && !(await headers()).has("next-action")) redirect("/");
  return <SignupGuide fresh={(await searchParams).nouveau === "1"} native={await nativeApp()} />;
}
