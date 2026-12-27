"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveAutomationAction } from "@/app/_actions/automations";

export interface ToolField { key: string; type: "string" | "number" | "boolean" | "array" | "object"; required: boolean; description?: string; options?: string[] }
export interface ToolOption { name: string; description: string; fields: ToolField[] }
type Op = "eq" | "neq" | "gt" | "lt" | "exists";
type Step =
  | { type: "action"; tool: string; input: Record<string, unknown>; requiresApproval?: boolean }
  | { type: "notify"; roles?: string[]; title: string; body?: string }
  | { type: "delay"; minutes: number }
  | { type: "condition"; field: string; op: Op; value?: unknown; stopIfFalse?: boolean };
export interface AutomationDraft { id?: string; name: string; description: string; trigger: string; enabled: boolean; conditions: Step[]; steps: Step[] }

const OPS: { value: Op; label: string }[] = [
  { value: "eq", label: "est égal à" },
  { value: "neq", label: "est différent de" },
  { value: "gt", label: "est supérieur à" },
  { value: "lt", label: "est inférieur à" },
  { value: "exists", label: "est renseigné" },
];
const input = "w-full rounded-lg border border-line bg-paper px-2.5 py-1.5 text-sm";
const small = "press rounded-md border border-line bg-paper px-2 py-1 text-xs";

