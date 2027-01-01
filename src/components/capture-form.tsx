"use client";
import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Camera, FileText, Images, Mic, Square, Users, Video, X } from "lucide-react";
import clsx from "clsx";
import { CAPTURE_LIMITS } from "@/lib/capture";
import { readVideo, recordLong, type LongRecorder } from "@/lib/media";
import { currentOwner } from "@/lib/offline/owner";
import { queueAdd, queueAll, rejectedAll, rejectedRemove } from "@/lib/offline/store";
import { flush } from "@/lib/offline/sync";
import { wholeFile } from "@/lib/offline/originals";
import { LIGHT_MAX, lighten, queueShot, type Prepared } from "@/lib/photo";
import { CameraButton } from "./camera";
import { VoiceButton } from "./voice-button";

interface Props { sites: { id: string; name: string }[]; zones: { id: string; siteId: string; name: string }[]; siteId: string | null; zoneId: string | null; ready: boolean; speech: boolean }
type Piece = { id: string; shot: Prepared; url: string | null };
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
const input = "w-full rounded-lg border border-line-2 bg-paper px-3 py-2.5 text-sm";
const big = "press flex min-h-20 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-line-2 bg-paper px-2 py-3 text-center text-sm font-semibold hover:bg-soft focus-within:ring-2 focus-within:ring-accent-soft disabled:opacity-50";

/**
 * Montrer et dire : photos, vidéo, documents, voix et texte dans un même envoi. Tout est d'abord gardé sur l'appareil,
 * puis part dans l'ordre (fiche, fichiers, enregistrements, analyse), tout de suite ou au retour du réseau.
 */
