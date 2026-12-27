import "server-only";
import { reviewSite } from "../ai/site-review";
import { AppError } from "../lib/errors";
import type { Ctx } from "../permissions";
import * as findings from "./findings";
import { saveFinance } from "./finance-sim";
import * as memory from "./memory-bank";
import { savePresign } from "./presign";

/**
 * Formulaires utilisables sans réseau. Chaque entrée reçoit les champs saisis et appelle le service métier,
 * qui refait tous les contrôles (droits, validation, conflit avec ce qu'un collègue a fait entre-temps).
 * Elle renvoie le message affiché à la personne. Les actions serveur des mêmes formulaires passent aussi par ici.
 *
 * Pour en ajouter un : une entrée à la fin de la liste, et `offline={{ form: "…", label: "…" }}` sur l'ActionForm.
 */
type Read = (name: string) => string | null;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;
const DONE = { confirm: "Confirmé", dismiss: "Écarté", resolve: "Réglé", reopen: "Rouvert" };

function inputs(f: Read): unknown {
  try {
    return JSON.parse(f("inputs") ?? "{}");
  } catch {
    throw new AppError("Scénario invalide", "invalid");
  }
}

const FORMS: Record<string, (ctx: Ctx, f: Read) => Promise<string>> = {
  async finding_decide(ctx, f) {
    const action = (f("action") ?? "") as keyof typeof DONE;
    await findings.decideFinding(ctx, { id: f("id") ?? "", action, note: f("note"), remember: f("remember") === "on", seen: f("seen") as "open" | null });
    return DONE[action];
  },
  async finding_plan(ctx, f) {
    await findings.planFinding(ctx, { id: f("id") ?? "", workerId: f("workerId"), dueDate: f("dueDate") });
    return "Tâche créée";
  },
  async extra_report(ctx, f) {
    await findings.reportExtraWork(ctx, { siteId: f("siteId") ?? "", title: f("title") ?? "", detail: f("detail"), requestedBy: f("requestedBy") });
    return "Ajouté à la liste";
  },
  async site_check(ctx, f) {
    const r = await findings.checkSiteNow(ctx, f("siteId") ?? "");
    return r.fresh ? plural(r.fresh, "nouveau point", "nouveaux points") : "Contrôle fait, rien de nouveau";
  },
  async site_review(ctx, f) {
    const r = await reviewSite(ctx, f("siteId") ?? "");
    return [r.found ? `${plural(r.found, "point")} à vérifier` : "Rien de nouveau repéré", plural(r.documents, "document lu", "documents lus"), r.skipped.length ? `pas lu${r.skipped.length > 1 ? "s" : ""} : ${r.skipped.slice(0, 5).join(", ")}` : ""].filter(Boolean).join(". ");
  },
  async lesson_save(ctx, f) {
    await memory.saveLesson(ctx, { kind: (f("kind") ?? "problem") as "problem", title: f("title") ?? "", problem: f("problem"), solution: f("solution") ?? "", workType: f("workType"), siteId: f("siteId") });
    return "Gardé en mémoire";
  },
  async presign_save(ctx, f) {
    await savePresign(ctx, f("name") ?? "", inputs(f));
    return "Scénario enregistré";
  },
  async finance_save(ctx, f) {
    await saveFinance(ctx, f("name") ?? "", inputs(f));
    return "Scénario enregistré";
  },
};

export async function applyForm(ctx: Ctx, form: string, fields: Record<string, string>): Promise<string> {
  if (!Object.hasOwn(FORMS, form)) throw new AppError("Cette saisie n'est plus reconnue. Refaites-la dans la page", "invalid");
  return FORMS[form](ctx, (k) => (Object.hasOwn(fields, k) ? fields[k].trim() || null : null));
}
