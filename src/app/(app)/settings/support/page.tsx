import { redirect } from "next/navigation";

/** Ancienne adresse, encore citée par d'anciennes notifications. */
export default function SupportPage() {
  redirect("/aide");
}
