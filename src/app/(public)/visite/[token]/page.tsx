import { headers } from "next/headers";
import { RENDERS } from "@/lib/renders";
import { RenderPlayer } from "@/components/render-player";
import { clientIp } from "@/server/lib/limits";
import { rateLimit } from "@/server/lib/rate-limit";
import { openSharedRender } from "@/server/services/renders";

export const metadata = { title: "Votre projet", robots: { index: false, follow: false }, referrer: "no-referrer" as const };

/** Image, visite 360° ou film envoyé au client : page personnelle, sans compte. */
export default async function SharedRenderPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const allowed = await rateLimit(`visite-page:${clientIp(await headers())}`, 60, 60_000);
  const r = allowed ? await openSharedRender(token) : null;
  if (!r) return <main className="mx-auto max-w-md px-4 py-16 text-center text-sm">{allowed ? "Ce lien n'est plus valide. Demandez-en un nouveau à l'entreprise." : "Trop de demandes, patientez une minute."}</main>;
  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-6">
      <header className="mb-4">
        <p className="text-sm text-muted">{r.company}</p>
        <h1 className="mt-1 text-2xl font-semibold">{RENDERS[r.kind].label}</h1>
      </header>
      <RenderPlayer kind={r.kind} files={r.files} stops={r.stops} base={`/api/visite/${token}`} />
    </main>
  );
}
