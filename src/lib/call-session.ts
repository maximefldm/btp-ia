/**
 * Un appel vu d'un appareil. Le serveur ne sert qu'à la mise en relation (/api/calls) ; la voix et l'image vont
 * directement d'un appareil à l'autre, chiffrées. Une coupure (Wi-Fi vers 4G, tunnel) relance la liaison sans raccrocher.
 */
import { PhraseListener } from "./call-listen";
import type { LiveNotes, NoteMove } from "./call-notes";
import { RING_SECONDS, type CallTarget } from "./calls";

export type CallPhase = "preparing" | "ringing" | "connecting" | "active" | "lost" | "ended";
export interface CallView {
  phase: CallPhase;
  /** Ce qui est affiché une fois l'appel fini. null : on ferme sans rien dire. */
  reason: string | null;
  muted: boolean;
  camera: boolean;
  /** Caméra arrière ou avant : l'image avant est affichée en miroir. */
  back: boolean;
  remoteCamera: boolean;
  remoteMuted: boolean;
  since: number | null;
  local: MediaStream | null;
  remote: MediaStream | null;
  /** Appel écrit : où en est l'accord des deux personnes, et ce qui a été dit. */
  notes: (LiveNotes & { lost: number }) | null;
}

const GATHER_MS = 2500;
const LOST_MS = 35_000;
const RESTART_MS = 8000;
const CONNECT_MS = 25_000;
const VIDEO_KBPS = 1500;

class Refused extends Error {
  constructor(message: string, public status = 0) {
    super(message);
  }
}

