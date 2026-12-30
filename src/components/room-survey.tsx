"use client";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { AppWindow, Check, DoorOpen, Ruler, ScanLine, Smartphone, Undo2, X } from "lucide-react";
import { importScanAction } from "@/app/_actions/trades";
import { canScanRoom, scanRoom } from "@/lib/native-scan";
import { kvGet, kvSet } from "@/lib/offline/store";
import { currentOwner } from "@/lib/offline/owner";
import { aimOf, area, ceilingOf, drift, eyeOf, floorSpot, gapOf, rescale, square, steady, surveyToScan, undrift, wallLength, type Aim, type Gap, type Spot, type Survey } from "@/lib/room-survey";
import { useOverlay } from "./overlay";
import { Button } from "./ui";

const metres = (n: number) => `${n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m`;
const number = (s: string) => Number(s.trim().replace(",", "."));
const TALL = "btp-taille";
const field = "w-full rounded-lg border border-line-2 bg-paper px-3 py-2.5 text-base";
const never = () => () => {};
const isPhone = () => matchMedia("(pointer: coarse)").matches && "DeviceOrientationEvent" in window;
/** Le dernier relevé reste sur le téléphone, pour ce compte seulement, tant qu'il n'est pas enregistré. */
const draftKey = () => (currentOwner() ? `releve-piece:${currentOwner()}` : null);
const keepDraft = (s: Survey | null) => { const k = draftKey(); if (k) kvSet(k, s).catch(() => {}); };

type Site = { id: string; name: string };

