"use client";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { inkOn, JOBS, type SiteData } from "./data";
import { Stage } from "./stage";
import { CHAPTERS, type Part } from "./steps";
import "./site.css";

export type QuoteRequest = { jobs: string[]; details: string; name: string; phone: string; email: string; zip: string; trap: string };
type Send = (r: QuoteRequest) => Promise<{ ok: boolean; message: string }>;

export function ArtisanSite({ site, send }: { site: SiteData; send: Send }) {
  const root = useRef<HTMLDivElement>(null);
  const [jobs, setJobs] = useState<Part[]>([]);
  const toggle = useCallback((p: Part) => { if (site.jobs.includes(p)) setJobs((l) => (l.includes(p) ? l.filter((x) => x !== p) : [...l, p])); }, [site.jobs]);
  const tel = `tel:${site.phone.replace(/[^+\d]/g, "")}`;
  const ink = inkOn(site.brand);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    el.dataset.js = "";
    const seen = new IntersectionObserver((list) => list.forEach((e) => { if (e.isIntersecting) { (e.target as HTMLElement).dataset.in = ""; } }), { threshold: 0.25 });
    el.querySelectorAll(".as-step,.as-band").forEach((n) => seen.observe(n));
    return () => seen.disconnect();
  }, []);

  return (
    <div ref={root} className="as" data-ink={ink === "#ffffff" ? "light" : "dark"} style={{ "--brand": site.brand, "--ink-day": ink } as CSSProperties}>
      <Stage root={root} brand={site.brand} assets={site.assets ?? "/site-artisan/3d/"} quote={jobs.length ? JOBS[jobs[jobs.length - 1]].pose : "devis"} marked={jobs} onPick={toggle} />
      <header className="as-top">
        <a href="#as-debut" className="as-name">{site.name}{site.trade && <small>{site.trade}{site.city && `, ${site.city}`}</small>}</a>
        <nav aria-label="Le site">{site.works.length > 0 && <a href="#as-realisations">Réalisations</a>}{site.reviews.length > 0 && <a href="#as-avis">Avis</a>}</nav>
        {site.payUrl && <a href={site.payUrl} className="as-call as-pay">Payer ma facture</a>}
        <a href={tel} className="as-call">{site.phone}</a>
      </header>

      <main>
        <section className="as-hero" id="as-debut" data-pose="accueil">
          <div className="as-say">
            <h1>{site.headline}</h1>
            <p>{site.intro}</p>
            <div className="as-do"><a className="as-btn" href="#as-devis">Demander un devis</a><span className="as-turn">Faites tourner la maison</span></div>
          </div>
        </section>
        {site.steps.map((s) => (
          <section className="as-step" id={`as-${s.pose}`} key={s.pose} data-pose={s.pose}>
            <div className="as-say"><h2>{s.title}</h2><p>{s.text}</p></div>
          </section>
        ))}

        <ol className="as-fil" aria-label="Les étapes">{site.steps.map((s) => <li key={s.pose}><a href={`#as-${s.pose}`}>{CHAPTERS[s.pose]}</a></li>)}</ol>
        <div className="as-solid" data-solid>
          {site.works.length > 0 && (
            <section className="as-band as-works" id="as-realisations">
              <h2>Nos derniers chantiers</h2>
              {site.works.filter((w) => w.before).slice(0, 1).map((w) => <Compare key={w.image} before={w.before!} after={w.image} title={w.title} note={w.note} />)}
              <Rail works={site.works.filter((w, i, l) => !w.before || i !== l.findIndex((x) => x.before))} />
            </section>
          )}
          {site.follow && (
            <section className="as-band as-follow">
              <div><h2>Vous savez toujours où en est votre chantier</h2><p>Un espace en ligne à votre nom, depuis votre téléphone. Vous y retrouvez le devis à signer, l&apos;avancement, les dates et les factures.</p></div>
              <ol>
                <li><b>Le devis</b><span>Vous le lisez et le signez depuis votre téléphone.</span></li>
                <li><b>Le chantier</b><span>L&apos;avancement, les dates et un fil pour nous écrire.</span></li>
                <li><b>La fin</b><span>Vos documents et vos factures restent au même endroit.</span></li>
              </ol>
            </section>
          )}
          {site.reviews.length > 0 && (
            <section className="as-band as-reviews" id="as-avis">
              <h2>{site.rating ? `${site.rating.value.toLocaleString("fr-FR", { minimumFractionDigits: 1 })} sur 5, ${site.rating.count} avis Google` : "Ce que disent nos clients"}</h2>
              <div className="as-quotes">{site.reviews.map((r) => (
                <figure key={`${r.author}${r.date}`}><div className="as-stars" role="img" aria-label={`${r.stars} sur 5`}>{"★".repeat(r.stars)}<i>{"★".repeat(5 - r.stars)}</i></div><blockquote>{r.text}</blockquote><figcaption>{r.author}{r.date && `, ${r.date}`}</figcaption></figure>
              ))}</div>
              {site.reviewNote && <p className="as-source">{site.reviewNote}</p>}
            </section>
          )}
        </div>

        <section className="as-quote" id="as-devis" data-pose="devis" data-quote="">
          <Quote site={site} jobs={jobs} toggle={toggle} send={send} />
        </section>
      </main>

      <footer className="as-foot" data-solid>
        <div className="as-big">{site.name}</div>
        <div className="as-cols">
          <address><a href={tel}>{site.phone}</a><a href={`mailto:${site.email}`}>{site.email}</a>{site.address && <span>{site.address}</span>}</address>
          <dl>{site.facts.map((f) => <div key={f.label}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}</dl>
          <div className="as-legal">{site.legal.map((l) => <p key={l}>{l}</p>)}</div>
        </div>
      </footer>
      <a className="as-stick" href={tel}>Appeler {site.name}</a>
    </div>
  );
}

