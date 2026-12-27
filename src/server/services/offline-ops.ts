import "server-only";
import { reviewSite } from "../ai/site-review";
import { AppError } from "../lib/errors";
import type { Ctx } from "../permissions";
import * as findings from "./findings";
import { saveFinance } from "./finance-sim";
import * as memory from "./memory-bank";
import * as disputes from "./disputes";
import * as handover from "./handover";
import * as materials from "./materials";
import { savePresign } from "./presign";
import * as quality from "./quality";
import * as risks from "./risks";
import { understandCapture } from "../ai/understand";
import * as captures from "./captures";
import * as passport from "./passport";
import * as twin from "./twin";
import { followRegulation } from "./watch";

/**
 * Formulaires utilisables sans réseau. Chaque entrée reçoit les champs saisis et appelle le service métier,
 * qui refait tous les contrôles (droits, validation, conflit avec ce qu'un collègue a fait entre-temps).
 * Elle renvoie le message affiché à la personne. Les actions serveur des mêmes formulaires passent aussi par ici.
 *
 * Pour en ajouter un : une entrée à la fin de la liste, et `offline={{ form: "…", label: "…" }}` sur l'ActionForm.
 */
type Read = (name: string) => string | null;
/** Nombre saisi à la française. Une valeur illisible est refusée, jamais remplacée par zéro. */
const number = (f: Read, name: string, label: string) => {
  const raw = f(name);
  if (raw == null) return null;
  const n = Number(raw.replace(/[\s€]/g, "").replace(",", "."));
  if (!Number.isFinite(n)) throw new AppError(`${label} : nombre illisible`, "invalid");
  return n;
};
const cents = (f: Read, name: string, label: string) => {
  const n = number(f, name, label);
  return n == null ? null : Math.round(n * 100);
};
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
  async defect_create(ctx, f) {
    await quality.createDefect(ctx, { siteId: f("siteId") ?? "", documentId: f("documentId"), title: f("title") ?? "", description: f("description"), location: f("location"), severity: number(f, "severity", "Gravité") ?? 2, dueDate: f("dueDate"), zoneId: f("zoneId"), kind: (f("kind") ?? "defect") as "defect" });
    return "Signalé";
  },
  async defect_decide(ctx, f) {
    const action = (f("action") ?? "") as "confirm";
    await quality.decideDefect(ctx, { id: f("id") ?? "", action, workerId: f("workerId"), dueDate: f("dueDate") });
    return { confirm: "Confirmé", dismiss: "Écarté", fixed: "Marqué repris", verified: "Reprise vérifiée", reopen: "Rouvert" }[action as string] ?? "Enregistré";
  },
  async zone_save(ctx, f) {
    await quality.saveZone(ctx, { siteId: f("siteId") ?? "", name: f("name") ?? "", expected: f("expected") }, f("id") ?? undefined);
    return "Endroit enregistré";
  },
  async surplus_declare(ctx, f) {
    await materials.declareSurplus(ctx, { siteId: f("siteId"), label: f("label") ?? "", unit: f("unit") ?? "", quantity: number(f, "quantity", "Quantité") ?? 0, unitCostCents: cents(f, "unitCost", "Coût"), condition: (f("condition") ?? "new") as "new", place: f("place"), stockItemId: f("stockItemId") });
    return "Surplus noté";
  },
  async surplus_move(ctx, f) {
    const r = await materials.moveSurplus(ctx, { surplusId: f("surplusId") ?? "", kind: (f("kind") ?? "") as "transfer", toSiteId: f("toSiteId"), quantity: number(f, "quantity", "Quantité") ?? 0, note: f("note") });
    return r.status === "proposed" ? "Proposition envoyée au responsable de l'autre chantier" : "Enregistré";
  },
  async surplus_decide(ctx, f) {
    const accept = f("accept") === "yes";
    await materials.decideMove(ctx, { id: f("id") ?? "", accept });
    return accept ? "Transfert accepté" : "Transfert refusé";
  },
  async waste_record(ctx, f) {
    await materials.recordWaste(ctx, { siteId: f("siteId") ?? "", category: (f("category") ?? "") as "mixed", quantity: number(f, "quantity", "Quantité") ?? 0, unit: (f("unit") ?? "") as "kg", outcome: (f("outcome") ?? "unknown") as "unknown", destination: f("destination"), costCents: cents(f, "cost", "Coût"), removedOn: f("removedOn") ?? "", documentId: f("documentId"), note: f("note") });
    return "Évacuation enregistrée";
  },
  async equipment_save(ctx, f) {
    await handover.saveEquipment(ctx, { siteId: f("siteId") ?? "", name: f("name") ?? "", brand: f("brand"), model: f("model"), serial: f("serial"), place: f("place"), supplierId: f("supplierId"), installedOn: f("installedOn"), warrantyMonths: number(f, "warrantyMonths", "Garantie"), maintenance: f("maintenance"), noticeId: f("noticeId"), zoneId: f("zoneId"), careMonths: number(f, "careMonths", "Entretien") }, f("id") ?? undefined);
    return "Équipement enregistré";
  },
  async dispute_note(ctx, f) {
    await disputes.addDisputeNote(ctx, { disputeId: f("id") ?? "", on: f("on") ?? "", title: f("title") ?? "", text: f("text") });
    return "Ajouté au dossier";
  },
  async risk_decide(ctx, f) {
    const action = (f("action") ?? "") as "accept";
    await risks.decideRisk(ctx, { id: f("id") ?? "", action, note: f("note"), seen: f("seen") });
    return { accept: "Pris en charge", dismiss: "Écarté", reopen: "Rouvert" }[action as string] ?? "Enregistré";
  },
  async risk_plan(ctx, f) {
    await risks.planRisk(ctx, { id: f("id") ?? "", workerId: f("workerId"), dueDate: f("dueDate") });
    return "Tâche créée";
  },
  async regulation_follow(ctx, f) {
    const r = await followRegulation(ctx, { id: f("id") ?? "", status: (f("status") ?? "") as "todo", note: f("note"), responsibleId: f("responsibleId"), dueDate: f("dueDate"), task: f("task") === "on" });
    return r.task ? "Enregistré, tâche créée" : "Enregistré";
  },
  async zone_progress(ctx, f) {
    const progress = number(f, "progress", "Avancement");
    if (progress == null) throw new AppError("Indiquez l'avancement", "invalid");
    await twin.declareProgress(ctx, { zoneId: f("id") ?? "", progress, note: f("note") });
    return "Avancement enregistré";
  },
  async zone_material(ctx, f) {
    await twin.saveMaterial(ctx, { siteId: f("siteId") ?? "", zoneId: f("zoneId"), label: f("label") ?? "", brand: f("brand"), reference: f("reference"), quantity: number(f, "quantity", "Quantité"), unit: f("unit"), supplierId: f("supplierId"), placedOn: f("placedOn"), documentId: f("documentId") });
    return "Matériau noté";
  },
  async capture_save(ctx, f) {
    await captures.saveCapture(ctx, { id: f("id") ?? "", siteId: f("siteId") ?? "", zoneId: f("zoneId"), kind: f("kind") === "meeting" ? "meeting" : "field", text: f("text"), expected: number(f, "expected", "Fichiers") ?? 0, consent: f("consent") === "on" });
    return "Fiche gardée";
  },
  async capture_text(ctx, f) {
    await captures.addCaptureText(ctx, f("id") ?? "", f("text") ?? "");
    return "Notes ajoutées";
  },
  async capture_understand(ctx, f) {
    const r = await understandCapture(ctx, f("id") ?? "");
    return `Analyse prête : ${plural(r.points, "point")}, ${plural(r.actions, "action")} à valider`;
  },
  async building_event(ctx, f) {
    await passport.addBuildingEvent(ctx, { buildingId: f("buildingId") ?? "", equipmentId: f("equipmentId"), kind: (f("kind") ?? "intervention") as "care", title: f("title") ?? "", detail: f("detail"), happenedOn: f("happenedOn") ?? "", doneBy: f("doneBy"), nextOn: f("nextOn"), documentId: f("documentId"), shared: f("shared") === "on" });
    return "Ajouté au passeport";
  },
  async building_equipment(ctx, f) {
    await passport.saveBuildingEquipment(ctx, { buildingId: f("buildingId") ?? "", name: f("name") ?? "", brand: f("brand"), model: f("model"), serial: f("serial"), place: f("place"), installedOn: f("installedOn"), warrantyMonths: number(f, "warrantyMonths", "Garantie"), maintenance: f("maintenance"), careMonths: number(f, "careMonths", "Entretien"), lastCareOn: f("lastCareOn") }, f("id") ?? undefined);
    return "Équipement enregistré";
  },
};

export async function applyForm(ctx: Ctx, form: string, fields: Record<string, string>): Promise<string> {
  if (!Object.hasOwn(FORMS, form)) throw new AppError("Cette saisie n'est plus reconnue. Refaites-la dans la page", "invalid");
  return FORMS[form](ctx, (k) => (Object.hasOwn(fields, k) ? fields[k].trim() || null : null));
}
