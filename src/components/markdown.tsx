import { Fragment, type ReactNode } from "react";
import Link from "@/components/link";

/** Texte de l'assistant mis en forme : titres, listes, tableaux, gras, liens. Rien n'est interprété comme du HTML. */
export function Markdown({ text }: { text: string }) {
  const rows = text.replace(/\r/g, "").split("\n");
  const out: ReactNode[] = [];
  for (let i = 0; i < rows.length; ) {
    const l = rows[i];
    if (!l.trim()) { i++; continue; }
    if (/^\s*```/.test(l)) {
      const code: string[] = [];
      for (i++; i < rows.length && !/^\s*```/.test(rows[i]); i++) code.push(rows[i]);
      i++;
      out.push(<pre key={i} className="overflow-x-auto rounded-xl bg-soft p-3 text-sm">{code.join("\n")}</pre>);
      continue;
    }
    const h = l.match(/^#{1,4}\s+(.*)/);
    if (h) { out.push(<h3 key={i} className="pt-1 text-[1.05em] font-semibold">{inline(h[1])}</h3>); i++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { out.push(<hr key={i} className="border-line" />); i++; continue; }
    if (/^\s*\|/.test(l) && /^\s*\|?[\s:|-]+\|?\s*$/.test(rows[i + 1] ?? "")) {
      const cells = (s: string) => s.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      const head = cells(l), body: string[][] = [];
      const right = cells(rows[i + 1]).map((c) => c.endsWith(":"));
      for (i += 2; i < rows.length && /^\s*\|/.test(rows[i]); i++) body.push(cells(rows[i]));
      out.push(
        <div key={i} className="overflow-x-auto rounded-xl border border-line"><table className="w-full text-sm">
          <thead className="bg-soft text-left"><tr>{head.map((c, k) => <th key={k} className={`px-3 py-2 font-semibold ${right[k] ? "text-right" : ""}`}>{inline(c)}</th>)}</tr></thead>
          <tbody className="divide-y divide-line">{body.map((r, n) => <tr key={n}>{head.map((_, k) => <td key={k} className={`px-3 py-2 tabular-nums ${right[k] ? "text-right" : ""}`}>{inline(r[k] ?? "")}</td>)}</tr>)}</tbody>
        </table></div>);
      continue;
    }
    const item = /^\s*(?:[-*•]|(\d+)[.)])\s+(.*)/;
    const first = l.match(item);
    if (first) {
      const list: string[] = [];
      for (let m; i < rows.length && ((m = rows[i].match(item)) || (/^\s{2,}\S/.test(rows[i]) && list.length)); i++) m ? list.push(m[2]) : (list[list.length - 1] += ` ${rows[i].trim()}`);
      const L = first[1] ? "ol" : "ul";
      out.push(<L key={i} className={`space-y-1.5 pl-5 ${first[1] ? "list-decimal" : "list-disc"} marker:text-accent`} {...(first[1] && { start: Number(first[1]) })}>{list.map((x, k) => <li key={k} className="pl-1">{inline(x)}</li>)}</L>);
      continue;
    }
    const p: string[] = [];
    for (; i < rows.length && rows[i].trim() && (!p.length || !(item.test(rows[i]) || /^(#{1,4}\s|\s*\||\s*```)/.test(rows[i]))); i++) p.push(rows[i]);
    out.push(<p key={i}>{p.map((x, k) => <Fragment key={k}>{k > 0 && <br />}{inline(x)}</Fragment>)}</p>);
  }
  return <div className="space-y-3 [overflow-wrap:anywhere]">{out}</div>;
}

function inline(s: string): ReactNode[] {
  return s.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\)|(?<![\w*])\*[^*\s][^*]*\*(?!\w))/g).map((t, i) => {
    if (/^\*\*.+\*\*$/.test(t)) return <strong key={i} className="font-semibold text-ink">{t.slice(2, -2)}</strong>;
    if (/^`.+`$/.test(t)) return <code key={i} className="rounded bg-soft px-1">{t.slice(1, -1)}</code>;
    const a = t.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
    if (a) {
      const cls = "font-medium text-accent underline underline-offset-4";
      if (/^\/(?!\/)/.test(a[2])) return <Link key={i} href={a[2]} className={cls}>{a[1]}</Link>;
      return /^https:\/\//.test(a[2]) ? <a key={i} href={a[2]} target="_blank" rel="noopener noreferrer" className={cls}>{a[1]}</a> : a[1];
    }
    if (/^\*[^*]+\*$/.test(t)) return <em key={i}>{t.slice(1, -1)}</em>;
    return t;
  });
}
