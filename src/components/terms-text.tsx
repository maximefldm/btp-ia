import Link from "@/components/link";
import type { TermsBlock, TermsPart } from "@/lib/terms-text";

/** **gras** et [lien](adresse), rien d'autre. */
function Inline({ text }: { text: string }) {
  return text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/).map((t, i) => {
    if (t.startsWith("**")) return <b key={i} className="font-semibold">{t.slice(2, -2)}</b>;
    const l = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(t);
    if (!l) return t;
    return l[2].startsWith("/") ? <Link key={i} href={l[2]} className="text-accent underline">{l[1]}</Link> : <a key={i} href={l[2]} target="_blank" rel="noopener noreferrer" className="text-accent underline">{l[1]}</a>;
  });
}

function Block({ b }: { b: TermsBlock }) {
  if (typeof b === "string") return <p className="mt-2"><Inline text={b} /></p>;
  if ("items" in b) {
    const items = b.items.map((t) => <li key={t}><Inline text={t} /></li>);
    return b.ordered ? <ol className="mt-2 list-decimal pl-5">{items}</ol> : <ul className="mt-2">{items}</ul>;
  }
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="w-full text-left">
        <thead><tr>{b.head.map((h) => <th key={h} scope="col" className="border-b border-line py-1.5 pr-3 font-semibold">{h}</th>)}</tr></thead>
        <tbody>{b.rows.map((r) => <tr key={r[0]} className="border-b border-line align-top">{r.map((c, i) => <td key={i} className="py-1.5 pr-3"><Inline text={c} /></td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

export function TermsText({ parts }: { parts: TermsPart[] }) {
  return parts.map((p, i) => (
    <div key={p.id} id={p.id} className="scroll-mt-6">
      <h2 className="text-lg!">{i + 1}. {p.title}</h2>
      {p.intro && <p><Inline text={p.intro} /></p>}
      {p.sections.map((s) => (
        <section key={s.n} id={`a${s.n}`} className="mt-5 scroll-mt-6">
          <h3 className="text-base font-semibold">{s.n} {s.title}</h3>
          {s.body.map((b, k) => <Block key={k} b={b} />)}
        </section>
      ))}
    </div>
  ));
}
