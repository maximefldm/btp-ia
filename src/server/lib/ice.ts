import "server-only";

/**
 * Serveurs qui aident deux téléphones à se joindre directement.
 * - Le premier (gratuit, sans compte) donne à chaque téléphone son adresse visible : suffisant sur beaucoup de réseaux.
 * - Le relais (Cloudflare TURN) prend le passage quand l'opérateur bloque la liaison directe, fréquent en 4G et 5G.
 *   Il ne voit que des paquets chiffrés. Clés : CLOUDFLARE_TURN_KEY_ID et CLOUDFLARE_TURN_API_TOKEN.
 */
export interface IceServer { urls: string[]; username?: string; credential?: string }

const PUBLIC: IceServer[] = [{ urls: ["stun:stun.cloudflare.com:3478"] }];
export const relayConfigured = () => !!(process.env.CLOUDFLARE_TURN_KEY_ID && process.env.CLOUDFLARE_TURN_API_TOKEN);

/** Accès au relais valables 4 heures, créés pour un seul appel. Relais en panne : l'appel tente la liaison directe. */
export async function iceServers(): Promise<IceServer[]> {
  if (!relayConfigured()) return PUBLIC;
  try {
    const res = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(process.env.CLOUDFLARE_TURN_KEY_ID!)}/credentials/generate-ice-servers`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.CLOUDFLARE_TURN_API_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ ttl: 4 * 3600 }),
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) throw new Error(`réponse ${res.status}`);
    const { iceServers: list } = (await res.json()) as { iceServers: IceServer[] | IceServer };
    // Le port 53 est refusé par les navigateurs et ralentit la recherche.
    const servers = [list].flat().map((s) => ({ ...s, urls: [s.urls].flat().filter((u) => !/:53(\?|$)/.test(u)) })).filter((s) => s.urls.length);
    return servers.length ? servers : PUBLIC;
  } catch (e) {
    console.error("[appels] relais", (e as Error).message);
    return PUBLIC;
  }
}