/** Page « Scanner une pièce » : scan mesuré sur iPhone Pro et iPad Pro, relevé guidé sur les autres téléphones, code à viser sur ordinateur. */
export function RoomScan({ sites, siteId }: { sites: Site[]; siteId: string | null }) {
  const phone = useSyncExternalStore(never, isPhone, () => null);
  const [precise, setPrecise] = useState(false);
  const [tall, setTall] = useState("");
  const [open, setOpen] = useState(false);
  const [found, setFound] = useState<Survey | null>(null);
  const [scan, setScan] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Survey | null>(null);
  useEffect(() => {
    void canScanRoom().then(setPrecise);
    // Le compte est connu un instant après l'ouverture de la page.
    const later = setTimeout(() => { const k = draftKey(); if (k) kvGet<Survey>(k).then((s) => s && setDraft(s), () => {}); }, 300);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- taille gardée sur l'appareil, inconnue du serveur
    try { setTall(localStorage.getItem(TALL) ?? ""); } catch {}
    return () => clearTimeout(later);
  }, []);
  const size = number(tall) > 100 ? number(tall) / 100 : number(tall), sizeOk = size >= 1.2 && size <= 2.3;
  const keep = useCallback((s: Survey) => { setOpen(false); setFound(s); setDraft(s); keepDraft(s); }, []);
  const begin = async () => {
    setError(null);
    if (!sizeOk) return setError("Indiquez votre taille, par exemple 1,75.");
    try { localStorage.setItem(TALL, tall); } catch {}
    // Safari demande l'accord pour les capteurs, et seulement juste après un appui.
    const ask = (DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> }).requestPermission;
    if (ask && (await ask.call(DeviceOrientationEvent).catch(() => "denied")) !== "granted") return setError("Sans l'accès aux mouvements du téléphone, le relevé est impossible. Fermez cette page, rouvrez-la, puis acceptez.");
    setOpen(true);
  };
  const native = async () => {
    setError(null);
    try {
      const made = await scanRoom();
      if (made) setScan(made);
    } catch (e) {
      console.error("[scan]", e);
      setError((e as { code?: string }).code === "refused" ? "Autorisez l'appareil photo pour BTP IA dans les réglages de l'iPhone, puis réessayez." : "Le scan n'a pas abouti. Réessayez en marchant plus lentement, avec plus de lumière.");
    }
  };
  if (phone === null) return <div className="h-80" />;
  if (scan) return <Save sites={sites} siteId={siteId} scan={() => scan} onAgain={() => setScan(null)}><p className="text-sm text-ink-2">Pièce mesurée par le capteur de l&apos;appareil. BTP IA en fait un plan, avec les portes, les fenêtres et les meubles repérés.</p></Save>;
  if (found) return <Review survey={found} sites={sites} siteId={siteId} onAgain={() => setFound(null)} />;
  if (!phone && !precise) return <OnPhone />;
  return (
    <div className="max-w-xl space-y-4">
      {precise && (
        <section className="rounded-2xl border border-line bg-paper p-5">
          <h2 className="flex items-center gap-2 text-lg font-semibold"><ScanLine size={20} aria-hidden />Scan mesuré</h2>
          <p className="mb-4 mt-1 text-sm text-ink-2">Cet appareil a un capteur qui mesure la pièce. Faites-en le tour lentement : murs, portes, fenêtres et meubles sont repérés.</p>
          <Button type="button" variant="primary" onClick={native} className="w-full !py-3 !text-base">Scanner la pièce</Button>
        </section>
      )}
      <section className="rounded-2xl border border-line bg-paper p-5">
        <h2 className="flex items-center gap-2 text-lg font-semibold"><Smartphone size={20} aria-hidden />Relevé guidé</h2>
        <p className="mt-1 text-sm text-ink-2">Restez au milieu de la pièce et visez chaque coin avec la caméra. Le plan et la 3D se créent tout seuls.</p>
        <ol className="my-4 space-y-2 text-sm">
          {["Tenez le téléphone devant vos yeux.", "Visez chaque coin au sol, en tournant sur vous-même.", "Mesurez un seul mur au mètre : tout le plan s'ajuste."].map((t, i) => <li key={t} className="flex gap-3"><span aria-hidden className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-semibold">{i + 1}</span>{t}</li>)}
        </ol>
        <label className="mb-3 block text-sm font-medium">Votre taille, en mètres<input value={tall} onChange={(e) => setTall(e.target.value)} inputMode="decimal" placeholder="1,75" className={clsx(field, "mt-1")} /></label>
        {error && <p role="alert" className="mb-3 text-sm text-danger">{error}</p>}
        <Button type="button" variant="primary" onClick={begin} className="w-full !py-3 !text-base">Ouvrir la caméra</Button>
        <p className="mt-3 text-xs text-ink-2">C&apos;est une estimation, pas un métré : comptez quelques centimètres d&apos;écart par mur. Vérifiez au mètre avant de commander.</p>
      </section>
      {draft && <button type="button" onClick={() => setFound(draft)} className="press w-full rounded-xl border border-line-2 bg-paper px-4 py-3 text-left text-sm font-medium">Reprendre le dernier relevé ({area(draft.corners).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} m²)</button>}
      {open && <Aiming eye={eyeOf(size)} onDone={keep} onClose={() => setOpen(false)} />}
    </div>
  );
}

function OnPhone() {
  const [qr, setQr] = useState<string | null>(null);
  useEffect(() => { void import("qrcode").then((q) => q.toDataURL(location.href, { margin: 1, width: 320 })).then(setQr); }, []);
  return (
    <section className="flex max-w-3xl flex-col items-center gap-6 rounded-2xl border border-line bg-paper p-6 sm:flex-row sm:items-start">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {qr ? <img src={qr} alt="Code qui ouvre cette page sur votre téléphone" className="h-48 w-48 shrink-0 rounded-xl" /> : <span className="h-48 w-48 shrink-0 rounded-xl bg-soft" />}
      <div>
        <h2 className="text-lg font-semibold">Continuez sur votre téléphone</h2>
        <p className="mt-1 text-sm text-ink-2">Le scan utilise la caméra du téléphone, dans la pièce.</p>
        <ol className="mt-4 list-decimal space-y-1.5 pl-5 text-sm">
          <li>Ouvrez l&apos;appareil photo de votre téléphone.</li>
          <li>Visez ce code et touchez le lien qui s&apos;affiche.</li>
          <li>Suivez les étapes. Le plan apparaît aussi ici, dans Plans et 3D.</li>
        </ol>
        <p className="mt-4 text-sm text-ink-2">Avec l&apos;application BTP IA sur un iPhone Pro ou un iPad Pro, la pièce est mesurée par le capteur de l&apos;appareil. Sur les autres téléphones, c&apos;est un relevé guidé, moins précis.</p>
      </div>
    </section>
  );
}

type Step = "corners" | "close" | "ceiling" | "gaps";
const round = "press flex h-12 items-center justify-center gap-2 rounded-full bg-white/15 px-4 text-sm font-medium text-white disabled:opacity-40";

/** Caméra plein écran avec un viseur : chaque appui note la direction du téléphone. */
function Aiming({ eye, onDone, onClose }: { eye: number; onDone: (s: Survey) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const trail = useRef<{ at: number; aim: Aim }[]>([]);
  const [now, setNow] = useState<Aim | null>(null);
  const [trouble, setTrouble] = useState<"camera" | "sensor" | null>(null);
  const [step, setStep] = useState<Step>("corners");
  const [aims, setAims] = useState<Aim[]>([]);
  const [room, setRoom] = useState<{ corners: Spot[]; turn: number; bent: number; first: Spot; off: number } | null>(null);
  const [height, setHeight] = useState(2.5);
  const [gaps, setGaps] = useState<Gap[]>([]);
  const [pending, setPending] = useState<{ kind: Gap["kind"]; from: Aim | null } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useOverlay(onClose);

  useEffect(() => {
    let stream: MediaStream | null = null, stop = false, shown = 0;
    const el = video.current!;
    (async () => {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
      if (stop) return stream.getTracks().forEach((t) => t.stop());
      el.srcObject = stream;
      await el.play();
    })().catch((e) => { if (stop) return; console.error("[relevé]", e); setTrouble("camera"); });
    const turn = (e: DeviceOrientationEvent) => {
      if (e.alpha == null || e.beta == null || e.gamma == null) return;
      const aim = aimOf(e.alpha, e.beta, e.gamma), at = performance.now(), l = trail.current;
      l.push({ at, aim });
      while (at - l[0].at > 500) l.shift();
      if (at - shown > 80) { shown = at; setNow(aim); }
    };
    window.addEventListener("deviceorientation", turn);
    const silent = setTimeout(() => { if (!trail.current.length) setTrouble((t) => t ?? "sensor"); }, 4000);
    const awake = navigator.wakeLock?.request("screen").catch(() => null);
    return () => {
      stop = true;
      clearTimeout(silent);
      window.removeEventListener("deviceorientation", turn);
      stream?.getTracks().forEach((t) => t.stop());
      void awake?.then((w) => w?.release());
    };
  }, []);

  /** Juste avant l'appui : toucher l'écran fait bouger le téléphone. */
  const take = () => {
    const at = performance.now(), l = trail.current, calm = l.filter((x) => at - x.at > 90 && at - x.at < 400);
    navigator.vibrate?.(20);
    return calm.length || l.length ? steady((calm.length ? calm : l).map((x) => x.aim)) : null;
  };
  const spots = useMemo(() => aims.map((a) => floorSpot(a, eye)!), [aims, eye]);
  const seen = now && floorSpot(now, eye);
  const press = () => {
    const aim = take();
    if (!aim) return;
    setNote(null);
    if (step === "corners" || step === "close") {
      if (!floorSpot(aim, eye)) return setNote("Baissez le téléphone vers le sol, dans le coin.");
    }
    if (step === "corners") return setAims([...aims, aim]);
    if (step === "close") {
      const off = drift(aims[0], aim);
      if (Math.abs(off) > 0.35) return setNote("Ce n'est pas le premier coin, ou le téléphone a perdu le nord. Visez-le de nouveau, ou recommencez.");
      const fixed = undrift(aims, off).map((a) => floorSpot(a, eye)!), made = square(fixed);
      if (!made) { setStep("corners"); setAims([]); return setNote("Ces coins ne forment pas une pièce. Recommencez, dans l'ordre, sans en oublier."); }
      setRoom({ ...made, first: fixed[0], off });
      return setStep("ceiling");
    }
    const at = { ...aim, yaw: aim.yaw - room!.off };
    if (step === "ceiling") {
      const h = ceilingOf(at, room!.first, eye);
      if (h < 1.8 || h > 7) return setNote("Visez l'angle du plafond, juste au-dessus du premier coin.");
      setHeight(h);
      return setStep("gaps");
    }
    if (!pending) return;
    if (!pending.from) return setPending({ ...pending, from: at });
    const gap = gapOf(pending.kind, room!.corners, room!.turn, pending.from, at, eye, height);
    setPending(null);
    if (gap) setGaps([...gaps, gap]);
    else setNote("Les deux visées doivent être sur le même mur. Recommencez cette ouverture.");
  };
  const undo = () => {
    setNote(null);
    if (step === "close") return setStep("corners");
    if (step === "corners") return setAims(aims.slice(0, -1));
    if (step === "ceiling") return setStep("close");
    if (pending) return setPending(null);
    if (gaps.length) return setGaps(gaps.slice(0, -1));
    setStep("ceiling");
  };
  const finish = (h = height) => onDone({ corners: room!.corners, height: h, gaps, bent: room!.bent });
  const say = step === "corners" ? (aims.length ? `Coin ${aims.length + 1} : tournez et visez le coin suivant, au sol` : "Visez un premier coin, au sol")
    : step === "close" ? "Revenez viser le premier coin, au sol"
    : step === "ceiling" ? "Visez le plafond, au-dessus du premier coin"
    : !pending ? "Ajoutez les portes et les fenêtres"
    : pending.from ? "Visez le bas, côté droit" : `Visez le haut de la ${pending.kind === "door" ? "porte" : "fenêtre"}, côté gauche`;
  return createPortal(
    <div data-camera role="dialog" aria-modal="true" aria-label="Relevé de la pièce" className="fixed inset-0 z-50 select-none overflow-hidden bg-black text-white">
      <video ref={video} muted playsInline className="absolute inset-0 h-full w-full object-cover" aria-label="Aperçu de la caméra" />
      <span aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 h-16 w-16 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_#0008,inset_0_0_0_1px_#0008]"><span className="absolute left-1/2 top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#ffb020] shadow-[0_0_0_1.5px_#000a]" /></span>
      {(step === "corners" || step === "close") && now && <p className="absolute left-1/2 top-[calc(50%+2.75rem)] -translate-x-1/2 rounded-full bg-black/60 px-3 py-1 text-sm font-semibold tabular-nums">{seen ? metres(Math.hypot(seen.x, seen.y)) : "Plus bas"}</p>}
      <div className="absolute inset-x-0 top-0 flex items-start gap-3 bg-gradient-to-b from-black/75 to-transparent p-4 pb-10 pt-[calc(1rem+var(--safe-top))]">
        <p role="status" className="flex-1 text-lg font-semibold leading-snug">{say}{note && <span className="mt-1 block text-sm font-medium text-[#ffcf70]">{note}</span>}{!note && step === "corners" && !aims.length && <span className="mt-1 block text-sm font-normal">Restez sur place. Si un meuble cache le coin, visez l&apos;endroit où il serait.</span>}</p>
        <button type="button" aria-label="Fermer" onClick={onClose} className="press rounded-full bg-white/15 p-3"><X size={20} aria-hidden /></button>
      </div>
      {(spots.length > 0 || room) && <div className="absolute bottom-[calc(11.5rem+var(--safe-bottom))] left-3 h-32 w-32 rounded-2xl bg-black/65 p-2.5"><Outline corners={room?.corners ?? spots} gaps={gaps} closed={!!room} aim={!room ? seen : null} /></div>}
      <div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-3 bg-gradient-to-t from-black/80 to-transparent p-4 pb-[calc(1rem+var(--safe-bottom))] pt-10">
        <div className="flex min-h-12 flex-wrap justify-center gap-2">
          {step === "corners" && aims.length >= 4 && <button type="button" onClick={() => { setNote(null); setStep("close"); }} className={clsx(round, "!bg-white !text-black")}><Check size={18} aria-hidden />Tous les coins sont visés</button>}
          {step === "ceiling" && <button type="button" onClick={() => { setNote(null); setStep("gaps"); }} className={round}>Passer (2,50 m)</button>}
          {step === "gaps" && !pending && <>
            <button type="button" onClick={() => { setNote(null); setPending({ kind: "door", from: null }); }} className={round}><DoorOpen size={18} aria-hidden />Porte</button>
            <button type="button" onClick={() => { setNote(null); setPending({ kind: "window", from: null }); }} className={round}><AppWindow size={18} aria-hidden />Fenêtre</button>
            <button type="button" onClick={() => finish()} className={clsx(round, "!bg-white !text-black")}><Check size={18} aria-hidden />Terminer</button>
          </>}
        </div>
        <div className="grid w-full max-w-sm grid-cols-3 items-center">
          <button type="button" onClick={undo} disabled={step === "corners" && !aims.length} className={clsx(round, "justify-self-start !px-3.5")}><Undo2 size={18} aria-hidden />Annuler</button>
          <button type="button" aria-label="Noter ce point" onClick={press} disabled={!now || (step === "gaps" && !pending)} className="press h-20 w-20 justify-self-center rounded-full border-4 border-white bg-brand disabled:opacity-40" />
          <span className="justify-self-end text-right text-sm font-medium">{step === "corners" || step === "close" ? `${aims.length} coin${aims.length > 1 ? "s" : ""}` : gaps.length ? `${gaps.length} ouverture${gaps.length > 1 ? "s" : ""}` : ""}</span>
        </div>
      </div>
      {trouble && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black/90 p-8 text-center">
          <p role="alert" className="max-w-sm">{trouble === "camera" ? "La caméra ne s'ouvre pas. Autorisez-la pour BTP IA dans les réglages du téléphone, puis réessayez." : "Ce téléphone ne donne pas ses mouvements. Autorisez les capteurs de mouvement pour ce site, ou dessinez le plan à partir des dimensions dans Plans et 3D."}</p>
          <button type="button" onClick={onClose} className={round}>Fermer</button>
        </div>
      )}
    </div>,
    document.body,
  );
}

/** Contour de la pièce, vu de dessus. */
function Outline({ corners: metric, gaps: openings, closed, aim: aimed, marked, onPick, sizes }: { corners: Spot[]; gaps: Gap[]; closed: boolean; /** Endroit visé en ce moment. */ aim?: Spot | null; marked?: number; onPick?: (wall: number) => void; sizes?: boolean }) {
  // En centimètres : les navigateurs écrivent mal un texte haut de moins d'une unité.
  const cm = (p: Spot) => ({ x: p.x * 100, y: p.y * 100 }), corners = metric.map(cm), aim = aimed && cm(aimed), gaps = openings.map((g) => ({ ...g, from: g.from * 100, to: g.to * 100 }));
  const all = [...corners, ...(aim ? [aim] : []), ...(closed ? [] : [{ x: 0, y: 0 }])];
  const [x0, x1, y0, y1] = [Math.min(...all.map((p) => p.x)), Math.max(...all.map((p) => p.x)), Math.min(...all.map((p) => p.y)), Math.max(...all.map((p) => p.y))];
  const big = Math.max(x1 - x0, y1 - y0, 100), pad = big * (sizes ? 0.17 : 0.08), u = big / 100;
  const on = (g: Gap, d: number) => { const a = corners[g.wall], b = corners[(g.wall + 1) % corners.length], l = Math.hypot(b.x - a.x, b.y - a.y); return `${a.x + ((b.x - a.x) * d) / l},${a.y + ((b.y - a.y) * d) / l}`; };
  const path = corners.map((p) => `${p.x},${p.y}`).join(" ");
  const middle = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
  return (
    <svg viewBox={`${x0 - pad} ${y0 - pad} ${x1 - x0 + 2 * pad} ${y1 - y0 + 2 * pad}`} className="h-full w-full" role="img" aria-label="Plan de la pièce">
      {closed ? <polygon points={path} fill="currentColor" fillOpacity={0.08} stroke="currentColor" strokeWidth={2.4 * u} strokeLinejoin="round" /> : <polyline points={path} fill="none" stroke="currentColor" strokeWidth={2.4 * u} strokeLinejoin="round" strokeLinecap="round" />}
      {!closed && aim && corners.length > 0 && <line x1={corners.at(-1)!.x} y1={corners.at(-1)!.y} x2={aim.x} y2={aim.y} stroke="#ffb020" strokeWidth={1.8 * u} strokeDasharray={`${4 * u} ${4 * u}`} />}
      {!closed && <>{corners.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={3 * u} fill={i ? "currentColor" : "#ffb020"} />)}<circle r={2.4 * u} fill="none" stroke="currentColor" strokeWidth={u} /></>}
      {gaps.map((g, i) => { const [a, b] = [on(g, g.from), on(g, g.to)]; return <polyline key={i} points={`${a} ${b}`} fill="none" stroke={g.kind === "door" ? "#e58a1f" : "#4fa3ff"} strokeWidth={4.5 * u} />; })}
      {sizes && corners.map((p, i) => {
        const q = corners[(i + 1) % corners.length], l = wallLength(metric, i), mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2, flat = Math.abs(q.x - p.x) > Math.abs(q.y - p.y);
        // Vers l'extérieur : du côté opposé au centre, sauf pour les murs rentrants d'une pièce en L.
        const turn = corners.reduce((s, a, k) => { const b = corners[(k + 1) % corners.length]; return s + a.x * b.y - b.x * a.y; }, 0) > 0 ? 1 : -1;
        const nx = flat ? 0 : (Math.sign(q.y - p.y) || 1) * turn, ny = flat ? -(Math.sign(q.x - p.x) || 1) * turn : 0;
        return <g key={i} role="button" tabIndex={0} aria-label={`Mur de ${metres(l)}`} onClick={() => onPick?.(i)} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onPick?.(i))} className="cursor-pointer">
          <line x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke={marked === i ? "var(--color-accent)" : "transparent"} strokeWidth={marked === i ? 3.4 * u : 14 * u} />
          <text x={mx + nx * 8 * u} y={my + ny * 8 * u} textAnchor="middle" dominantBaseline="central" fontSize={5.4 * u} fontWeight={600} fill={marked === i ? "var(--color-accent)" : "currentColor"} transform={flat ? undefined : `rotate(${nx < 0 || mx < middle.x ? -90 : 90} ${mx + nx * 8 * u} ${my})`}>{metres(l)}</text>
        </g>;
      })}
    </svg>
  );
}

