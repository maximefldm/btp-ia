import "server-only";
import { hash, verify } from "@node-rs/argon2";

// Paramètres OWASP argon2id (19 MiB, 2 itérations).
const OPTS = { memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;
export const hashPassword = (p: string) => hash(p, OPTS);
export const verifyPassword = (h: string, p: string) => verify(h, p).catch(() => false);
