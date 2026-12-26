/** Images calculées sur un serveur, comme chez un architecte : la lumière suit les lois de la physique. */
export const RENDERS = {
  photo: { label: "Image réaliste", minutes: 5 },
  visit: { label: "Visite 360°", minutes: 15 },
  film: { label: "Film de visite", minutes: 45 },
} as const;
export type RenderKind = keyof typeof RENDERS;
/** Pièce d'une visite 360° et direction du premier regard, en radians. */
export interface RenderStop { name: string; yaw: number }
export interface RenderView { id: string; kind: RenderKind; status: string; stops: RenderStop[]; files: string[]; createdAt: Date | string }
