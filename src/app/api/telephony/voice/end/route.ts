import { sayAndHangup } from "@/server/integrations/phone";

/** Suite de l'appel quand l'agent vocal s'arrête (temps écoulé, silence, panne). Aucune donnée lue ni écrite. */
export const POST = async () => sayAndHangup("Merci de votre appel. Nous vous rappelons au plus vite. Au revoir.");
export const GET = POST;
