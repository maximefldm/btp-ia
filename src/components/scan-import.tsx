"use client";
import { useState, useTransition } from "react";
import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { importScanAction } from "@/app/_actions/trades";
import { readScan, type ScanBox } from "@/lib/scan";

const KINDS = ["wall", "door", "window", "opening", "storage", "refrigerator", "stove", "oven", "dishwasher", "sink", "washerDryer", "toilet", "bathtub", "bed", "sofa", "table", "chair", "television", "fireplace", "stairs"];
const kindOf = (name: string) => KINDS.find((k) => new RegExp(`^${k}_?\\d+`, "i").test(name));

/** USDZ de RoomPlan : un objet nommé (Wall0, Sofa1…) par élément, ramené à la plus petite boîte orientée qui le contient. */
async function fromUsdz(file: File): Promise<Record<string, ScanBox[]>> {
  const [{ Matrix4, Vector3 }, { USDLoader }] = await Promise.all([import("three"), import("three/examples/jsm/loaders/USDLoader.js")]);
  const root = new USDLoader().parse(await file.arrayBuffer());
  root.updateMatrixWorld(true);
  type Node = (typeof root.children)[number];
  const found: ScanBox[] = [];
  const visit = (o: Node) => {
    const kind = kindOf(o.name);
    o.children.forEach(visit);
    let nested = false;
    o.traverse((c) => { if (c !== o && kindOf(c.name) === kind) nested = true; });
    // Un groupe et son contenu portent parfois le même nom : on garde le plus précis.
    if (!kind || nested) return;
    const pts: number[][] = [], collect = (c: Node) => {
      if (c !== o && kindOf(c.name)) return;
      const p = (c as import("three").Mesh).geometry?.getAttribute("position"), v = new Vector3();
      for (let i = 0; p && i < p.count; i += Math.max(1, Math.floor(p.count / 2000))) pts.push(v.fromBufferAttribute(p, i).applyMatrix4(c.matrixWorld).toArray());
      c.children.forEach(collect);
    };
    collect(o);
    if (!pts.length) return;
    let best = { area: Infinity, a: 0, u0: 0, u1: 0, v0: 0, v1: 0 };
    for (let k = 0; k < 360; k++) {
      const a = (k * Math.PI) / 720, [c, s] = [Math.cos(a), Math.sin(a)];
      let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
      for (const [x, , z] of pts) { const u = x * c + z * s, v = z * c - x * s; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
      const area = (u1 - u0 + 0.01) * (v1 - v0 + 0.01);
      if (area < best.area - 1e-6) best = { area, a, u0, u1, v0, v1 };
    }
    const ys = pts.map((p) => p[1]), low = Math.min(...ys), high = Math.max(...ys), { u0, u1, v0, v1 } = best, [c, s] = [Math.cos(best.a), Math.sin(best.a)], [u, v] = [(u0 + u1) / 2, (v0 + v1) / 2], long = u1 - u0 >= v1 - v0;
    found.push({
      category: kind,
      dimensions: [long ? u1 - u0 : v1 - v0, high - low, long ? v1 - v0 : u1 - u0],
      transform: new Matrix4().makeRotationY(-(best.a + (long ? 0 : Math.PI / 2))).setPosition(u * c - v * s, (low + high) / 2, u * s + v * c).toArray(),
    });
  };
  visit(root);
  return byList(found);
}
const FRAME = ["wall", "door", "window", "opening"];
const byList = (l: ScanBox[]) => ({ ...Object.fromEntries(FRAME.map((k) => [`${k}s`, l.filter((b) => b.category === k)])), objects: l.filter((b) => !FRAME.includes(b.category)) });

export function ScanImport({ sites, siteId }: { sites: { id: string; name: string }[]; siteId?: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [site, setSite] = useState(sites.some((s) => s.id === siteId) ? siteId! : "");
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<{ id: string; notes: string[] } | null>(null);
  const [busy, start] = useTransition();
  const router = useRouter();
  const send = () => start(async () => {
    setError(null);
    setMade(null);
    if (!file) return;
    try {
      if (file.size > 60_000_000) throw new Error("size");
      const scan = /\.usd[zac]?$/i.test(file.name) ? await fromUsdz(file) : (JSON.parse(await file.text()) as unknown);
      const boxes = readScan(scan);
      if (!boxes?.length) return setError("Aucun mur reconnu : exportez le scan au format RoomPlan (USDZ paramétrique ou JSON).");
      // Seules les boîtes partent au serveur, jamais les images ou le maillage du scan.
      const r = await importScanAction({ name: file.name.replace(/\.[^.]+$/, "").slice(0, 200) || "Scan", siteId: site || null, scan: JSON.stringify(byList(boxes)) });
      if (r.error || !r.id) return setError(r.error ?? "Import impossible");
      if (r.notes?.length) setMade({ id: r.id, notes: r.notes });
      else router.push(`/sites/drawings/${r.id}?vue=3d`);
    } catch (e) {
      console.error("[scan]", e);
      setError("Fichier illisible : il faut un scan RoomPlan (.usdz ou .json).");
    }
  });
  return (
    <div className="space-y-2 text-sm">
      <p className="text-ink-2">Pièce scannée avec un iPhone Pro (RoomPlan) : le plan et les meubles repérés sont dessinés pour vous.</p>
      <label className="block"><span className="mb-1 block text-xs text-muted">Fichier du scan (.usdz ou .json)</span><input type="file" accept=".usdz,.usda,.usdc,.usd,.json,application/json" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setError(null); }} className="w-full text-sm" /></label>
      <label className="block"><span className="mb-1 block text-xs text-muted">Chantier</span><select value={site} onChange={(e) => setSite(e.target.value)} className="w-full rounded-md border border-line bg-paper px-2 py-1.5"><option value="">— Aucun —</option>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <button type="button" onClick={send} disabled={!file || busy} className="press rounded-md bg-brand px-3 py-1.5 font-medium text-white disabled:opacity-40">{busy ? "…" : "Créer le plan"}</button>
      {error && <p role="alert" className="text-danger">{error}</p>}
      {made && <div role="status" className="space-y-1"><p>Plan créé, à vérifier :</p><ul className="list-disc pl-5">{made.notes.map((n) => <li key={n}>{n}</li>)}</ul><Link href={`/sites/drawings/${made.id}?vue=3d`} className="text-accent underline">Ouvrir le plan</Link></div>}
    </div>
  );
}
