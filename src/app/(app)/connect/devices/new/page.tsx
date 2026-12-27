import { connectPage } from "@/server/lib/connect-page";
import { deviceChoices } from "@/server/lib/device-choices";
import { DeviceForm } from "@/components/device-form";
import { Card, LinkButton, PageHeader } from "@/components/ui";

export const metadata = { title: "Ajouter un appareil" };

export default async function NewDevicePage() {
  const { ctx } = await connectPage("devices.write");
  return (
    <>
      <PageHeader title="Ajouter un appareil" subtitle="Quelle que soit sa marque. La liaison se fait à l'étape suivante." actions={<LinkButton href="/connect/devices">Mes appareils</LinkButton>} />
      <Card className="max-w-3xl"><DeviceForm {...await deviceChoices(ctx)} /></Card>
    </>
  );
}
