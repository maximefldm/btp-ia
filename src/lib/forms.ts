/** Lecture typée des FormData (côté serveur). La validation métier reste dans les services. */
export const str = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
};
export const num = (fd: FormData, k: string) => {
  const v = str(fd, k);
  if (v == null) return null;
  const n = Number(v.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
};
/** Nombre saisi à la française dans un champ : espaces (milliers) et virgule acceptés. */
export const parseNum = (v: string) => Number(v.replace(/[\s€]/g, "").replace(",", "."));
/** "1 234,56" € → 123456 centimes */
export const cents = (fd: FormData, k: string) => {
  const n = num(fd, k);
  return n == null ? null : Math.round(n * 100);
};
export const list = (fd: FormData, k: string) => fd.getAll(k).filter((v): v is string => typeof v === "string" && v !== "");
/** Page suivante demandée dans l'adresse : chemin interne uniquement. */
export const safeNext = (n: string | null) => (n && n.startsWith("/") && !n.startsWith("//") && !n.includes("\\") ? n : "/");
/** `go` : page à ouvrir par un vrai chargement, après une connexion (voir `useGo`). `offer` : proposer d'abord Face ID ou l'empreinte. */
export type ActionState = { error?: string; ok?: string; go?: string; offer?: boolean } | null;
