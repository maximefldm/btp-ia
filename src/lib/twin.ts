/**
 * Jumeau numérique du chantier : état de chaque zone, à une date donnée, d'après ce qui est enregistré.
 * Règles écrites, partagées par le serveur et l'écran. Une donnée absente reste « pas connue », jamais supposée.
 */
export interface TwinTask { id: string; title: string; status: string; hours: number | null; startDate: string | null; dueDate: string | null; at: string; doneAt: string | null }
export interface TwinPhoto { id: string; name: string; at: string; description: string | null }
export interface TwinDefect { id: string; title: string; status: string; severity: number; at: string; fixedAt: string | null; verifiedAt: string | null; photoId: string | null }
export interface TwinEquipment { id: string; name: string; detail: string; at: string }
export interface TwinMaterial { id: string; label: string; detail: string; at: string; documentId: string | null }
export interface TwinDevice { id: string; name: string; category: string; health: string; label: string; tone: "red" | "amber" | "green" | "gray" | "blue"; values: string[]; seenAt: string | null }
export interface TwinMeasure { id: string; label: string | null; meters: number; at: string; by: string | null }
export interface TwinEvent { id: string; kind: string; title: string; status: string; at: string; resolvedAt: string | null }
export interface TwinProgress { value: number; at: string; by: string | null; note: string | null }
export interface TwinZone {
  id: string; name: string; expected: string | null; drawingId: string | null; roomId: string | null; at: string;
  tasks: TwinTask[]; photos: TwinPhoto[]; defects: TwinDefect[]; equipment: TwinEquipment[]; materials: TwinMaterial[]; devices: TwinDevice[]; measures: TwinMeasure[]; events: TwinEvent[]; progress: TwinProgress[];
}

const DONE = new Set(["done", "validated"]);
export interface ZoneState {
  /** null : rien ne permet de le dire. */
  progress: number | null;
  basis: string;
  tasks: TwinTask[]; doneTasks: number; late: number; blocked: number;
  photos: TwinPhoto[]; defects: TwinDefect[]; openDefects: number;
  equipment: TwinEquipment[]; materials: TwinMaterial[]; measures: TwinMeasure[]; events: TwinEvent[]; openEvents: number;
  devices: TwinDevice[]; alarms: number;
}

/** `at` : instant ISO. Les appareils n'ont que leur dernier état : ils n'apparaissent pas dans le passé. */
export function zoneState(z: TwinZone, at: string, now = true): ZoneState {
  const day = at.slice(0, 10);
  const until = <T extends { at: string }>(l: T[]) => l.filter((x) => x.at <= at);
  const tasks = until(z.tasks).filter((t) => t.status !== "cancelled");
  const isDone = (t: TwinTask) => (now ? DONE.has(t.status) : !!t.doneAt && t.doneAt <= at);
  const done = tasks.filter(isDone);
  const weight = (l: TwinTask[]) => l.reduce((s, t) => s + (t.hours ?? 1), 0);
  const said = until(z.progress).sort((a, b) => a.at.localeCompare(b.at)).at(-1);
  const lastDone = done.map((t) => t.doneAt ?? "").sort().at(-1) ?? "";
  const share = tasks.length && weight(tasks) > 0 ? Math.round((weight(done) / weight(tasks)) * 100) : null;
  // La plus récente des deux informations : ce qu'une personne a déclaré, ou la dernière tâche terminée.
  const declared = !!said && (share === null || said.at >= lastDone);
  const defects = until(z.defects).filter((d) => d.status !== "dismissed");
  const isOpen = (d: TwinDefect) => (now ? d.status === "open" || d.status === "suggested" : !d.fixedAt || d.fixedAt > at);
  const events = until(z.events);
  const devices = now ? z.devices : [];
  return {
    progress: declared ? said!.value : share,
    basis: declared ? `Déclaré${said!.by ? ` par ${said!.by}` : ""}` : share === null ? "Pas connu : aucune tâche ni déclaration" : `${done.length} tâche${done.length > 1 ? "s" : ""} terminée${done.length > 1 ? "s" : ""} sur ${tasks.length}`,
    tasks, doneTasks: done.length,
    late: tasks.filter((t) => !isDone(t) && !!t.dueDate && t.dueDate < day).length,
    blocked: now ? tasks.filter((t) => t.status === "blocked").length : 0,
    photos: until(z.photos), defects, openDefects: defects.filter(isOpen).length,
    equipment: until(z.equipment), materials: until(z.materials), measures: until(z.measures),
    events, openEvents: events.filter((e) => ["incident", "blocker"].includes(e.kind) && (now ? e.status !== "resolved" : !e.resolvedAt || e.resolvedAt > at)).length,
    devices, alarms: devices.filter((d) => d.tone === "red").length,
  };
}

export const TWIN_MODES = {
  progress: { label: "Avancement", legend: [["none", "Pas connu"], ["low", "Moins de la moitié"], ["mid", "Plus de la moitié"], ["high", "Terminé"]] },
  issues: { label: "Problèmes", legend: [["ok", "Rien à signaler"], ["warn", "Retard ou blocage"], ["bad", "Réserve ouverte"]] },
  photos: { label: "Photos", legend: [["none", "Aucune photo"], ["warn", "Plus de 14 jours"], ["high", "Moins de 14 jours"]] },
  devices: { label: "Appareils", legend: [["none", "Aucun appareil"], ["ok", "En marche"], ["bad", "Alerte"]] },
  assets: { label: "Équipements", legend: [["none", "Rien de noté"], ["high", "Équipement ou matériau noté"]] },
} as const;
export type TwinMode = keyof typeof TWIN_MODES;
export type TwinTone = "none" | "low" | "mid" | "high" | "ok" | "warn" | "bad";

