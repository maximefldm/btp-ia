"use client";
/* eslint-disable @next/next/no-img-element */
import { useCallback, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { inkOn, JOBS, type Part, type Picture, type SiteData } from "./data";
import "./site.css";

export type QuoteRequest = { jobs: string[]; details: string; name: string; phone: string; email: string; zip: string; trap: string };
type Send = (r: QuoteRequest) => Promise<{ ok: boolean; message: string }>;

/** « 7 h 30 » et « 24 h » ne se coupent pas en bout de ligne. */
const tight = (t?: string) => t?.replace(/(\d) h\b/g, "$1\u00a0h").replace(/\bh (\d\d)\b/g, "h\u00a0$1");

export function ArtisanSite({ site: given, send }: { site: SiteData; send: Send }) {
  const site = { ...given, reply: tight(given.reply), hours: tight(given.hours), emergency: tight(given.emergency) };
  const [jobs, setJobs] = useState<Part[]>([]);
  const toggle = useCallback((p: Part) => { if (site.jobs.includes(p)) setJobs((l) => (l.includes(p) ? l.filter((x) => x !== p) : [...l, p])); }, [site.jobs]);
  const tel = `tel:${site.phone.replace(/[^+\d]/g, "")}`;
  const ink = inkOn(site.brand);
  const ask = site.freeQuote ? "Obtenir un devis gratuit" : "Demander un devis";
  const ready = [
    site.reply && ["Réponse", site.reply], site.emergency && ["Urgences", site.emergency],
    site.hours && ["Disponible", site.hours], site.freeQuote && ["Devis", "gratuit"],
  ].filter((x): x is [string, string] => !!x);
  const fast = [site.reply && `Réponse ${site.reply}.`, site.emergency && `Urgences ${site.emergency}.`].filter(Boolean).join(" ");

  return (
    <div className="as" data-ink={ink === "#ffffff" ? "light" : "dark"} style={{ "--brand": site.brand, "--ink-brand": ink } as CSSProperties}>
      <header className="as-top">
        <a href="#as-debut" className="as-name">{site.name}{site.trade && <small>{site.trade}{site.city && `, ${site.city}`}</small>}</a>
        <nav aria-label="Le site"><a href="#as-services">Services</a>{site.works.length > 0 && <a href="#as-realisations">Réalisations</a>}{site.reviews.length > 0 && <a href="#as-avis">Avis</a>}<a href="#as-devis">Contact</a></nav>
        {site.payUrl && <a href={site.payUrl} className="as-pay">Payer ma facture</a>}
        <a href={tel} className="as-call">{site.phone}</a>
      </header>

      <main>
        <section className="as-hero" id="as-debut">
          <Photo picture={site.hero} first />
          <div className="as-say">
            <h1>{site.headline}</h1>
            <p>{site.intro}</p>
            {fast && <p className="as-fast">{fast}</p>}
            <div className="as-do"><a className="as-btn" href="#as-devis">{ask}</a><a className="as-btn as-white" href={tel}>Appeler le {site.phone}</a></div>
          </div>
          {!!site.years && <p className="as-years"><b>{site.years}</b><span>{site.years > 1 ? "ans" : "an"}<br />d&apos;expérience</span></p>}
        </section>
        <section className="as-proof">
          {ready.length > 0 && <dl className="as-ready">{ready.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}</dl>}
          {site.quality.length > 0 && (
            <div className="as-quality">
              <h2>La qualité du travail</h2>
              <ul>{site.quality.map((q) => <li key={q.title}><h3>{q.title}</h3><p>{q.text}</p></li>)}</ul>
            </div>
          )}
          {site.facts.length > 0 && <dl className="as-facts">{site.facts.map((f) => <div key={f.label}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}</dl>}
        </section>

        <section className="as-band as-jobs" id="as-services">
          <h2>Nos services</h2>
          <div className="as-services">
            {site.services.map((s, i) => (
              <article className="as-service" key={i}>
                <Photo picture={s.picture} />
                <div><h3>{s.title}</h3><p>{s.text}</p><a href="#as-devis">{ask}</a></div>
              </article>
            ))}
          </div>
          {site.pictureNote && <p className="as-source">{site.pictureNote}</p>}
        </section>

        <div>
          {site.works.length > 0 && (
            <section className="as-band as-works" id="as-realisations">
              <h2>Nos réalisations</h2>
              {site.worksNote && <p className="as-worksnote">{site.worksNote}</p>}
              {site.works.filter((w) => w.before).slice(0, 1).map((w) => <Compare key={w.image} before={w.before!} after={w.image} title={w.title} note={w.note} />)}
              <Rail works={site.works.filter((w, i, l) => !w.before || i !== l.findIndex((x) => x.before))} />
            </section>
          )}
          {site.follow && (
            <section className="as-band as-follow">
              <div><h2>Suivez votre chantier en ligne</h2><p>Chaque client a son espace : devis, avancement, dates et factures.</p></div>
              <ol>
                <li><b>Le devis</b><span>À lire et à signer sur votre téléphone.</span></li>
                <li><b>Le chantier</b><span>L&apos;avancement, les dates et un message direct à l&apos;équipe.</span></li>
                <li><b>Les factures</b><span>Tous vos documents au même endroit.</span></li>
              </ol>
            </section>
          )}
          {site.reviews.length > 0 && (
            <section className="as-band as-reviews" id="as-avis">
              <h2>Avis clients</h2>
              <div className="as-quotes">{site.reviews.map((r) => (
                <figure key={`${r.author}${r.date}`}><div className="as-stars" role="img" aria-label={`${r.stars} sur 5`}>{"★".repeat(r.stars)}<i>{"★".repeat(5 - r.stars)}</i></div><blockquote>{r.text}</blockquote><figcaption>{r.author}{r.date && `, ${r.date}`}</figcaption></figure>
              ))}</div>
              {site.reviewNote && <p className="as-source">{site.reviewNote}</p>}
            </section>
          )}
        </div>

        <section className="as-quote" id="as-devis">
          <div className="as-contact">
            <h2>{ask}</h2>
            <p>Décrivez vos travaux, nous vous rappelons.{site.reply && <b> Réponse {site.reply}.</b>}</p>
            <a href={tel} className="as-phone">{site.phone}</a>
            <a href={`mailto:${site.email}`}>{site.email}</a>
            {site.hours && <span>{site.hours}</span>}
            {site.emergency && <span>Urgences {site.emergency}</span>}
            {site.address && <span>{site.address}</span>}
            {site.area && <span>{site.area}</span>}
          </div>
          <Quote site={site} jobs={jobs} toggle={toggle} send={send} />
        </section>
      </main>

      <footer className="as-foot">
        <div className="as-big">{site.name}</div>
        <div className="as-cols">
          <address><a href={tel}>{site.phone}</a><a href={`mailto:${site.email}`}>{site.email}</a>{site.address && <span>{site.address}</span>}</address>
          <dl>{site.facts.map((f) => <div key={f.label}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}</dl>
          <div className="as-legal">{site.legal.map((l) => <p key={l}>{l}</p>)}</div>
        </div>
      </footer>
      <div className="as-stick"><a href={tel}>Appeler</a><a href="#as-devis">{site.freeQuote ? "Devis gratuit" : "Devis"}</a></div>
    </div>
  );
}

/** Photo qui remplit l'écran. Sur un téléphone, elle est coupée sur les côtés : il en faut une plus large que l'écran. */
function Photo({ picture, first }: { picture: Picture; first?: boolean }) {
  return <img src={picture.src} srcSet={picture.small && `${picture.small} 800w, ${picture.src} 2000w`} sizes="(max-width:820px) 160vw, 100vw" alt={picture.alt} loading={first ? "eager" : "lazy"} fetchPriority={first ? "high" : undefined} decoding="async" />;
}

function Compare({ before, after, title, note }: { before: string; after: string; title: string; note: string }) {
  const [at, setAt] = useState(52);
  return (
    <figure className="as-compare" style={{ "--at": `${at}%` } as CSSProperties}>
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
      const r = await send({ jobs: jobs.map((j) => JOBS[j]), details: get("details"), name: get("name"), phone: get("phone"), email: get("email"), zip: get("zip"), trap: get("site-web") });
      setState(r);
      if (r.ok) form.reset();
    } catch { setState({ ok: false, message: `La demande n'est pas partie. Réessayez, ou appelez le ${site.phone}.` }); }
  }
  return (
    <form className="as-form" onSubmit={submit}>
      <fieldset><legend>Vos travaux</legend>{site.jobs.map((j) => <button type="button" key={j} aria-pressed={jobs.includes(j)} onClick={() => toggle(j)}>{JOBS[j]}</button>)}</fieldset>
      <label>Votre demande<textarea id="as-details" name="details" rows={3} maxLength={2000} required /></label>
      <div className="as-two"><label>Nom<input id="as-nom" name="name" autoComplete="name" maxLength={120} required /></label><label>Code postal<input id="as-cp" name="zip" inputMode="numeric" autoComplete="postal-code" pattern="\d{5}" title="5 chiffres" required /></label></div>
      <div className="as-two"><label>Téléphone<input id="as-tel" name="phone" type="tel" autoComplete="tel" maxLength={30} /></label><label>Email<input id="as-email" name="email" type="email" autoComplete="email" maxLength={200} /></label></div>
      <label className="as-trap" aria-hidden="true">Ne pas remplir<input name="site-web" tabIndex={-1} autoComplete="off" /></label>
      <button className="as-btn" disabled={state.busy}>{state.busy ? "Envoi en cours…" : site.freeQuote ? "Recevoir mon devis gratuit" : "Envoyer ma demande"}</button>
      <p className="as-status" role="status" data-ok={state.ok}>{state.message}</p>
      <small>{site.name} utilise ces informations pour répondre à votre demande, rien d&apos;autre.</small>
    </form>
  );
}