function Compare({ before, after, title, note }: { before: string; after: string; title: string; note: string }) {
  const [at, setAt] = useState(52);
  return (
    <figure className="as-compare" style={{ "--at": `${at}%` } as CSSProperties}>
      {/* eslint-disable @next/next/no-img-element */}
      <div className="as-pair">
        <img src={after} alt={`${title}, après travaux`} loading="lazy" />
        <img src={before} alt={`${title}, avant travaux`} loading="lazy" className="as-before" />
        <span className="as-tag">Avant</span><span className="as-tag as-right">Après</span>
        <input type="range" min={0} max={100} value={at} onChange={(e) => setAt(Number(e.target.value))} aria-label="Comparer avant et après" />
        <i className="as-bar" aria-hidden="true" />
      </div>
      <figcaption><b>{title}</b><span>{note}</span></figcaption>
    </figure>
  );
}

function Rail({ works }: { works: SiteData["works"] }) {
  const rail = useRef<HTMLDivElement>(null);
  if (!works.length) return null;
  const go = (d: number) => rail.current?.scrollBy({ left: d * rail.current.clientWidth * 0.7, behavior: "smooth" });
  return (
    <div className="as-railbox">
      <div className="as-rail" ref={rail} tabIndex={0} role="group" aria-label="Photos de chantiers">
        {works.map((w) => <figure key={w.image}><img src={w.image} alt={w.title} loading="lazy" /><figcaption><b>{w.title}</b><span>{w.note}</span></figcaption></figure>)}
      </div>
      <div className="as-arrows"><button type="button" onClick={() => go(-1)} aria-label="Photos précédentes">←</button><button type="button" onClick={() => go(1)} aria-label="Photos suivantes">→</button></div>
    </div>
  );
}

function Quote({ site, jobs, toggle, send }: { site: SiteData; jobs: Part[]; toggle: (p: Part) => void; send: Send }) {
  const [state, setState] = useState<{ busy?: boolean; ok?: boolean; message?: string }>({});
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget, d = new FormData(form), get = (k: string) => String(d.get(k) ?? "").trim();
    if (!get("phone") && !get("email")) return setState({ ok: false, message: "Laissez un téléphone ou un email, pour qu'on puisse vous répondre." });
    setState({ busy: true });
    try {
      const r = await send({ jobs: jobs.map((j) => JOBS[j].label), details: get("details"), name: get("name"), phone: get("phone"), email: get("email"), zip: get("zip"), trap: get("site-web") });
      setState(r);
      if (r.ok) form.reset();
    } catch { setState({ ok: false, message: `La demande n'est pas partie. Réessayez, ou appelez le ${site.phone}.` }); }
  }
  return (
    <form className="as-form" onSubmit={submit} data-solid>
      <h2>Touchez la maison là où vous avez des travaux</h2>
      <fieldset><legend>Ou choisissez ici</legend>{site.jobs.map((j) => <button type="button" key={j} aria-pressed={jobs.includes(j)} onClick={() => toggle(j)}>{JOBS[j].label}</button>)}</fieldset>
      <label>Votre projet en quelques mots<textarea id="as-details" name="details" rows={3} maxLength={2000} required /></label>
      <div className="as-two"><label>Nom<input id="as-nom" name="name" autoComplete="name" maxLength={120} required /></label><label>Code postal<input id="as-cp" name="zip" inputMode="numeric" autoComplete="postal-code" pattern="\d{5}" title="5 chiffres" required /></label></div>
      <div className="as-two"><label>Téléphone<input id="as-tel" name="phone" type="tel" autoComplete="tel" maxLength={30} /></label><label>Email<input id="as-email" name="email" type="email" autoComplete="email" maxLength={200} /></label></div>
      <label className="as-trap" aria-hidden="true">Ne pas remplir<input name="site-web" tabIndex={-1} autoComplete="off" /></label>
      <button className="as-btn" disabled={state.busy}>{state.busy ? "Envoi en cours…" : "Envoyer ma demande"}</button>
      <p className="as-status" role="status" data-ok={state.ok}>{state.message}</p>
      <small>{site.name} utilise ces informations pour répondre à votre demande, rien d&apos;autre.</small>
    </form>
  );
}
