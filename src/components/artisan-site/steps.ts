/** Étapes du défilement : ce que montre la maison en face de chaque texte. */
export type Part = "murs" | "charpente" | "toit" | "fenetres" | "eau" | "electricite" | "jardin";
export type Progress = { murs: number; enduit: number; bardage: number; fenetres: number; charpente: number; toit: number; sol: number; pieces: number; eau: number; electricite: number; solaire: number; jardin: number; arbres: number; coupe: number; /** Toit usé, ardoises parties. */ usure: number; echafaudage: number; /** Eau répandue au sol. */ fuite: number; /** Radiateurs chauds. */ chaud: number };
/** az, el, dist : place de la caméra. side : -1 maison à gauche, 1 à droite. down : décalage sur téléphone. lift : toit soulevé. */
export type Pose = { az: number; el: number; dist: number; at: [number, number, number]; side: number; down: number; lift: number; night: number; rain: number; /** Maison sans courant : les lampes suivent les câbles. */ dark?: boolean; p: Progress };

const full: Progress = { murs: 1, enduit: 1, bardage: 1, fenetres: 1, charpente: 1, toit: 1, sol: 1, pieces: 1, eau: 1, electricite: 0, solaire: 0, jardin: 1, arbres: 1, coupe: 0, usure: 0, echafaudage: 0, fuite: 0, chaud: 0 };
const none: Progress = { murs: 0, enduit: 0, bardage: 0, fenetres: 0, charpente: 0, toit: 0, sol: 0, pieces: 0, eau: 0, electricite: 0, solaire: 0, jardin: 0, arbres: 1, coupe: 0, usure: 0, echafaudage: 0, fuite: 0, chaud: 0 };
const open: Progress = { ...full, pieces: 0.5, coupe: 1, fenetres: 0, charpente: 0, toit: 0 };
const base = { side: 1, down: 0.12, lift: 0, night: 0, rain: 0 };
const roofing: Progress = { ...none, murs: 1, sol: 1, enduit: 1, bardage: 1, fenetres: 1, charpente: 1, echafaudage: 1 };

export const POSES = {
  accueil: { ...base, az: 34, el: 1.5, dist: 26, at: [1.7, 2.8, 0], p: full },
  chantierVide: { ...base, az: 52, el: 14, dist: 32, at: [1.2, 1.6, 0], p: none },
  fuite: { ...base, az: 20, el: 9, dist: 18, at: [2.2, 4, 1.2], rain: 1, p: { ...full, usure: 1 } },
  fondations: { ...base, az: 52, el: 18, dist: 26, at: [1.6, 0.9, 0], p: { ...none, murs: 0.13 } },
  murs: { ...base, az: 30, el: 11, dist: 26, at: [1.6, 2, 0], p: { ...none, murs: 1 } },
  charpente: { ...base, az: 12, el: 11, dist: 25, at: [1.2, 3.4, 0], p: { ...roofing, usure: 1 } },
  toit: { ...base, az: -22, el: 13, dist: 23, at: [0.6, 3.6, 0], p: { ...roofing, toit: 0.6 } },
  pluie: { ...base, az: 28, el: 6, dist: 24, at: [1.8, 3, 0], rain: 1, night: 0.18, p: full },
  degat: { ...base, az: -16, el: 56, dist: 12.5, at: [2.9, 0.5, -0.6], p: { ...open, eau: 0, fuite: 1 } },
  eau: { ...base, az: 16, el: 36, dist: 19.5, at: [1.4, 0.6, -0.1], p: open },
  chauffage: { ...base, az: 2, el: 31, dist: 18.5, at: [0.9, 0.7, 0], night: 0.45, p: { ...open, chaud: 1 } },
  panne: { ...base, az: 26, el: 6, dist: 25, at: [1.7, 2.7, 0], night: 1, dark: true, p: full },
  electricite: { ...base, az: -10, el: 33, dist: 20, at: [1.5, 0.9, 0], night: 0.8, dark: true, p: { ...open, electricite: 1, eau: 0 } },
  solaire: { ...base, az: 24, el: 19, dist: 19, at: [2, 3.9, 0], p: { ...full, solaire: 1, electricite: 1 } },
  eclate: { ...base, az: 36, el: 6, dist: 38, at: [1.2, 5.6, 0], lift: 1, p: full },
  exterieur: { ...base, az: 48, el: 6, dist: 20, at: [3.6, 1.9, 1.2], p: full },
  nuit: { ...base, az: 26, el: 4, dist: 25, at: [1.8, 2.7, 0], night: 1, p: full },
  devis: { ...base, az: 32, el: 9, dist: 30, at: [1.4, 2.6, 0], down: 0.27, p: full },
} satisfies Record<string, Pose>;
export type PoseKey = keyof typeof POSES;

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export function blend(a: Pose, b: Pose, t: number): Pose {
  if (t <= 0) return a;
  const p = {} as Progress;
  for (const k of Object.keys(a.p) as (keyof Progress)[]) p[k] = mix(a.p[k], b.p[k], t);
  return { az: mix(a.az, b.az, t), el: mix(a.el, b.el, t), dist: mix(a.dist, b.dist, t), at: [0, 1, 2].map((i) => mix(a.at[i], b.at[i], t)) as Pose["at"], side: mix(a.side, b.side, t), down: mix(a.down, b.down, t), lift: mix(a.lift, b.lift, t), night: mix(a.night, b.night, t), rain: mix(a.rain, b.rain, t), dark: t < 0.5 ? a.dark : b.dark, p };
}

