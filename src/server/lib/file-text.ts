import "server-only";
import { strFromU8, unzipSync } from "fflate";
import { AppError } from "./errors";

/** Texte d'un document Word, Excel, OpenDocument, CSV ou texte brut. null : format sans texte à lire. */
const MAX_XML = 30_000_000;
const MAX_TEXT = 60_000;
const entities = (s: string) => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(lt|gt|amp|quot|apos));/gi, (_, d, h, n) => (d || h ? String.fromCodePoint(Math.min(0x10ffff, parseInt(d ?? h, d ? 10 : 16))) : { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" }[(n as string).toLowerCase()]!));
const strip = (xml: string) => entities(xml.replace(/<[^>]+>/g, "")).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

/** N'ouvre que les fichiers utiles. Une archive piégée annonce une taille énorme : elle est refusée avant d'être dépliée. */
function open(bytes: Uint8Array, want: RegExp) {
  let total = 0;
  try {
    return unzipSync(bytes, { filter: (f) => {
      if (!want.test(f.name)) return false;
      total += f.originalSize;
      if (total > MAX_XML) throw new AppError("Document trop volumineux pour être lu", "limit");
      return true;
    } });
  } catch (e) {
    throw e instanceof AppError ? e : new AppError("Document illisible ou protégé par un mot de passe", "invalid");
  }
}

function sheets(bytes: Uint8Array) {
  const z = open(bytes, /^xl\/(sharedStrings|workbook|worksheets\/sheet\d+)\.xml$/);
  const shared = z["xl/sharedStrings.xml"] ? [...strFromU8(z["xl/sharedStrings.xml"]).matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((m) => strip(m[1].replace(/<rPh\b[\s\S]*?<\/rPh>/g, ""))) : [];
  const names = z["xl/workbook.xml"] ? [...strFromU8(z["xl/workbook.xml"]).matchAll(/<sheet\b[^>]*\bname="([^"]*)"/g)].map((m) => entities(m[1])) : [];
  const files = Object.keys(z).filter((n) => n.includes("worksheets/")).sort((a, b) => Number(a.match(/\d+/)) - Number(b.match(/\d+/)));
  let out = "";
  for (const [i, file] of files.entries()) {
    out += `${i ? "\n" : ""}Feuille : ${names[i] ?? i + 1}\n`;
    for (const row of strFromU8(z[file]).matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells: string[] = [];
      for (const c of row[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        // La colonne vient de la référence (« C4 ») : les cellules vides ne sont pas écrites dans le fichier.
        const col = [...(c[1].match(/\br="([A-Z]+)/)?.[1] ?? "")].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0);
        const v = c[2]?.match(/<v>([\s\S]*?)<\/v>/)?.[1];
        const text = /\bt="s"/.test(c[1]) ? shared[Number(v)] : /\bt="inlineStr"/.test(c[1]) ? strip(c[2] ?? "") : v && entities(v);
        if (text && col <= 200) cells[(col || cells.length + 1) - 1] = text.replace(/\s+/g, " ");
      }
      if (cells.length) out += `${Array.from(cells, (x) => x ?? "").join("\t")}\n`;
      if (out.length > MAX_TEXT) return out;
    }
  }
  return out;
}

export function fileText(bytes: Uint8Array, mime: string): { text: string; cut: boolean } | null {
  let text: string;
  if (mime === "text/csv" || mime === "text/plain") {
    text = new TextDecoder("utf-8").decode(bytes);
    if (text.includes("\uFFFD")) text = new TextDecoder("windows-1252").decode(bytes); // export Excel français
  } else if (mime.endsWith("wordprocessingml.document")) {
    const xml = strFromU8(open(bytes, /^word\/document\.xml$/)["word/document.xml"] ?? new Uint8Array());
    text = strip(xml.replace(/<w:tab\/>/g, "\t").replace(/<w:br\b[^>]*>/g, "\n").replace(/<\/w:p>\s*<\/w:tc>/g, "\t").replace(/<\/w:(p|tr)>/g, "\n"));
  } else if (mime.endsWith("spreadsheetml.sheet")) text = sheets(bytes);
  else if (mime.startsWith("application/vnd.oasis.opendocument")) {
    const xml = strFromU8(open(bytes, /^content\.xml$/)["content.xml"] ?? new Uint8Array());
    text = strip(xml.replace(/<\/table:table-cell>/g, "\t").replace(/<\/(text:p|text:h|table:table-row)>/g, "\n"));
  } else return null;
  return { text: text.slice(0, MAX_TEXT), cut: text.length > MAX_TEXT };
}
