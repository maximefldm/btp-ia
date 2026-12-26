"use client";

import { useState } from "react";
import { Field } from "./ui";

const min = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const hours = (m: number) => `${Math.floor(m / 60)} h${m % 60 ? ` ${String(m % 60).padStart(2, "0")}` : ""}`;

/** Début, fin et pause avec la durée calculée : une fin avant le début est le lendemain (équipe de nuit). */
export function ShiftTimes({ start: fixedStart, end: initialEnd = "17:00", pause = "60", max = 14 }: { start?: string; end?: string; pause?: string; max?: number }) {
  const [start, setStart] = useState(fixedStart ?? "08:00");
  const [end, setEnd] = useState(initialEnd);
  const [brk, setBrk] = useState(pause);
  const ready = /^\d{2}:\d{2}/.test(start) && /^\d{2}:\d{2}/.test(end) && start !== end;
  const next = ready && min(end) < min(start);
  const span = ready ? min(end) - min(start) + (next ? 1440 : 0) : 0;
  const net = span - (Number(brk) || 0);
  return (
    <div>
      <div className="grid grid-cols-2 gap-2">
        {!fixedStart && <Field label="Début" name="start" type="time" required value={start} onChange={(e) => setStart(e.target.value)} />}
        <Field label="Fin" name="end" type="time" required value={end} onChange={(e) => setEnd(e.target.value)} />
        <Field label="Pause (min)" name="breakMinutes" type="number" min={0} max={600} value={brk} onChange={(e) => setBrk(e.target.value)} />
      </div>
      {ready && (
        <p className="mt-1.5 text-xs text-muted" aria-live="polite">
          {span > max * 60 ? (
            <span className="text-danger">Plus de {max} h d&apos;affilée : vérifiez les heures.</span>
          ) : net <= 0 ? (
            <span className="text-danger">La pause dépasse la durée travaillée.</span>
          ) : (
            <>
              {hours(net)} travaillées{next && <strong className="text-ink">, fin le lendemain</strong>}
            </>
          )}
        </p>
      )}
    </div>
  );
}
