import { redirect } from "next/navigation";
import { nativeApp } from "@/server/lib/native";
import { getSession } from "@/server/auth/session";
import { SignupGuide } from "@/components/signup-guide";

export const metadata = { title: "Bienvenue" };

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ nouveau?: string }> }) {
  if (await getSession()) redirect("/");
  return <SignupGuide fresh={(await searchParams).nouveau === "1"} native={await nativeApp()} />;
}
