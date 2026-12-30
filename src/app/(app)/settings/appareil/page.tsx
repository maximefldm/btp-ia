import { redirect } from "next/navigation";
import { disconnectOthersAction } from "@/app/_actions/devices";
import { ActionForm } from "@/components/action-form";
import { DevicePanel, PushEndpoint } from "@/components/device-panel";
import { Card, PageHeader } from "@/components/ui";
import { dateTimeFr } from "@/lib/format";
import { getSession, requireCtx } from "@/server/auth/session";
import { otherSessions } from "@/server/services/devices";

export const metadata = { title: "Cet appareil" };

export default async function DevicePage() {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  const others = await otherSessions(ctx, (await getSession())!.s.id);
  return (
    <>
      <PageHeader title="Cet appareil" subtitle="Ce qui reste utilisable sans réseau, et comment c'est protégé." />
      <div className="grid max-w-4xl gap-4 md:grid-cols-2">
        <DevicePanel owner={`${ctx.userId}:${ctx.companyId}`} />
        <Card title="Mes autres appareils">
          {others.length ? (
            <>
              <ul className="mb-3 divide-y divide-line text-sm">{others.slice(0, 8).map((o) => <li key={o.id} className="py-2">{o.name}<span className="block text-xs text-muted">Connecté le {dateTimeFr(o.at)}</span></li>)}</ul>
              <ActionForm action={disconnectOthersAction} submit="Tous les déconnecter" variant="danger"><PushEndpoint /></ActionForm>
              <p className="mt-2 text-xs text-muted">En cas de perte ou de vol. Ce qu&apos;ils gardaient s&apos;efface dès qu&apos;ils ont du réseau, au plus tard après 7 jours.</p>
            </>
          ) : <p className="text-sm text-muted">Vous n&apos;êtes connecté sur aucun autre appareil.</p>}
        </Card>
      </div>
    </>
  );
}
