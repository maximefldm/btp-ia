"use client";
import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { ActionState } from "@/lib/forms";
import type { ActionFormProps } from "./action-form";
import { currentOwner, seenAt } from "@/lib/offline/owner";
import { kvGet, kvSet, QUEUE_EVENT, queueAll, type Refill } from "@/lib/offline/store";
import { KEPT, submitAction, submitClock, submitForm } from "@/lib/offline/sync";
import { OPEN_PANEL } from "@/lib/assistant";
import clsx from "clsx";
import { FormBusy } from "./form-busy";
import { useGo } from "@/components/use-go";
import { fresh, KEPT_TEXT, setBox, useKept } from "@/lib/fresh";

/** Formulaire utilisable sans réseau : nom dans `offline-ops.ts`, et de quoi le reconnaître dans la liste des envois. */
export interface OfflineForm {
  form: string;
  label: string;
  /** Analyse faite par le serveur (IA, contrôle) : lancée tout de suite avec du réseau, sinon à son retour. */
  later?: boolean;
}

/** Champs tels qu'affichés au départ, cases décochées comprises : le serveur compare avec la fiche au moment de l'envoi. */
function initial(form: HTMLFormElement): [string, string][] {
  const out: [string, string][] = [];
  for (const el of form.elements) {
    if (el instanceof HTMLInputElement && el.name) {
      if (el.type === "file") continue;
      if (el.type === "checkbox" || el.type === "radio") out.push([el.name, el.defaultChecked ? el.value : ""]);
      else out.push([el.name, el.type === "hidden" ? el.value : el.defaultValue]);
    } else if (el instanceof HTMLTextAreaElement && el.name) out.push([el.name, el.defaultValue]);
    else if (el instanceof HTMLSelectElement && el.name) out.push([el.name, firstChoice.get(el) ?? el.value]);
  }
  return out;
}
/** Choix d'une liste avant que la personne n'y touche : React ne le laisse pas dans la page. */
const firstChoice = new WeakMap<HTMLSelectElement, string>();
/** L'heure gardée est celle de l'appui. La page, elle, ne sait pas encore que le pointage a commencé. */
const CLOCKED = "Arrivée notée sur cet appareil. Sans réseau, terminez votre pointage depuis Terrain.";
/** Ce qui distingue cette saisie des autres dans la liste d'attente : un nom, un titre, le début d'un texte. */
const about = (fd: FormData) => {
  for (const k of ["title", "name", "newName", "lastName", "label", "subject", "body"]) {
    const v = fd.get(k);
    if (typeof v === "string" && v.trim()) return `${k === "lastName" && fd.get("firstName") ? `${fd.get("firstName")} ` : ""}${v.trim().slice(0, 60)}`;
  }
  return "";
};

/**
 * Formulaire relié à une Server Action, avec affichage du résultat.
 * React vide les champs après chaque envoi : ici la saisie est gardée si l'envoi échoue, et vidée seulement en cas de succès.
 * Avec `offline`, la saisie passe par la file de l'appareil : elle survit à une coupure et n'est enregistrée qu'une fois.
 */
