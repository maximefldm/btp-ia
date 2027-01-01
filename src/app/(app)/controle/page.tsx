import { redirect } from "next/navigation";

/** Ancienne adresse : la page « À surveiller » réunit le contrôle et les risques. */
export default async function OldControl({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams;
  redirect(`/a-surveiller?vue=${tab === "ecarts" ? "avancement" : tab === "regles" ? "traites" : "documents"}`);
}