export function CaptureForm({ sites, zones, siteId, zoneId, ready, speech }: Props) {
  const router = useRouter();
  const [mode, setMode] = useState<"field" | "meeting">("field");
  const [site, setSite] = useState(siteId ?? sites[0]?.id ?? "");
  const [zone, setZone] = useState(zoneId ?? "");
  const [text, setText] = useState("");
  const [files, setFiles] = useState<Piece[]>([]);
  const [voices, setVoices] = useState<Blob[]>([]);
  const [consent, setConsent] = useState(false);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ id: string; text: string } | null>(null);
  const recorder = useRef<LongRecorder | null>(null);
  // Réunion : la fiche existe dès le premier mot, ses morceaux partent au fil de l'eau.
  const meeting = useRef<string | null>(null);
  const previews = useRef(new Set<string>());

  useEffect(() => {
    const urls = previews.current;
    return () => { recorder.current?.cancel(); urls.forEach((u) => URL.revokeObjectURL(u)); };
  }, []);
  // Sans réseau, la page gardée ne connaît pas le chantier demandé : l'adresse fait foi.
  useEffect(() => {
    const q = new URL(location.href).searchParams, s = q.get("site"), z = q.get("zone");
    if (!s || s === siteId || !sites.some((x) => x.id === s)) return;
    const f = requestAnimationFrame(() => { setSite(s); setZone(zones.some((x) => x.id === z && x.siteId === s) ? z! : ""); });
    return () => cancelAnimationFrame(f);
  }, [siteId, sites, zones]);
  const limit = mode === "meeting" ? CAPTURE_LIMITS.meetingMinutes * 60 : CAPTURE_LIMITS.chunkSeconds * 3;
  const stopRef = useRef<() => void>(() => {});
  useEffect(() => {
    if (!recording) return;
    const from = Date.now() - seconds * 1000;
    const t = setInterval(() => {
      const s = Math.round((Date.now() - from) / 1000);
      setSeconds(s);
      if (s >= limit) stopRef.current();
    }, 500);
    // Écran allumé pendant l'enregistrement : la plupart des téléphones coupent le micro quand il s'éteint.
    let lock: { release: () => Promise<void> } | null = null;
    void (navigator as Navigator & { wakeLock?: { request: (k: "screen") => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request("screen").then((l) => (lock = l), () => {});
    return () => { clearInterval(t); void lock?.release().catch(() => {}); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- le décompte repart du temps déjà enregistré, lu une fois
  }, [recording, limit]);

  const owner = () => {
    const o = currentOwner();
    if (!o) throw new Error("Reconnectez-vous pour envoyer cette fiche.");
    return o;
  };
  const fail = (e: unknown, fallback: string) => setError(e instanceof Error && e.name === "Error" ? e.message : fallback);
  const op = (o: string, form: string, fields: Record<string, string>, label: string, later?: boolean) => queueAdd({ id: crypto.randomUUID(), owner: o, kind: "form", at: new Date().toISOString(), payload: { form, fields }, label, ...(later ? { later } : {}) });
  const name = sites.find((s) => s.id === site)?.name ?? "";

  function add(list: Prepared[]) {
    setFiles((now) => {
      const room = CAPTURE_LIMITS.files - now.length;
      if (list.length > room) setError(`${CAPTURE_LIMITS.files} fichiers au plus par fiche.`);
      return [...now, ...list.slice(0, room).map((shot) => {
        const url = shot.file.type.startsWith("image/") ? URL.createObjectURL(shot.file) : null;
        if (url) previews.current.add(url);
        return { id: crypto.randomUUID(), shot, url };
      })];
    });
  }
  /** L'IA lit des images tirées du film et sa bande son. Le film, lui, est gardé entier. */
  async function film(f: File): Promise<Prepared[]> {
    setBusy("Lecture de la vidéo…");
    const v = await readVideo(f, speech).catch(() => { throw new Error("Cette vidéo ne se lit pas dans ce navigateur. Prenez plutôt des photos."); });
    setVoices((x) => [...x, ...v.sound]);
    if (v.cut) setError(`Seules les ${CAPTURE_LIMITS.videoSeconds / 60} premières minutes de la vidéo sont lues.`);
    return v.frames.map((file) => ({ file, name: file.name }));
  }
  async function shoot(shot: Prepared) {
    const o = shot.original;
    add([shot]);
    if (!o?.video || o.size > 150 * 1024 * 1024) return;
    try {
      add(await film(new File([await wholeFile(o)], o.name, { type: o.mime })));
    } catch { /* la vidéo reste jointe, l'IA ne la lira pas */ } finally { setBusy(null); }
  }
  async function pick(list: FileList | null, el: HTMLInputElement) {
    const chosen = [...(list ?? [])];
    el.value = "";
    if (!chosen.length) return;
    setError(null);
    setBusy("Préparation…");
    try {
      const ok: Prepared[] = [];
      for (const f of chosen) {
        if (f.type.startsWith("video/")) {
          ok.push(await lighten(f), ...(await film(f)));
          continue;
        }
        const light = await lighten(f);
        if (light.file.size > LIGHT_MAX) throw new Error(`« ${f.name} » dépasse 4 Mo. Déposez-le dans Documents.`);
        ok.push(light);
      }
      add(ok);
    } catch (e) {
      fail(e, "Fichier illisible.");
    } finally {
      setBusy(null);
    }
  }

  async function startVoice() {
    setError(null);
    try {
      if (mode === "meeting") {
        if (!consent) return setError("Prévenez d'abord les participants, puis cochez la case.");
        const o = owner();
        if (!meeting.current) {
          const id = crypto.randomUUID();
          recorder.current = await recordLong((part) => voiceOp(o, id, part), () => void endVoice());
          await op(o, "capture_save", { id, siteId: site, zoneId: zone, kind: "meeting", consent: "on" }, `Réunion : ${name}`);
          meeting.current = id;
        } else {
          const id = meeting.current;
          recorder.current = await recordLong((part) => voiceOp(o, id, part), () => void endVoice());
        }
        void navigator.storage?.persist?.().catch(() => {});
      } else recorder.current = await recordLong((part) => setVoices((x) => [...x, part]), () => void endVoice());
      setRecording(true);
    } catch (e) {
      fail(e, "Micro refusé ou indisponible. Autorisez-le dans les réglages du téléphone.");
    }
  }
  const voiceOp = (o: string, captureId: string, file: Blob) => queueAdd({ id: crypto.randomUUID(), owner: o, kind: "audio", at: new Date().toISOString(), payload: { captureId, file }, label: `Enregistrement : ${name}` });
  async function endVoice() {
    setRecording(false);
    await recorder.current?.stop();
    recorder.current = null;
  }
  useEffect(() => { stopRef.current = () => void endVoice(); });

  async function send() {
    setError(null);
    if (!site) return setError("Choisissez un chantier.");
    if (!text.trim() && !files.length && !voices.length && !meeting.current) return setError("Ajoutez une photo, quelques mots ou un enregistrement.");
    if (mode === "meeting" && !consent) return setError("Prévenez d'abord les participants, puis cochez la case.");
    setBusy("Enregistrement sur l'appareil…");
    try {
      const o = owner(), started = meeting.current, id = started ?? crypto.randomUUID();
      if (!started) await op(o, "capture_save", { id, siteId: site, zoneId: zone, kind: mode, text, expected: String(files.length), ...(mode === "meeting" ? { consent: "on" } : {}) }, `Montrer et dire : ${name}`);
      else if (text.trim()) await op(o, "capture_text", { id, text }, `Notes de réunion : ${name}`);
      for (const f of files) await queueShot({ owner: o, siteId: site, zoneId: zone || null, captureId: id, shot: f.shot, label: `${f.shot.original?.video ? "Vidéo" : f.url ? "Photo" : "Fichier"} : ${name}` });
      for (const v of voices) await voiceOp(o, id, v);
      if (ready) await op(o, "capture_understand", { id }, `Analyse : ${name}`, true);
      meeting.current = null;
      const waits = async () => (await queueAll()).some((q) => (q.kind === "photo" || q.kind === "audio" ? q.payload.captureId === id : q.kind === "form" && !q.later && q.payload.fields.id === id));
      let sent = false;
      if (navigator.onLine) {
        setBusy(voices.length || started ? "Envoi et transcription…" : "Envoi…");
        let r = await flush(o);
        // Un envoi déjà en cours a pu partir sans cette fiche.
        if (r.ok && (await waits())) r = await flush(o);
        sent = r.ok && !(await waits());
      }
      const refused = (await rejectedAll()).find((r) => r.label === `Montrer et dire : ${name}` && r.owner === o);
      if (refused) {
        await rejectedRemove(refused.id);
        throw new Error(refused.message);
      }
      if (sent) return router.push(`/capture/${id}`);
      setDone({ id, text: "Fiche gardée sur cet appareil. Elle partira toute seule au retour du réseau." });
      setText("");
      setFiles([]);
      setVoices([]);
      setSeconds(0);
      setConsent(false);
    } catch (e) {
      fail(e, "Cet appareil ne peut pas garder la fiche (navigation privée ou mémoire pleine).");
    } finally {
      setBusy(null);
    }
  }

  const choices = zones.filter((z) => z.siteId === site), locked = !!busy || recording || !!meeting.current;
  return (
    <div className="space-y-4">
      <div role="group" aria-label="Type de fiche" className="grid grid-cols-2 gap-2">
        {([["field", "Sur le chantier", Camera], ["meeting", "Une réunion", Users]] as const).map(([k, l, Icon]) => (
          <button key={k} type="button" disabled={locked} aria-pressed={mode === k} onClick={() => { setMode(k); setSeconds(0); }} className="press flex items-center justify-center gap-2 rounded-xl border border-line-2 px-3 py-3 text-sm font-semibold disabled:opacity-50 aria-pressed:border-brand aria-pressed:bg-brand aria-pressed:text-white"><Icon size={18} aria-hidden />{l}</button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm"><span className="mb-1 block text-xs font-medium text-ink-2">Chantier</span><select value={site} disabled={locked} onChange={(e) => { setSite(e.target.value); setZone(""); }} className={input}>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        {choices.length > 0 && <label className="block text-sm"><span className="mb-1 block text-xs font-medium text-ink-2">Zone</span><select value={zone} disabled={locked} onChange={(e) => setZone(e.target.value)} className={input}><option value="">Tout le chantier</option>{choices.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}</select></label>}
      </div>

      {mode === "meeting" && (
        <label className="flex items-start gap-3 rounded-xl border border-warn-line bg-warn-soft p-3.5 text-sm">
          <input type="checkbox" checked={consent} disabled={locked} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--color-brand)]" />
          <span><b className="font-semibold">J&apos;ai prévenu tous les participants et ils sont d&apos;accord.</b> Le son est transcrit puis effacé. Seul le texte est gardé.</span>
        </label>
      )}

      {speech ? (
        <button type="button" disabled={!!busy || (!recording && seconds >= limit)} onClick={() => void (recording ? endVoice() : startVoice())} className={clsx("press flex min-h-20 w-full items-center justify-center gap-3 rounded-2xl px-4 text-lg font-semibold text-white disabled:opacity-50", recording ? "bg-danger-fill" : "bg-brand")}>
          {recording ? <><Square size={24} fill="currentColor" aria-hidden /> Arrêter · <span className="tabular-nums">{clock(seconds)}</span></> : <><Mic size={26} aria-hidden /> {seconds ? "Continuer à parler" : mode === "meeting" ? "Enregistrer la réunion" : "Appuyer et parler"}</>}
        </button>
      ) : <p className="rounded-xl border border-line bg-soft p-3.5 text-sm">L&apos;enregistrement de la voix n&apos;est pas encore activé. Dictez avec le micro du champ de texte ou du clavier.</p>}
      {recording && mode === "meeting" && <p role="status" className="text-sm">Gardez cet écran ouvert. L&apos;enregistrement est sauvé toutes les deux minutes, {CAPTURE_LIMITS.meetingMinutes} minutes au plus.</p>}
      {!recording && seconds > 0 && <p role="status" className="flex items-center gap-3 text-sm font-medium"><Mic size={16} aria-hidden />{clock(seconds)} enregistrées{mode === "field" && <button type="button" onClick={() => { setVoices([]); setSeconds(0); }} className="font-medium text-danger">Effacer</button>}</p>}
      {!seconds && voices.length > 0 && <p role="status" className="flex items-center gap-3 text-sm font-medium"><Mic size={16} aria-hidden />Son de la vidéo prêt<button type="button" onClick={() => setVoices([])} className="font-medium text-danger">Effacer</button></p>}

      {site && <CameraButton sites={sites.filter((s) => s.id === site)} fixed place={{ siteId: site, zoneId: zone || null }} onShot={(s) => void shoot(s)} className="press flex min-h-14 w-full items-center justify-center gap-2.5 rounded-xl border border-line-2 bg-paper text-[15px] font-semibold hover:bg-soft"><Camera size={22} aria-hidden />Ouvrir l&apos;appareil photo</CameraButton>}
      <div className="grid grid-cols-3 gap-2">
        <label className={big}><Images size={24} aria-hidden />Photos<input type="file" accept="image/*" multiple disabled={!!busy} className="sr-only" onChange={(e) => void pick(e.target.files, e.target)} /></label>
        <label className={big}><Video size={24} aria-hidden />Vidéo<input type="file" accept="video/*" disabled={!!busy} className="sr-only" onChange={(e) => void pick(e.target.files, e.target)} /></label>
        <label className={big}><FileText size={24} aria-hidden />Document<input type="file" accept="application/pdf,.docx,.xlsx,.odt,.ods,.csv,.txt" multiple disabled={!!busy} className="sr-only" onChange={(e) => void pick(e.target.files, e.target)} /></label>
      </div>
      {files.length > 0 && (
        <ul aria-label="Fichiers ajoutés" className="grid grid-cols-4 gap-2 sm:grid-cols-6">
          {files.map((f) => (
            <li key={f.id} className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element -- aperçu local, pas encore envoyé */}
              {f.url ? <img src={f.url} alt={f.shot.name} className="aspect-square w-full rounded-lg border border-line object-cover" /> : <span className="flex aspect-square w-full items-center overflow-hidden rounded-lg border border-line bg-soft p-2 text-xs [overflow-wrap:anywhere]">{f.shot.name}</span>}
              <button type="button" disabled={!!busy} onClick={() => setFiles((x) => x.filter((y) => y.id !== f.id))} aria-label={`Retirer ${f.shot.name}`} className="press absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-night text-white"><X size={16} /></button>
            </li>
          ))}
        </ul>
      )}

      <div className="relative">
        <label className="block text-sm"><span className="mb-1 block text-xs font-medium text-ink-2">{mode === "meeting" ? "Notes" : "Ce que vous voulez dire"}</span>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} maxLength={20_000} placeholder={mode === "meeting" ? "Participants, points importants…" : "« La cloison du séjour est montée, il manque trois rails, prévois la suite jeudi »"} className={`${input} pr-11`} /></label>
        <span className="absolute bottom-3 right-2"><VoiceButton disabled={!!busy} onText={(t) => setText((x) => `${x}${x ? " " : ""}${t}`)} /></span>
      </div>

      {error && <p role="alert" className="text-sm font-medium text-danger">{error}</p>}
      {done && <p role="status" className="rounded-xl border border-ok-line bg-ok-soft p-3.5 text-sm">{done.text} <Link href={`/capture/${done.id}`} className="font-medium text-accent">Ouvrir la fiche</Link></p>}
      <button type="button" disabled={!!busy || recording || !sites.length} onClick={() => void send()} className="press min-h-14 w-full rounded-xl bg-brand px-4 text-base font-semibold text-white disabled:opacity-50">{busy ?? (ready ? "Envoyer et analyser" : "Garder la fiche")}</button>
      {!ready && <p className="text-sm">L&apos;IA n&apos;est pas encore activée. Tout est gardé et pourra être analysé plus tard.</p>}
    </div>
  );
}