type Tag = { text: string; at: [number, number, number] };
/** Repères posés sur la maison : ils nomment ce qu'on regarde, avec les mots de tous les jours. */
export const TAGS: Partial<Record<PoseKey, Tag[]>> = {
  fuite: [{ text: "L'eau entre par ici", at: [2.9, 4.5, 1.7] }, { text: "Ardoises usées", at: [-2.6, 3.3, 3] }],
  fondations: [{ text: "La dalle", at: [-4, 0.15, 2.6] }, { text: "Premiers rangs", at: [9.2, 0.5, 1.4] }],
  murs: [{ text: "Parpaings", at: [-2.4, 1.6, 3.3] }, { text: "Future baie vitrée", at: [2.5, 1.2, 3.3] }],
  charpente: [{ text: "Chevrons", at: [2.4, 4.6, 1.6] }, { text: "Panne faîtière", at: [-2, 5.75, 0] }, { text: "Échafaudage", at: [-2.7, 2.6, 4.7] }],
  toit: [{ text: "Liteaux", at: [1.5, 5.3, 0.7] }, { text: "Ardoises neuves", at: [-2.4, 3.6, 2.7] }],
  pluie: [{ text: "L'eau glisse", at: [-1, 4.6, 1.6] }, { text: "Gouttière", at: [3.4, 2.75, 3.65] }, { text: "Au sec", at: [2.5, 1.2, 3.3] }],
  degat: [{ text: "La fuite", at: [3.2, 0.2, -0.9] }],
  eau: [{ text: "Eau froide", at: [1.9, 0.3, -1] }, { text: "Chauffage", at: [-2.6, 0.3, 0.25] }, { text: "Ballon d'eau chaude", at: [3.9, 1.7, -2.6] }],
  chauffage: [{ text: "Radiateur", at: [-4.7, 0.8, 1.6] }, { text: "Radiateur", at: [0.1, 0.8, 2.86] }],
  panne: [{ text: "Plus de courant", at: [2.5, 1.3, 3.3] }],
  electricite: [{ text: "Tableau électrique", at: [-1.8, 1.8, -0.6] }, { text: "Une ligne par pièce", at: [2.4, 2.1, 0.9] }],
  solaire: [{ text: "Panneaux solaires", at: [3.3, 4.7, 1.6] }],
  eclate: [{ text: "Couverture", at: [-3, 9.4, 1.6] }, { text: "Charpente", at: [-3.4, 6.6, 2.2] }, { text: "Murs", at: [-4.6, 1.8, 3.3] }],
  exterieur: [{ text: "Bardage bois", at: [9.25, 1.4, 1.8] }, { text: "Terrasse", at: [5, 0.15, 5.6] }],
};
/** Nom court de chaque étape, dans le fil en bas de l'écran. */
export const CHAPTERS: Record<PoseKey, string> = { accueil: "La maison", chantierVide: "Le terrain", fuite: "La fuite", fondations: "La dalle", murs: "Les murs", charpente: "La charpente", toit: "La couverture", pluie: "Sous la pluie", degat: "La fuite", eau: "Les tuyaux", chauffage: "La chaleur", panne: "La panne", electricite: "Les câbles", solaire: "Le solaire", eclate: "Couche par couche", exterieur: "Dehors", nuit: "Chez vous", devis: "Votre devis" };
