import "server-only";
import type { NextRequest } from "next/server";

/** Protection CSRF des routes JSON : refuse une origine différente de l'hôte. */
export function sameOrigin(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.get("host");
  } catch {
    return false;
  }
}
