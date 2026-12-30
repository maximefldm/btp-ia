"use client";
import { askAssistant } from "@/lib/assistant";
import { AskBar } from "./topbar";

/** Aide : une question tapée, dictée ou choisie ouvre l'assistant, qui répond tout de suite. */
export function HelpAssistant({ questions }: { questions: string[] }) {
  return (
    <>
      <AskBar placeholder="Posez votre question" />
      <div className="mt-3 flex flex-wrap gap-2">
        {questions.map((q) => <button key={q} type="button" onClick={() => askAssistant(q)} className="press rounded-lg border border-line-2 bg-paper px-3 py-2 text-left text-sm hover:bg-soft">{q}</button>)}
      </div>
    </>
  );
}
