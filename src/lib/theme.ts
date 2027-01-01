/** Mode sombre par défaut, mode clair au choix de chaque personne. Le cookie évite un flash à l'ouverture ; la préférence du compte le remplit à la connexion. */
export type Theme = "dark" | "light";
export const THEME_COOKIE = "btp_theme";
export const asTheme = (v: unknown): Theme => (v === "light" ? "light" : "dark");
/** Couleur de la barre du téléphone, reprise du fond de page. */
export const THEME_COLOR: Record<Theme, string> = { dark: "#080c18", light: "#ebebef" };