export function zoneTone(mode: TwinMode, s: ZoneState, at: string): TwinTone {
  if (mode === "progress") return s.progress === null ? "none" : s.progress >= 100 ? "high" : s.progress >= 50 ? "mid" : "low";
  if (mode === "issues") return s.openDefects ? "bad" : s.late || s.blocked || s.openEvents ? "warn" : "ok";
  if (mode === "devices") return !s.devices.length ? "none" : s.alarms ? "bad" : "ok";
  if (mode === "assets") return s.equipment.length + s.materials.length ? "high" : "none";
  const last = s.photos.map((p) => p.at).sort().at(-1);
  return !last ? "none" : Date.parse(at) - Date.parse(last) > 14 * 86_400_000 ? "warn" : "high";
}
export function zoneFigure(mode: TwinMode, s: ZoneState): string {
  if (mode === "progress") return s.progress === null ? "?" : `${s.progress} %`;
  if (mode === "issues") return String(s.openDefects + s.late + s.blocked + s.openEvents);
  if (mode === "photos") return String(s.photos.length);
  if (mode === "devices") return s.devices[0]?.values[0]?.replace(/^.* : /, "") ?? String(s.devices.length);
  return String(s.equipment.length + s.materials.length);
}

/** Ordre des niveaux d'après leur nom, du plus bas au plus haut. Nom inconnu : comme un rez-de-chaussée. */
export function levelRank(name: string): number {
  const n = name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const down = n.match(/(?:sous[- ]?sol|r-|niveau\s*-)\s*(\d)?/);
  if (down) return -Number(down[1] ?? 1);
  if (/comble|grenier|toiture/.test(n)) return 50;
  const up = n.match(/r\s*\+\s*(\d+)/) ?? n.match(/(\d+)\s*(?:er|e|eme|nd)?\s*etage/) ?? n.match(/etage\s*(\d+)/);
  return up ? Number(up[1]) : /etage/.test(n) ? 1 : 0;
}

const plain = (s: string) => ` ${s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim()} `;
/** Nom de zone écrit dans un texte. Mots entiers seulement : « Bain » ne se trouve pas dans « Bainville ». Une seule zone doit convenir, la plus précise. */
export function zoneIn<T extends { name: string }>(text: string, zones: T[]): T | null {
  const t = plain(text);
  const hits = zones.filter((z) => plain(z.name).trim().length > 2 && t.includes(plain(z.name))).sort((a, b) => b.name.length - a.name.length);
  return hits.length && (hits.length === 1 || hits.slice(1).every((h) => plain(hits[0].name).includes(plain(h.name)))) ? hits[0] : null;
}

/** Ce qui alimente le jumeau, dit franchement : tout seul, à la main, ou pas possible aujourd'hui. */
export const TWIN_SOURCES: { group: "auto" | "manual" | "no"; title: string; detail: string }[] = [
  { group: "auto", title: "Tâches, réserves, photos, équipements, matériaux, incidents", detail: "Dès qu'ils sont rangés dans une zone, chaque changement fait dans l'application se voit ici." },
  { group: "auto", title: "Capteurs, caméras et passerelles reliés à Connect", detail: "Température, humidité, bruit, poussière, images. Formats lus : BTP IA, The Things Stack, ChirpStack, Traccar." },
  { group: "auto", title: "Modifications des plans dessinés ici", detail: "Chaque version est gardée, avec les pièces ajoutées, retirées ou redimensionnées." },
  { group: "manual", title: "Plan PDF ou photo de plan", detail: "Lu par l'IA pour en faire un plan 3D, puis relu par une personne." },
  { group: "manual", title: "Plan DXF, scan de pièce Apple RoomPlan (JSON)", detail: "Importés dans « Plans et 3D »." },
  { group: "manual", title: "Maquette IFC", detail: "Les pièces (IfcSpace) deviennent des zones en un geste. La maquette se regarde dans sa fiche, sans lien automatique avec les tâches." },
  { group: "manual", title: "Télémètres Leica DISTO et Bosch GLM en Bluetooth", detail: "Chrome sur Android ou ordinateur. La cote se range ensuite dans une zone." },
  { group: "manual", title: "Avancement d'une zone", detail: "Tâches terminées, ou pourcentage déclaré par une personne. Une photo ne le change jamais seule." },
  { group: "no", title: "Fichiers DWG et Revit (RVT)", detail: "Formats fermés : à exporter en DXF ou en IFC depuis le logiciel d'origine." },
  { group: "no", title: "Nuages de points et relevés de drone", detail: "LAS, LAZ et TIFF se regardent dans l'application, mais les murs n'en sont pas déduits." },
  { group: "no", title: "Position des personnes en intérieur", detail: "Non proposé : il faudrait des balises, l'information préalable des salariés et une raison proportionnée." },
];
