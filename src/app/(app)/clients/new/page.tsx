import { requireCtx } from "@/server/auth/session";
import { requirePage } from "@/server/lib/page";
import { ActionForm } from "@/components/action-form";
import { Card, PageHeader } from "@/components/ui";
import { ClientFields } from "@/components/client-fields";
import { createClientAction } from "@/app/_actions/core";

export const metadata = { title: "Nouveau client" };

export default async function NewClient() {
  requirePage(await requireCtx(), "clients.write");
  return (
    <>
      <PageHeader title="Nouveau client" />
      <Card className="max-w-3xl">
        <ActionForm action={createClientAction} submit="Créer">
          <ClientFields />
        </ActionForm>
      </Card>
    </>
  );
}