/** Le plan trouvé, à mettre à l'échelle avec un vrai mur puis à enregistrer. */
function Review({ survey, sites, siteId, onAgain }: { survey: Survey; sites: Site[]; siteId: string | null; onAgain: () => void }) {
  const [now, setNow] = useState(survey);
  const [wall, setWall] = useState(() => now.corners.reduce((best, _, i) => (wallLength(now.corners, i) > wallLength(now.corners, best) ? i : best), 0));
  const [real, setReal] = useState("");
  const [fitted, setFitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fit = () => {
    const k = number(real) / wallLength(now.corners, wall);
    if (!(k > 0.6 && k < 1.6)) return setError(number(real) > 0 ? "C'est très loin du relevé : vérifiez le mur choisi et la mesure, en mètres." : "Indiquez la longueur mesurée, en mètres.");
    setError(null);
    setNow(rescale(now, k));
    setFitted(true);
    setReal("");
  };
  return (
    <Save sites={sites} siteId={siteId} scan={() => JSON.stringify(surveyToScan(now))} onAgain={onAgain}>
      <div className="mx-auto h-72 max-w-md"><Outline corners={now.corners} gaps={now.gaps} closed marked={wall} onPick={setWall} sizes /></div>
      <p className="text-center text-sm font-medium">{area(now.corners).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} m² au sol, {metres(now.height)} sous plafond{now.gaps.length > 0 && `, ${now.gaps.length} ouverture${now.gaps.length > 1 ? "s" : ""}`}</p>
      {now.bent > 0 && <p className="text-sm text-warn">{now.bent > 1 ? `${now.bent} murs en biais ont été redressés` : "Un mur en biais a été redressé"} à angle droit : à corriger dans le plan si besoin.</p>}
      <form onSubmit={(e) => { e.preventDefault(); fit(); }} className="rounded-xl bg-soft p-4">
        <p className="flex items-center gap-2 text-sm font-semibold"><Ruler size={16} aria-hidden />{fitted ? "Plan ajusté sur votre mesure" : "Rendez le plan plus juste"}</p>
        <p className="mb-2.5 mt-0.5 text-sm text-ink-2">Mesurez le mur en couleur au mètre. Pour en choisir un autre, touchez sa cote.</p>
        <div className="flex gap-2"><input value={real} onChange={(e) => setReal(e.target.value)} inputMode="decimal" aria-label="Longueur mesurée, en mètres" placeholder={wallLength(now.corners, wall).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} className={field} /><Button type="submit">Ajuster</Button></div>
        {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
      </form>
      <p className="text-xs text-ink-2">{fitted ? "Le reste du plan est calculé à partir de ce mur." : "Relevé estimé avec les capteurs du téléphone."} Vérifiez au mètre avant de commander des matériaux.</p>
    </Save>
  );
}

function Save({ sites, siteId, scan, onAgain, children }: { sites: Site[]; siteId: string | null; scan: () => string; onAgain: () => void; children: React.ReactNode }) {
  const router = useRouter();
  const [name, setName] = useState("Pièce");
  const [site, setSite] = useState(siteId ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const send = () => start(async () => {
    setError(null);
    const r = await importScanAction({ name: name.trim() || "Pièce", siteId: site || null, scan: scan() }).catch(() => ({ error: "Pas de connexion. Votre relevé reste ici : réessayez dès que le réseau revient.", id: undefined }));
    if (!r.id) return setError(r.error ?? "Enregistrement impossible");
    keepDraft(null);
    router.push(`/sites/drawings/${r.id}?vue=3d`);
  });
  return (
    <section className="max-w-xl space-y-4 rounded-2xl border border-line bg-paper p-5">
      {children}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm font-medium">Nom de la pièce<input value={name} onChange={(e) => setName(e.target.value)} maxLength={200} className={clsx(field, "mt-1")} /></label>
        <label className="block text-sm font-medium">Chantier<select value={site} onChange={(e) => setSite(e.target.value)} className={clsx(field, "mt-1")}><option value="">Aucun</option>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      </div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="primary" onClick={send} disabled={busy} className="flex-1 !py-3">{busy ? "Création du plan…" : "Créer le plan et la 3D"}</Button>
        <Button type="button" onClick={onAgain} disabled={busy}>Recommencer</Button>
      </div>
    </section>
  );
}