/** Valeur saisie → valeur typée (nombre, booléen) sauf si elle contient une variable {{…}}. */
function typed(v: string, type: ToolField["type"]): unknown {
  if (/\{\{/.test(v) || v === "") return v;
  if (type === "number" && /^-?\d+([.,]\d+)?$/.test(v)) return Number(v.replace(",", "."));
  if (type === "boolean") return v === "true";
  if (type === "array") return v.split(",").map((x) => x.trim()).filter(Boolean);
  return v;
}
const shown = (v: unknown) => (Array.isArray(v) ? v.join(", ") : v == null ? "" : String(v));

/**
 * Éditeur visuel sans code : déclencheur, conditions, étapes (action, notification, délai, condition).
 * Le serveur revalide tout (schéma, déclencheur connu, outils autorisés) à l'enregistrement.
 */
export function AutomationEditor({ initial, triggers, tools, roles }: { initial: AutomationDraft; triggers: { key: string; label: string }[]; tools: ToolOption[]; roles: { value: string; label: string }[] }) {
  const router = useRouter();
  const [a, setA] = useState(initial);
  const [msg, setMsg] = useState<{ text: string; error: boolean } | null>(null);
  const [pending, start] = useTransition();
  const toolOf = (n: string) => tools.find((t) => t.name === n);

  const setList = (k: "conditions" | "steps", fn: (l: Step[]) => Step[]) => setA((x) => ({ ...x, [k]: fn(x[k]) }));
  const update = (k: "conditions" | "steps", i: number, patch: Partial<Step>) => setList(k, (l) => l.map((s, j) => (j === i ? ({ ...s, ...patch } as Step) : s)));
  const move = (k: "conditions" | "steps", i: number, d: number) => setList(k, (l) => { const c = [...l]; const [s] = c.splice(i, 1); c.splice(i + d, 0, s); return c; });
  const remove = (k: "conditions" | "steps", i: number) => setList(k, (l) => l.filter((_, j) => j !== i));

  function save() {
    setMsg(null);
    start(async () => {
      const r = await saveAutomationAction(JSON.stringify(a));
      if (r?.error) setMsg({ text: r.error, error: true });
      else {
        setMsg({ text: r?.ok ?? "Enregistrée", error: false });
        router.push("/automations");
      }
    });
  }

  const conditionRow = (k: "conditions" | "steps", s: Extract<Step, { type: "condition" }>, i: number) => (
    <div className="grid gap-2 sm:grid-cols-[1fr_160px_1fr]">
      <input aria-label="Donnée testée" className={input} value={s.field} onChange={(e) => update(k, i, { field: e.target.value })} placeholder="payload.siteId" />
      <select aria-label="Opérateur" className={input} value={s.op} onChange={(e) => update(k, i, { op: e.target.value as Op })}>
        {OPS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      {s.op === "exists" ? (
        <select aria-label="Attendu" className={input} value={s.value === false ? "no" : "yes"} onChange={(e) => update(k, i, { value: e.target.value === "no" ? false : true })}>
          <option value="yes">oui</option>
          <option value="no">non (vide)</option>
        </select>
      ) : (
        <input aria-label="Valeur" className={input} value={shown(s.value)} onChange={(e) => update(k, i, { value: /^-?\d+([.,]\d+)?$/.test(e.target.value) && (s.op === "gt" || s.op === "lt") ? Number(e.target.value.replace(",", ".")) : e.target.value })} />
      )}
    </div>
  );

  const stepBody = (s: Step, i: number) => {
    if (s.type === "condition") return (
      <>
        {conditionRow("steps", s, i)}
        <label className="mt-1 flex items-center gap-2 text-xs"><input type="checkbox" checked={s.stopIfFalse !== false} onChange={(e) => update("steps", i, { stopIfFalse: e.target.checked })} /> Arrêter l&apos;automatisation si la condition est fausse</label>
      </>
    );
    if (s.type === "delay") return (
      <label className="flex items-center gap-2 text-sm">Attendre
        <input type="number" min={1} max={129600} className={`${input} w-28`} value={s.minutes} onChange={(e) => update("steps", i, { minutes: Math.max(1, Number(e.target.value) || 1) })} /> minutes
        <span className="text-xs text-muted">({s.minutes >= 1440 ? `${Math.round((s.minutes / 1440) * 10) / 10} j` : `${Math.round((s.minutes / 60) * 10) / 10} h`})</span>
      </label>
    );
    if (s.type === "notify") return (
      <div className="space-y-2">
        <fieldset className="flex flex-wrap gap-3 text-sm">
          <legend className="mb-1 text-xs text-muted">Prévenir</legend>
          {roles.map((r) => (
            <label key={r.value} className="flex items-center gap-1.5">
              <input type="checkbox" checked={s.roles?.includes(r.value) ?? false} onChange={(e) => update("steps", i, { roles: e.target.checked ? [...(s.roles ?? []), r.value] : (s.roles ?? []).filter((x) => x !== r.value) })} /> {r.label}
            </label>
          ))}
        </fieldset>
        <input aria-label="Titre de la notification" className={input} value={s.title} maxLength={200} onChange={(e) => update("steps", i, { title: e.target.value })} placeholder="Titre (ex. Devis {{payload.number}} accepté)" />
        <textarea aria-label="Texte de la notification" className={input} rows={2} maxLength={2000} value={s.body ?? ""} onChange={(e) => update("steps", i, { body: e.target.value })} placeholder="Texte (facultatif)" />
      </div>
    );
    const t = toolOf(s.tool);
    return (
      <div className="space-y-2">
        <select aria-label="Action" className={input} value={s.tool} onChange={(e) => update("steps", i, { tool: e.target.value, input: {} })}>
          {!t && <option value={s.tool}>{s.tool || "Choisir une action"}</option>}
          {tools.map((o) => <option key={o.name} value={o.name}>{o.description.split(/[.(]/)[0]}</option>)}
        </select>
        {t && (
          <div className="grid gap-2 sm:grid-cols-2">
            {t.fields.map((f) => (
              <label key={f.key} className="block text-xs">
                <span className="mb-0.5 block text-muted">{f.key}{f.required ? " *" : ""}{f.description ? ` · ${f.description}` : ""}</span>
                {f.options ? (
                  <select className={input} value={shown(s.input[f.key])} onChange={(e) => update("steps", i, { input: { ...s.input, [f.key]: e.target.value || undefined } })}>
                    <option value="">—</option>
                    {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                ) : (
                  <input className={input} value={shown(s.input[f.key])} onChange={(e) => update("steps", i, { input: { ...s.input, [f.key]: e.target.value === "" ? undefined : typed(e.target.value, f.type) } })} placeholder={f.type === "array" ? "valeurs séparées par des virgules" : "{{payload.…}} ou valeur"} />
                )}
              </label>
            ))}
          </div>
        )}
        <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={!!s.requiresApproval} onChange={(e) => update("steps", i, { requiresApproval: e.target.checked })} /> Demander une validation avant d&apos;exécuter</label>
      </div>
    );
  };

  const LABEL: Record<Step["type"], string> = { action: "Action", notify: "Notification", delay: "Délai", condition: "Condition" };
  return (
    <div className="space-y-4">
      <section className="space-y-2 rounded-xl border border-line bg-paper p-4">
        <label className="block text-sm"><span className="mb-1 block text-xs font-medium">Nom</span><input className={input} value={a.name} maxLength={200} onChange={(e) => setA({ ...a, name: e.target.value })} /></label>
        <label className="block text-sm"><span className="mb-1 block text-xs font-medium">Description</span><input className={input} value={a.description} maxLength={2000} onChange={(e) => setA({ ...a, description: e.target.value })} /></label>
        <label className="block text-sm"><span className="mb-1 block text-xs font-medium">Quand…</span>
          <select className={input} value={a.trigger} onChange={(e) => setA({ ...a, trigger: e.target.value })}>
            {triggers.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={a.enabled} onChange={(e) => setA({ ...a, enabled: e.target.checked })} /> Active</label>
      </section>

      <section className="space-y-2 rounded-xl border border-line bg-paper p-4">
        <h2 className="text-sm font-semibold">Seulement si… <span className="font-normal text-muted">(facultatif)</span></h2>
        {a.conditions.map((s, i) => s.type === "condition" && (
          <div key={i} className="flex items-start gap-2">
            <div className="flex-1">{conditionRow("conditions", s, i)}</div>
            <button type="button" className={small} onClick={() => remove("conditions", i)} aria-label="Retirer la condition">✕</button>
          </div>
        ))}
        <button type="button" className={small} onClick={() => setList("conditions", (l) => [...l, { type: "condition", field: "payload.", op: "exists", value: true }])}>+ Condition</button>
        <p className="text-xs text-muted">Données disponibles : event.entityId, event.type, payload.… (ex. payload.siteId, payload.number, payload.amountCents), et result.… après une action.</p>
      </section>

      <section className="space-y-2 rounded-xl border border-line bg-paper p-4">
        <h2 className="text-sm font-semibold">Alors…</h2>
        <ol className="space-y-3">
          {a.steps.map((s, i) => (
            <li key={i} className="rounded-lg border border-line p-3">
              <div className="mb-2 flex items-center gap-2">
                <span className="text-xs font-semibold">{i + 1}. {LABEL[s.type]}</span>
                <span className="flex-1" />
                <button type="button" className={small} disabled={i === 0} onClick={() => move("steps", i, -1)} aria-label="Monter">↑</button>
                <button type="button" className={small} disabled={i === a.steps.length - 1} onClick={() => move("steps", i, 1)} aria-label="Descendre">↓</button>
                <button type="button" className={small} onClick={() => remove("steps", i)} aria-label="Retirer l'étape">✕</button>
              </div>
              {stepBody(s, i)}
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={small} onClick={() => setList("steps", (l) => [...l, { type: "action", tool: tools[0]?.name ?? "", input: {} }])}>+ Action</button>
          <button type="button" className={small} onClick={() => setList("steps", (l) => [...l, { type: "notify", roles: ["owner"], title: "" }])}>+ Notification</button>
          <button type="button" className={small} onClick={() => setList("steps", (l) => [...l, { type: "delay", minutes: 1440 }])}>+ Délai</button>
          <button type="button" className={small} onClick={() => setList("steps", (l) => [...l, { type: "condition", field: "payload.", op: "exists", value: true, stopIfFalse: true }])}>+ Condition</button>
        </div>
      </section>

      {msg && <p role={msg.error ? "alert" : "status"} className={msg.error ? "text-sm text-danger" : "text-sm text-ok"}>{msg.text}</p>}
      <button type="button" disabled={pending} onClick={save} className="press rounded-lg bg-brand px-4 py-2 text-sm font-medium text-brand-ink disabled:opacity-50">{pending ? "Enregistrement…" : "Enregistrer"}</button>
    </div>
  );
}
