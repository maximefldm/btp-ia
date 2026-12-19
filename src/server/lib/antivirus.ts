import "server-only";
import net from "node:net";
import { AppError } from "./errors";

/**
 * Analyse antivirus des fichiers déposés, via le démon ClamAV (protocole INSTREAM).
 * CLAMAV_HOST / CLAMAV_PORT (3310) activent l'analyse. CLAMAV_REQUIRED=1 refuse les dépôts si ClamAV est injoignable
 * (recommandé en production) ; sinon l'analyse est ignorée quand le démon n'est pas configuré.
 */
export type ScanResult = { status: "clean" } | { status: "infected"; signature: string } | { status: "skipped" };

const CHUNK = 64 * 1024;

function instream(host: string, port: number, bytes: Uint8Array, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const sock = net.createConnection({ host, port });
    let reply = "";
    const fail = (e: Error) => {
      sock.destroy();
      reject(e);
    };
    sock.setTimeout(timeoutMs, () => fail(new Error("délai dépassé")));
    sock.on("error", fail);
    sock.on("data", (d) => (reply += d.toString("utf8")));
    sock.on("end", () => resolve(reply.replace(/\0/g, "").trim()));
    sock.on("connect", () => {
      sock.write("zINSTREAM\0");
      for (let i = 0; i < bytes.length; i += CHUNK) {
        const part = bytes.subarray(i, i + CHUNK);
        const len = Buffer.alloc(4);
        len.writeUInt32BE(part.length);
        sock.write(len);
        sock.write(part);
      }
      sock.write(Buffer.alloc(4)); // fin du flux
    });
  });
}

export async function scanBytes(bytes: Uint8Array): Promise<ScanResult> {
  const host = process.env.CLAMAV_HOST;
  const required = process.env.CLAMAV_REQUIRED === "1";
  if (!host) {
    if (required) throw new AppError("Analyse antivirus indisponible : dépôt refusé. Réessayez plus tard.", "limit");
    return { status: "skipped" };
  }
  let reply: string;
  try {
    reply = await instream(host, Number(process.env.CLAMAV_PORT) || 3310, bytes, 30_000);
  } catch (e) {
    console.error("[antivirus] ClamAV injoignable :", (e as Error).message);
    if (required) throw new AppError("Analyse antivirus indisponible : dépôt refusé. Réessayez plus tard.", "limit");
    return { status: "skipped" };
  }
  // Réponses : « stream: OK », « stream: <signature> FOUND », « INSTREAM size limit exceeded. ERROR »
  if (/:\s*OK$/.test(reply)) return { status: "clean" };
  const found = reply.match(/:\s*(.+)\s+FOUND$/);
  if (found) return { status: "infected", signature: found[1].slice(0, 200) };
  console.error("[antivirus] réponse inattendue :", reply.slice(0, 200));
  if (required) throw new AppError("Le fichier n'a pas pu être analysé : dépôt refusé", "invalid");
  return { status: "skipped" };
}
