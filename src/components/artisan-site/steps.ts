/** Étapes du défilement : ce que montre la maison en face de chaque texte. */
export type Part = "murs" | "charpente" | "toit" | "fenetres" | "eau" | "electricite" | "jardin";
export type Progress = { murs: number; enduit: number; bardage: number; fenetres: number; charpente: number; toit: number; sol: number; pieces: number; eau: number; electricite: number; solaire: number; jardin: number; arbres: number; coupe: number };
/** az, el, dist : place de la caméra. side : -1 maison à gauche, 1 à droite. down : décalage sur téléphone. lift : toit soulevé. */
export type Pose = { az: number; el: number; dist: number; at: [number, number, number]; side: number; down: number; lift: number; night: number; p: Progress };

const full: Progress = { murs: 1, enduit: 1, bardage: 1, fenetres: 1, charpente: 1, toit: 1, sol: 1, pieces: 1, eau: 1, electricite: 0, solaire: 0, jardin: 1, arbres: 1, coupe: 0 };
const none: Progress = { murs: 0, enduit: 0, bardage: 0, fenetres: 0, charpente: 0, toit: 0, sol: 0, pieces: 0, eau: 0, electricite: 0, solaire: 0, jardin: 0, arbres: 1, coupe: 0 };
const open: Progress = { ...full, pieces: 0.5, coupe: 1, fenetres: 0, charpente: 0, toit: 0 };
const base = { side: 1, down: 0.16, lift: 0, night: 0 };

export const POSES = {
  accueil: { ...base, az: 32, el: 17, dist: 45, at: [1.2, 2, 0], p: full },
  chantierVide: { ...base, az: 32, el: 24, dist: 45, at: [1.2, 1.4, 0], p: none },
  fondations: { ...base, az: 52, el: 36, dist: 38, at: [1.6, 0.6, 0], p: { ...none, murs: 0.13 } },
  murs: { ...base, az: 28, el: 26, dist: 38, at: [1.6, 1.6, 0], p: { ...none, murs: 1 } },
  charpente: { ...base, az: 8, el: 24, dist: 36, at: [1.2, 2.9, 0], p: { ...none, murs: 1, sol: 1, charpente: 1 } },
  toit: { ...base, az: -24, el: 27, dist: 36, at: [1, 2.9, 0], p: { ...none, murs: 1, sol: 1, enduit: 1, bardage: 1, charpente: 1, toit: 0.6, fenetres: 1 } },
  eau: { ...base, az: 22, el: 47, dist: 36, at: [1.6, 0.6, 0], lift: 0, p: open },
  electricite: { ...base, az: -18, el: 40, dist: 36, at: [1.6, 0.8, 0], night: 0.55, p: { ...open, electricite: 1, eau: 0 } },
  solaire: { ...base, az: 20, el: 32, dist: 27, at: [1.6, 3.6, 0], p: { ...full, solaire: 1 } },
  eclate: { ...base, az: 38, el: 15, dist: 58, at: [1.2, 5.4, 0], lift: 1, p: { ...full, electricite: 1 } },
  exterieur: { ...base, az: 50, el: 20, dist: 34, at: [3.4, 1.4, 1.2], p: full },
  nuit: { ...base, az: 24, el: 11, dist: 40, at: [1.8, 2, 0], night: 1, p: { ...full, solaire: 0 } },
  devis: { ...base, az: 30, el: 21, dist: 48, at: [1.2, 2, 0], down: 0.27, p: { ...full, solaire: 0 } },
} satisfies Record<string, Pose>;
export type PoseKey = keyof typeof POSES;

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export function blend(a: Pose, b: Pose, t: number): Pose {
  if (t <= 0) return a;
  const p = {} as Progress;
  for (const k of Object.keys(a.p) as (keyof Progress)[]) p[k] = mix(a.p[k], b.p[k], t);
  return { az: mix(a.az, b.az, t), el: mix(a.el, b.el, t), dist: mix(a.dist, b.dist, t), at: [0, 1, 2].map((i) => mix(a.at[i], b.at[i], t)) as Pose["at"], side: mix(a.side, b.side, t), down: mix(a.down, b.down, t), lift: mix(a.lift, b.lift, t), night: mix(a.night, b.night, t), p };
}
