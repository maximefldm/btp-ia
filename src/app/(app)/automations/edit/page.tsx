import { z } from "zod";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { ROLE_LABELS } from "@/server/permissions/catalog";
import { listAutomations } from "@/server/services/automations";
import { TOOLS, toolsFor } from "@/server/ai/tools";
import { PageHeader } from "@/components/ui";
import { AutomationEditor, type AutomationDraft, type ToolField, type ToolOption } from "@/components/automation-editor";
import { AUTOMATION_READS, AUTOMATION_TRIGGERS } from "@/lib/automation-triggers";

export const metadata = { title: "Éditeur d'automatisation" };

type JsonProp = { type?: string | string[]; description?: string; enum?: string[]; anyOf?: JsonProp[] };

function fieldsOf(schema: z.ZodType): ToolField[] {
  try {
    const js = z.toJSONSchema(schema, { unrepresentable: "any" }) as { properties?: Record<string, JsonProp>; required?: string[] };
    return Object.entries(js.properties ?? {}).map(([key, p]) => {
      const flat = p.anyOf?.find((x) => x.type !== "null") ?? p;
      const t = Array.isArray(flat.type) ? flat.type.find((x) => x !== "null") : flat.type;
      return { key, type: (["number", "integer"].includes(t ?? "") ? "number" : t === "boolean" ? "boolean" : t === "array" ? "array" : t === "object" ? "object" : "string") as ToolField["type"], required: js.required?.includes(key) ?? false, description: (p.description ?? flat.description)?.slice(0, 80), options: flat.enum };
    });
  } catch {
    return [];
  }
}

export default async function EditAutomationPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const ctx = await requireCtx();
  if (!can(ctx, "automations.write")) return <PageHeader title="Automatisations" subtitle="Vous n'avez pas le droit de modifier les automatisations." />;
  const { id } = await searchParams;
  const existing = id ? (await listAutomations(ctx)).find((a) => a.id === id) : undefined;
  const used = new Set((existing?.steps ?? []).map((s) => (s.type === "action" ? s.tool : "")));
  const tools: ToolOption[] = [...toolsFor(ctx), ...TOOLS.filter((t) => t.internal && used.has(t.name))]
    .filter((t) => !t.chatOnly && (t.kind !== "read" || AUTOMATION_READS.includes(t.name)) && t.name !== "create_automation")
    .map((t) => ({ name: t.name, description: t.description, fields: fieldsOf(t.input) }))
    .sort((a, b) => a.description.localeCompare(b.description, "fr"));
  const initial: AutomationDraft = existing
    ? { id: existing.id, name: existing.name, description: existing.description ?? "", trigger: existing.trigger, enabled: existing.enabled, conditions: existing.conditions as AutomationDraft["conditions"], steps: existing.steps as AutomationDraft["steps"] }
    : { name: "", description: "", trigger: AUTOMATION_TRIGGERS[0].key, enabled: true, conditions: [], steps: [{ type: "notify", roles: ["owner"], title: "" }] };
  return (
    <>
      <PageHeader title={existing ? `Modifier « ${existing.name} »` : "Nouvelle automatisation"} subtitle="Choisissez l'événement déclencheur, les conditions éventuelles, puis les étapes. Les valeurs {{payload.…}} reprennent les données de l'événement, {{result.…}} le résultat de l'action précédente." />
      <div className="max-w-3xl">
        <AutomationEditor initial={initial} triggers={[...AUTOMATION_TRIGGERS]} tools={tools} roles={Object.entries(ROLE_LABELS).filter(([r]) => r !== "client").map(([value, label]) => ({ value, label }))} />
      </div>
    </>
  );
}
