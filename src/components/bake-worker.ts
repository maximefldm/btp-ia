import { Tracer, gather, trace, type BakeScene, type Traced } from "@/lib/bake";

/** `scene` : envoyée une seule fois à chaque worker. */
export type BakeOrder = { scene?: BakeScene } & ({ from: number; to: number; rays: number } | { parts: Traced[] });
let tracer: Tracer | null = null, known: BakeScene | null = null;
self.onmessage = (e: MessageEvent<BakeOrder>) => {
  const o = e.data;
  if (o.scene) known = o.scene;
  if (!known) return;
  if ("parts" in o) return void postMessage(gather(known, o.parts));
  tracer ??= new Tracer(known.triangles);
  const t = trace(known, tracer, o.from, o.to, o.rays);
  self.postMessage(t, { transfer: [t.hits.buffer, t.up.buffer, t.sun.buffer, t.lamps.buffer] });
};