export function ActionFormClient({ action, children, className, submit = "Enregistrer", variant = "primary", hideSubmit, offline, ownQueue, onSaved, name: auto, writtenAt }: ActionFormProps & { name?: string; writtenAt?: string }) {
  const form = useRef<HTMLFormElement>(null);
  const [state, formAction, sending] = useActionState(fresh(action), null);
  const kept = useKept(form);
  const [local, setLocal] = useState<ActionState>(null);
  const [saving, setSaving] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const router = useRouter();
  const leaving = useGo(state);
  const pending = sending || saving || leaving;
  const shown = local ?? state;
  useEffect(() => {
    if (state?.ok && !state.error) form.current?.reset();
  }, [state]);

  // Page rouverte sans réseau : la décision déjà prise sur cette fiche est rappelée.
  const name = offline?.form ?? auto;
  useEffect(() => {
    for (const el of form.current?.elements ?? []) if (el instanceof HTMLSelectElement) firstChoice.set(el, el.value);
  }, [writtenAt]);
  // Saisie refusée que la personne veut corriger : le formulaire se rouvre rempli.
  useEffect(() => {
    if (!auto) return;
    const t = setTimeout(async () => {
      const el = form.current, r = await kvGet<Refill | null>("refill").catch(() => null);
      if (!el || !r || r.name !== auto || r.page !== window.location.pathname) return;
      const mine = new Map<string, string[]>();
      for (const [k, v] of r.fields) mine.set(k, [...(mine.get(k) ?? []), v]);
      if (mine.has("id") && new FormData(el).get("id") !== mine.get("id")![0]) return; // une autre fiche de la même page
      await kvSet("refill", null);
      const fill = () => {
        for (const b of el.elements) {
          if (!(b instanceof HTMLInputElement || b instanceof HTMLSelectElement || b instanceof HTMLTextAreaElement) || !b.name || ["hidden", "file"].includes(b.type)) continue;
          if (b.type === "checkbox" || b.type === "radio") setBox(b, "", !!mine.get(b.name)?.includes(b.value));
          else if (mine.has(b.name)) setBox(b, mine.get(b.name)![0]);
        }
      };
      fill();
      el.dispatchEvent(new CustomEvent("btp:refill", { detail: Object.fromEntries(r.fields) }));
      setTimeout(fill, 60); // champs apparus avec un choix (nouveau client)
      el.closest("details")?.setAttribute("open", "");
      el.dispatchEvent(new CustomEvent(OPEN_PANEL, { bubbles: true }));
      setTimeout(() => { el.scrollIntoView({ block: "center" }); setLocal({ ok: "Votre saisie est revenue. Corrigez-la, puis envoyez-la à nouveau." }); }, 100);
    }, 500);
    return () => clearTimeout(t);
  }, [auto]);
  // Clients et chantiers créés sans réseau : à choisir ici avant même d'exister sur le serveur, qui fera le lien.
  useEffect(() => {
    const el = form.current;
    if (!auto || !el) return;
    const MADE: Record<string, string> = { clientId: "client_create", siteId: "site_create" };
    const boxes = [...el.elements].filter((e): e is HTMLSelectElement => e instanceof HTMLSelectElement && e.name in MADE);
    if (!boxes.length) return;
    let alive = true;
    const fill = async () => {
      const all = await queueAll().catch(() => []);
      if (!alive) return;
      for (const box of boxes) {
        const made = all.flatMap((o) => (o.kind === "action" && o.owner === currentOwner() && o.payload.name === MADE[box.name] ? [{ value: `local:${o.id}`, label: String(o.payload.fields?.find(([k]) => k === "name")?.[1] ?? o.label) }] : []));
        const old = box.querySelector("optgroup[data-local]");
        if (!made.length && !old) continue;
        const kept = box.value, group = document.createElement("optgroup");
        group.dataset.local = "";
        group.label = "Pas encore envoyés";
        group.append(...made.map((m) => new Option(m.label, m.value)));
        old?.remove();
        if (made.length) box.append(group);
        if ([...box.options].some((x) => x.value === kept)) box.value = kept;
      }
    };
    const t = setTimeout(fill, 400); // après l'ouverture du coffre de l'appareil
    window.addEventListener(QUEUE_EVENT, fill);
    return () => {
      alive = false;
      clearTimeout(t);
      window.removeEventListener(QUEUE_EVENT, fill);
    };
  }, [auto, writtenAt]);
  useEffect(() => {
    if (!name) return;
    let alive = true;
    const look = async () => {
      const el = form.current && new FormData(form.current);
      const key = el && (el.get("id") ?? el.get("siteId"));
      const all = key ? await queueAll().catch(() => []) : [];
      if (alive) setWaiting(all.some((o) => o.kind === "form" && o.owner === currentOwner() && o.payload.form === name && (o.payload.fields.id ?? (o.later && o.payload.fields.siteId)) === key) || all.some((o) => o.kind === "action" && o.owner === currentOwner() && !!el?.get("id") && o.payload.name === name && !!o.payload.fields?.some(([k, v]) => k === "id" && v === key)));
    };
    void look();
    window.addEventListener(QUEUE_EVENT, look);
    return () => {
      alive = false;
      window.removeEventListener(QUEUE_EVENT, look);
    };
  }, [name]);

  async function keep(o: OfflineForm, owner: string, fd: FormData, button: string | null) {
    setSaving(true);
    setLocal(null);
    try {
      const fields = Object.fromEntries([...fd].filter((x): x is [string, string] => typeof x[1] === "string"));
      const r = await submitForm({ owner, form: o.form, fields, label: button ? `${button} : ${o.label}` : o.label, later: o.later });
      if (r.state === "refused") return setLocal({ error: r.message });
      form.current?.reset();
      setLocal({ ok: r.state !== "kept" ? r.message : r.auth ? "Gardé sur cet appareil. Reconnectez-vous pour l'envoyer." : KEPT });
      if (r.state === "sent") router.refresh();
    } catch {
      // Stockage de l'appareil indisponible (navigation privée) : envoi direct.
      if (navigator.onLine) startTransition(() => formAction(fd));
      else setLocal({ error: "Cet appareil ne peut pas garder la saisie. Réessayez avec du réseau." });
    } finally {
      setSaving(false);
    }
  }

  /** Action de l'application : même garantie, avec les fichiers joints et l'ouverture de la fiche créée. */
  async function send(op: string, owner: string, fd: FormData, button: string | null) {
    setSaving(true);
    setLocal(null);
    let opening = false;
    try {
      const el = form.current!;
      const what = about(fd);
      const clock = op === "clock_in" || op === "clock_out";
      const r = clock ? await submitClock(owner, op, fd) : await submitAction({
        owner,
        label: [button ?? submit, what].filter(Boolean).join(" : "),
        payload: { name: op, fields: [...fd].filter(([, v]) => typeof v === "string" || v.size > 0), base: initial(el), seen: writtenAt ?? seenAt() ?? undefined, page: window.location.pathname },
      });
      if (r.state === "refused") return setLocal({ error: r.message });
      if (r.state === "conflict") return setLocal({ error: `${r.op.conflict?.message}. Choisissez en haut de la page.` });
      if (r.state === "sent" && r.go) {
        opening = true;
        return router.push(r.go);
      }
      el.reset();
      setLocal({ ok: r.state === "sent" ? r.message : r.auth ? "Gardé sur cet appareil. Reconnectez-vous pour l'envoyer." : op === "clock_in" ? CLOCKED : KEPT });
      if (r.state === "sent") router.refresh();
      onSaved?.();
    } catch {
      // Stockage de l'appareil indisponible (navigation privée) : envoi direct.
      if (navigator.onLine) startTransition(() => formAction(fd));
      else setLocal({ error: "Cet appareil ne peut pas garder la saisie. Réessayez avec du réseau." });
    } finally {
      if (!opening) setSaving(false);
    }
  }

  return (
    <form
      ref={form}
      action={formAction}
      onSubmit={(e) => {
        e.preventDefault();
        if (pending) return;
        const button = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
        const fd = new FormData(e.currentTarget, button);
        const owner = currentOwner();
        if (offline && owner && (!offline.later || !navigator.onLine)) return void keep(offline, owner, fd, button?.name ? button.textContent : null);
        if (auto && owner) return void send(auto, owner, fd, button?.name ? button.textContent : null);
        if (!navigator.onLine && !ownQueue) return setLocal({ error: "Pas de réseau. Votre saisie reste à l'écran, réessayez au retour." });
        setLocal(null);
        startTransition(() => formAction(fd));
      }}
      className={className}
    >
      <FormBusy.Provider value={pending}>{children}</FormBusy.Provider>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {!hideSubmit && (
          <button
            type="submit"
            disabled={pending}
            aria-busy={pending}
            className={clsx(
              "press rounded-lg px-3.5 py-2 text-sm font-medium disabled:opacity-50",
              variant === "primary" && "bg-brand text-white hover:opacity-90",
              variant === "secondary" && "border border-line-2 bg-paper text-ink hover:bg-soft",
              variant === "danger" && "border border-danger-line bg-paper text-danger hover:bg-danger-soft",
            )}
          >
            {pending ? "Un instant…" : submit}
          </button>
        )}
        {shown?.error && (
          <p role="alert" className="text-sm text-danger">
            {shown.error}
          </p>
        )}
        <p role="status" className="min-w-0 text-sm text-ok [overflow-wrap:anywhere]">{shown?.error ? null : (shown?.ok ?? (waiting ? "Déjà noté, en attente d'envoi." : kept ? KEPT_TEXT : null))}</p>
      </div>
    </form>
  );
}
