import { redirect } from "next/navigation";

/** Ancienne adresse : la page « À surveiller » réunit le contrôle et les risques. */
export default async function OldRisks({ searchParams }: { searchParams: Promise<{ site?: string; rule?: string; tab?: string }> }) {
  const { site, rule, tab } = await searchParams;
  const q = new URLSearchParams({ vue: tab === "regles" ? "traites" : "risques", ...(site && { site }), ...(rule && { type: rule }) });
  redirect(`/a-surveiller?${q}`);
}
