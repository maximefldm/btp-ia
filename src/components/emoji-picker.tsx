"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import clsx from "clsx";
import { Clock3, Coffee, Flag, HardHat, Heart, Leaf, Lightbulb, Plane, Search, Smile, Trophy } from "lucide-react";
import { withTone } from "@/lib/messages";
import { Emoji } from "./emoji";

/** Emoji, nom, mots-clés sans accents, 1 si la couleur de peau se choisit. */
type Entry = [string, string, string, number?];
const SITE = "👷 🏗️ 🚧 🧱 🔨 🛠️ 🔧 🪛 🪚 🔩 ⚒️ ⛏️ 🪜 🧰 📐 📏 🏠 🏢 🚪 🪟 🚿 🔌 💡 🚚 🚜 🦺 🥾 🧤 ⚠️ 📦 📋 📸 📅 📞 💶 ✅ ❌ 👍 💪 🔥".split(" ");
const GROUPS = [["Smileys et personnes", Smile], ["Nature", Leaf], ["Nourriture", Coffee], ["Activités", Trophy], ["Voyages et lieux", Plane], ["Objets", Lightbulb], ["Symboles", Heart], ["Drapeaux", Flag]] as const;
const RECENT = "btp-emojis", TONE = "btp-emoji-peau";
const stored = (k: string) => { try { return localStorage.getItem(k) ?? ""; } catch { return ""; } };
const store = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* navigation privée */ } };
const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/** Tous les emojis : récents, chantier, puis les familles du clavier du téléphone. Affiché seulement après un clic. */
export function EmojiPicker({ onPick, className }: { onPick: (emoji: string) => void; className?: string }) {
  const [data, setData] = useState<Entry[][] | null>(null);
  const [failed, setFailed] = useState(false);
  const [q, setQ] = useState("");
  const [tone, setTone] = useState(() => Number(stored(TONE)) || 0);
  const [tones, setTones] = useState(false);
  const [recent] = useState(() => stored(RECENT).split(" ").filter(Boolean));
  const [at, setAt] = useState("");
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { import("@/lib/emoji-data.json").then((m) => setData(m.default as unknown as Entry[][]), () => setFailed(true)); }, []);

  const sections = useMemo(() => {
    if (!data) return [];
    const by = new Map(data.flat().map((e) => [e[0], e]));
    const site = SITE.flatMap((e) => { const x = by.get(e); return x ? [x] : []; });
    return [
      ...(recent.length ? [{ name: "Récents", Icon: Clock3, list: recent.map((e): Entry => [e, by.get(e)?.[1] ?? e, ""]) }] : []),
      { name: "Chantier", Icon: HardHat, list: site },
      ...data.map((list, i) => ({ name: GROUPS[i][0], Icon: GROUPS[i][1], list })),
    ];
  }, [data, recent]);
  const words = plain(q).split(/\s+/).filter(Boolean);
  const hits = words.length && data ? data.flat().filter((e) => words.every((w) => e[2].split(" ").some((x) => x.startsWith(w)))).slice(0, 120) : null;

  function pick(e: string) {
    store(RECENT, [e, ...stored(RECENT).split(" ").filter((x) => x && x !== e)].slice(0, 24).join(" "));
    onPick(e);
  }
  const grid = (list: Entry[]) => (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))]">
      {list.map((e) => { const v = e[3] ? withTone(e[0], tone) : e[0]; return <button key={e[0]} type="button" onClick={() => pick(v)} aria-label={e[1]} title={e[1]} className="flex h-11 items-center justify-center rounded-lg text-[1.65rem] leading-none hover:bg-soft"><Emoji e={v} /></button>; })}
    </div>
  );
  return (
    <div className={clsx("flex min-h-0 flex-col", className)}>
      <div className="flex shrink-0 items-center gap-2 p-2.5 pb-2">
        <label className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-full bg-soft px-3.5 focus-within:outline-2 focus-within:outline-accent">
          <Search size={16} className="shrink-0 text-muted" aria-hidden />
          <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (hits?.[0]) pick(hits[0][3] ? withTone(hits[0][0], tone) : hits[0][0]); } }} maxLength={40} autoComplete="off" placeholder="Rechercher un emoji" aria-label="Rechercher un emoji" className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted md:text-sm" />
        </label>
        <button type="button" onClick={() => setTones(!tones)} aria-expanded={tones} aria-label="Couleur de peau" title="Couleur de peau" className="press flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[1.4rem] leading-none hover:bg-soft"><Emoji e={withTone("✋", tone)} /></button>
      </div>
      {tones && (
        <div role="group" aria-label="Couleur de peau" className="flex shrink-0 justify-around border-b border-line px-2 pb-2">
          {[0, 1, 2, 3, 4, 5].map((n) => <button key={n} type="button" aria-pressed={tone === n} aria-label={["Jaune", "Claire", "Moyennement claire", "Légèrement mate", "Mate", "Foncée"][n]} onClick={() => { setTone(n); store(TONE, String(n)); setTones(false); }} className={clsx("flex h-11 w-11 items-center justify-center rounded-full text-[1.65rem] leading-none", tone === n ? "bg-accent-soft" : "hover:bg-soft")}><Emoji e={withTone("✋", n)} /></button>)}
        </div>
      )}
      <div ref={box} className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-2"
        onScroll={(e) => { const top = e.currentTarget.scrollTop + 30; let name = ""; for (const s of e.currentTarget.querySelectorAll<HTMLElement>("section")) if (s.offsetTop <= top) name = s.dataset.name!; setAt(name); }}>
        {failed && <p role="alert" className="p-6 text-center text-sm text-muted">Emojis indisponibles. Vérifiez le réseau.</p>}
        {hits ? (hits.length ? grid(hits) : <p className="p-6 text-center text-sm text-muted">Aucun emoji pour « {q.trim()} ».</p>)
          : sections.map((s) => (
            <section key={s.name} data-name={s.name} aria-label={s.name} className="[content-visibility:auto]" style={{ containIntrinsicSize: `auto ${Math.ceil(s.list.length / 7) * 44 + 32}px` }}>
              <h3 className="px-1.5 pb-1 pt-2.5 text-[13px] font-semibold text-muted">{s.name}</h3>
              {grid(s.list)}
            </section>
          ))}
      </div>
      {!hits && sections.length > 0 && (
        <div role="group" aria-label="Familles" className="flex shrink-0 justify-between border-t border-line px-1.5 py-1">
          {sections.map((s, i) => <button key={s.name} type="button" aria-label={s.name} title={s.name} aria-current={(at || sections[0].name) === s.name || undefined} onClick={() => { const el = box.current!.querySelectorAll<HTMLElement>("section")[i]; box.current!.scrollTop = el.offsetTop; }} className={clsx("flex h-9 min-w-0 flex-1 items-center justify-center rounded-lg", (at || sections[0].name) === s.name ? "bg-accent-soft text-accent" : "text-muted hover:text-ink")}><s.Icon size={18} aria-hidden /></button>)}
        </div>
      )}
    </div>
  );
}

/** Bouton de la saisie, sur ordinateur. Sur téléphone, le clavier a déjà ses emojis. */
export function EmojiButton({ onPick }: { onPick: (emoji: string) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  return (
    <div ref={box} className="shrink-0 pointer-coarse:hidden" onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-label="Emojis" title="Emojis" className={clsx("press flex h-12 w-10 items-center justify-center rounded-full", open ? "text-accent" : "text-muted hover:text-ink")}><Smile size={22} aria-hidden /></button>
      {open && <EmojiPicker onPick={onPick} className="absolute bottom-[calc(100%+0.5rem)] left-0 z-20 h-96 max-h-[60dvh] w-92 max-w-full rounded-2xl border border-line-2 bg-paper shadow-2xl" />}
    </div>
  );
}

/** Place un emoji à l'endroit du curseur. */
export function insertAt(el: HTMLTextAreaElement | null, text: string, emoji: string, set: (v: string) => void) {
  const from = el?.selectionStart ?? text.length, to = el?.selectionEnd ?? from;
  set(text.slice(0, from) + emoji + text.slice(to));
  requestAnimationFrame(() => el?.setSelectionRange(from + emoji.length, from + emoji.length));
}