async function api<T>(path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/calls${path}`, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) } : { signal: AbortSignal.timeout(10_000) });
  } catch {
    throw new Refused("Pas de réseau");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Refused(data.error ?? "Appel impossible", res.status);
  return data as T;
}

const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const camera = (back: boolean): MediaTrackConstraints => ({ facingMode: { ideal: back ? "environment" : "user" }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24, max: 30 } });

async function openMedia(video: boolean, back: boolean) {
  if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === "undefined") throw new Refused("Ce navigateur ne permet pas les appels");
  const audio: MediaTrackConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  try {
    return await navigator.mediaDevices.getUserMedia({ audio, video: video && camera(back) });
  } catch (e) {
    // Caméra absente ou refusée : l'appel part quand même avec la voix.
    if (video) {
      const voice = await navigator.mediaDevices.getUserMedia({ audio }).catch(() => null);
      if (voice) return voice;
    }
    const name = (e as DOMException).name;
    throw new Refused(name === "NotFoundError" ? "Aucun micro trouvé sur cet appareil" : name === "NotReadableError" ? "Le micro est utilisé par une autre application" : "Micro refusé : autorisez-le dans les réglages de l'appareil, puis rappelez");
  }
}

export class CallSession {
  view: CallView = { phase: "preparing", reason: null, muted: false, camera: false, back: false, remoteCamera: false, remoteMuted: false, since: null, local: null, remote: null, notes: null };
  readonly caller: boolean;
  private id: string | null;
  private device = crypto.randomUUID();
  private pc: RTCPeerConnection | null = null;
  private state: RTCDataChannel | null = null;
  private offerRev = 0;
  private answerRev = 0;
  private lostAt = 0;
  private restartAt = 0;
  private acceptedAt = 0;
  private startedAt = Date.now();
  private over = false;
  private sound: AudioContext | null = null;
  private listener: PhraseListener | null = null;
  private wake: () => void = () => {};

  constructor(private target: { to?: string; id?: string }, private changed: () => void) {
    this.caller = !target.id;
    this.id = target.id ?? null;
  }

  get callId() {
    return this.id;
  }

  private set(v: Partial<CallView>) {
    this.view = { ...this.view, ...v };
    this.changed();
  }

  /** Appelle un collègue. À lancer depuis un appui : le navigateur demande alors le micro. */
  async dial(t: CallTarget) {
    try {
      await this.open(t.video, false);
      if (this.over) return;
      const r = await api<{ id: string; busy: boolean; iceServers: RTCIceServer[] }>("", { to: t.to, video: t.video, device: this.device });
      this.id = r.id;
      if (r.busy) return this.close(`${t.name} est déjà en appel. Votre appel lui est signalé.`);
      if (this.over) return void this.hangUp(); // raccroché pendant la préparation
      this.startedAt = Date.now();
      this.set({ phase: "ringing" });
      const pc = this.connect(r.iceServers);
      const [voice] = this.view.local!.getAudioTracks();
      const [image] = this.view.local!.getVideoTracks();
      pc.addTransceiver(voice, { direction: "sendrecv", streams: [this.view.local!] });
      pc.addTransceiver(image ?? "video", { direction: "sendrecv", streams: [this.view.local!] });
      await this.offer(false);
      void this.follow();
    } catch (e) {
      this.fail(e);
    }
  }

  /** Décroche. */
  async answer(video: boolean) {
    try {
      await this.open(video, false);
      if (this.over) return;
      const r = await api<{ iceServers: RTCIceServer[] }>(`/${this.id}`, { action: "accept", device: this.device });
      if (this.over) return void this.hangUp();
      this.acceptedAt = Date.now();
      this.set({ phase: "connecting" });
      this.connect(r.iceServers);
      void this.follow();
    } catch (e) {
      this.fail(e);
    }
  }

  private async open(video: boolean, back: boolean) {
    const local = await openMedia(video, back);
    if (this.over) return local.getTracks().forEach((t) => t.stop());
    this.set({ local, camera: local.getVideoTracks().length > 0, back });
  }

  private connect(iceServers: RTCIceServer[]) {
    const pc = (this.pc = new RTCPeerConnection({ iceServers, bundlePolicy: "max-bundle" }));
    const remote = new MediaStream();
    pc.ontrack = (e) => {
      remote.addTrack(e.track);
      this.set({ remote });
    };
    // Petit canal direct : caméra et micro de l'autre, et raccroché immédiat.
    const ch = (this.state = pc.createDataChannel("etat", { negotiated: true, id: 1 }));
    ch.onopen = () => this.tell();
    ch.onmessage = (e) => {
      try {
        const m = JSON.parse(e.data) as { camera?: boolean; muted?: boolean; bye?: boolean; notes?: boolean };
        if (m.notes) return this.wake(); // du nouveau sur le serveur : on relit tout de suite
        if (m.bye) return this.close("Appel terminé");
        this.set({ remoteCamera: !!m.camera, remoteMuted: !!m.muted });
      } catch {}
    };
    pc.onconnectionstatechange = () => {
      if (this.over) return;
      if (pc.connectionState === "connected") {
        this.lostAt = 0;
        this.set({ phase: "active", since: this.view.since ?? Date.now() });
        void this.cap();
      } else if (["disconnected", "failed"].includes(pc.connectionState) && this.view.since) {
        this.lostAt ||= Date.now();
        // Une micro-coupure se répare seule : on ne relance qu'après deux secondes, ou tout de suite si la liaison est morte.
        this.restartAt = pc.connectionState === "failed" ? 0 : Date.now() + 2000;
        this.set({ phase: "lost" });
      }
    };
    return pc;
  }

  /** Attend les adresses de l'appareil, puis envoie la description en une seule fois. */
  private async send(rev: number) {
    const pc = this.pc!;
    if (pc.iceGatheringState !== "complete")
      await Promise.race([sleep(GATHER_MS), new Promise<void>((ok) => pc.addEventListener("icegatheringstatechange", () => pc.iceGatheringState === "complete" && ok()))]);
    if (this.over) return;
    await api(`/${this.id}`, { action: "sdp", device: this.device, rev, sdp: pc.localDescription!.sdp });
  }

  private async offer(iceRestart: boolean) {
    const rev = ++this.offerRev;
    this.restartAt = Date.now() + RESTART_MS;
    await this.pc!.setLocalDescription(await this.pc!.createOffer({ iceRestart }));
    await this.send(rev);
  }

  private async reply(rev: number, sdp: string) {
    const pc = this.pc!;
    await pc.setRemoteDescription({ type: "offer", sdp });
    if (!this.answerRev) {
      const [voice, image] = pc.getTransceivers();
      await voice.sender.replaceTrack(this.view.local!.getAudioTracks()[0]);
      voice.direction = "sendrecv";
      if (image) {
        await image.sender.replaceTrack(this.view.local!.getVideoTracks()[0] ?? null);
        image.direction = "sendrecv";
      }
    }
    await pc.setLocalDescription(await pc.createAnswer());
    await this.send(rev);
    this.answerRev = rev; // seulement une fois envoyée : sinon elle sera refaite au passage suivant
  }

  /** Suit l'appel jusqu'à sa fin : relevé rapide pendant la mise en relation, lent ensuite. */
  private async follow() {
    while (!this.over) {
      try {
        const s = await api<{ status: string; rev?: number; sdp?: string | null; notes?: LiveNotes | null }>(`/${this.id}?device=${this.device}&from=${this.view.notes?.lines.length ?? 0}`);
        if (this.over) return;
        if (s.notes) this.followNotes(s.notes);
        if (s.status === "declined") return this.close("Appel refusé");
        if (s.status === "missed") return this.close("Pas de réponse");
        if (s.status === "elsewhere") return this.close("Appel pris sur un autre appareil");
        if (s.status === "ended") return this.close("Appel terminé");
        if (this.caller) {
          if (s.status === "active" && !this.acceptedAt) {
            this.acceptedAt = Date.now();
            this.set({ phase: "connecting" });
          }
          if (s.sdp && s.rev === this.offerRev && s.rev !== this.answerRev && this.pc!.signalingState === "have-local-offer") {
            await this.pc!.setRemoteDescription({ type: "answer", sdp: s.sdp });
            this.answerRev = s.rev;
          }
          if (this.view.phase === "ringing" && Date.now() - this.startedAt > RING_SECONDS * 1000) {
            await api(`/${this.id}`, { action: "end", device: this.device }).catch(() => {});
            return this.close("Pas de réponse. Votre appel lui est signalé.");
          }
          if (this.lostAt && Date.now() > this.restartAt) await this.offer(true);
        } else if (s.sdp && s.rev && s.rev !== this.answerRev) await this.reply(s.rev, s.sdp);
      } catch (e) {
        // Session fermée ou appel effacé : inutile d'insister. Sans réseau, on continue d'essayer.
        if (e instanceof Refused && [401, 403, 404].includes(e.status)) return this.close("Appel terminé");
        if (!(e instanceof Refused)) console.error("[appel]", e);
      }
      if (this.lostAt && Date.now() - this.lostAt > LOST_MS) return this.drop("La liaison est coupée");
      if (!this.view.since && this.acceptedAt && Date.now() - this.acceptedAt > CONNECT_MS) return this.drop("La liaison n'a pas pu s'établir. Essayez en Wi-Fi, ou rappelez.");
      const pause = this.view.phase !== "active" ? 1000 : this.view.notes?.status === "on" ? 2500 : 4000;
      await Promise.race([sleep(pause), new Promise<void>((ok) => (this.wake = ok))]);
    }
  }

  private drop(reason: string) {
    void this.tellServer();
    this.close(reason);
  }

  // ---------- Appel écrit ----------

  /** Propose d'écrire l'appel, accepte, refuse ou arrête. À lancer depuis un appui : l'iPhone n'ouvre l'écoute qu'à ce moment. Renvoie un message en cas de refus. */
  async moveNotes(move: NoteMove): Promise<string | null> {
    if (move === "ask" || move === "accept") {
      this.sound ??= new AudioContext();
      void this.sound.resume().catch(() => {});
    } else this.hush(false); // l'écoute s'arrête à l'appui, sans attendre le serveur
    try {
      await api(`/${this.id}/notes`, { device: this.device, move });
      return null;
    } catch (e) {
      return e instanceof Refused ? e.message : "Erreur technique";
    } finally {
      this.poke();
      this.wake();
    }
  }

  private poke() {
    if (this.state?.readyState === "open") this.state.send(JSON.stringify({ notes: true }));
  }

  private followNotes(n: LiveNotes) {
    const old = this.view.notes, lines = [...(old?.lines ?? []), ...n.lines];
    if (!old || old.status !== n.status || old.mine !== n.mine || n.lines.length) this.set({ notes: { ...n, lines, lost: old?.lost ?? 0 } });
    const voice = this.view.local?.getAudioTracks()[0];
    if (n.status === "on" && !this.listener && this.sound && voice) this.listener = new PhraseListener(this.sound, voice, (wav, at) => void this.hear(wav, at));
    else if (n.status !== "on") this.hush(false);
  }

  private hush(flush: boolean) {
    this.listener?.close(flush);
    this.listener = null;
  }

  /** Envoie une phrase. Une panne passagère se réessaie ; sinon la personne voit qu'il en manque une. */
  private async hear(wav: File, startedAt: number) {
    for (let i = 0; i < 3; i++) {
      if (i) await sleep(1500 * i);
      const fd = new FormData();
      fd.set("audio", wav);
      fd.set("device", this.device);
      fd.set("ago", String(Date.now() - startedAt));
      const res = await fetch(`/api/calls/${this.id}/voice`, { method: "POST", body: fd, signal: AbortSignal.timeout(45_000) }).catch(() => null);
      if (res?.ok) {
        this.poke();
        return this.wake();
      }
      if (res?.status === 409) return; // l'accord a été retiré
      if (res && res.status < 500) break;
    }
    if (this.view.notes) this.set({ notes: { ...this.view.notes, lost: this.view.notes.lost + 1 } });
  }

  private tell(extra?: { bye: true }) {
    if (this.state?.readyState === "open") this.state.send(JSON.stringify({ camera: this.view.camera, muted: this.view.muted, ...extra }));
  }

  /** Débit de l'image plafonné : net pour montrer un défaut, sans vider le forfait. */
  private async cap() {
    const sender = this.pc?.getTransceivers()[1]?.sender;
    const p = sender?.getParameters();
    if (!sender || !p?.encodings?.length) return;
    p.encodings[0].maxBitrate = VIDEO_KBPS * 1000;
    await sender.setParameters(p).catch(() => {});
  }

  mute(muted: boolean) {
    this.view.local?.getAudioTracks().forEach((t) => (t.enabled = !muted));
    this.set({ muted });
    this.tell();
  }

  /** Allume, éteint ou retourne la caméra en cours d'appel. Renvoie un message si la caméra est refusée. */
  async setCamera(on: boolean, back = this.view.back): Promise<string | null> {
    const local = this.view.local;
    const sender = this.pc?.getTransceivers()[1]?.sender;
    if (!local || !sender) return null;
    // Un téléphone n'ouvre qu'une caméra à la fois : la précédente est coupée d'abord.
    for (const t of local.getVideoTracks()) {
      t.stop();
      local.removeTrack(t);
    }
    let problem: string | null = null;
    let track: MediaStreamTrack | null = null;
    if (on) {
      try {
        track = (await navigator.mediaDevices.getUserMedia({ video: camera(back) })).getVideoTracks()[0];
      } catch {
        problem = "Caméra refusée ou absente";
      }
    }
    if (this.over) return track?.stop(), null;
    if (track) local.addTrack(track);
    await sender.replaceTrack(track).catch(() => {});
    // Nouvel objet : la balise vidéo reprend la nouvelle image.
    this.set({ local: new MediaStream(local.getTracks()), camera: !!track, back });
    this.tell();
    return problem;
  }

  private tellServer() {
    if (!this.id) return;
    const body = JSON.stringify({ action: "end", device: this.device });
    // Part même si la page se ferme.
    return fetch(`/api/calls/${this.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => {});
  }

  /** Raccroche ou refuse. */
  async hangUp() {
    this.tell({ bye: true });
    const sent = this.tellServer();
    this.close(null);
    await sent;
  }

  private fail(e: unknown) {
    if (!(e instanceof Refused)) console.error("[appel]", e);
    void this.tellServer();
    this.close(e instanceof Refused ? e.message : "Appel impossible");
  }

  private close(reason: string | null) {
    if (this.over && this.view.phase === "ended") return;
    this.over = true;
    this.hush(this.view.notes?.status === "on");
    this.wake();
    // Le son déjà capté doit encore être converti.
    setTimeout(() => void this.sound?.close().catch(() => {}), 3000);
    this.view.local?.getTracks().forEach((t) => t.stop());
    const pc = this.pc;
    if (pc) {
      pc.onconnectionstatechange = null;
      // Le mot de la fin part avant la fermeture.
      setTimeout(() => pc.close(), 300);
    }
    this.set({ phase: "ended", reason, local: null, remote: null });
  }
}
