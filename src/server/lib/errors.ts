/** Erreur métier affichable à l'utilisateur (et renvoyée telle quelle à l'IA). */
export class AppError extends Error {
  constructor(
    message: string,
    public code: "not_found" | "forbidden" | "invalid" | "conflict" | "unauthenticated" | "limit" | "suspended" | "trial_ended" = "invalid",
  ) {
    super(message);
  }
}
export const notFound = (what: string) => new AppError(`${what} introuvable`, "not_found");
export const forbidden = (msg = "Action non autorisée") => new AppError(msg, "forbidden");
