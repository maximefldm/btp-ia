"use client";
import { useEffect } from "react";
import { isStale, reloadOnce } from "@/lib/fresh";

/** Dernier filet, sans les styles de l'app. Une page d'avant une mise en ligne se recharge seule. */
export default function GlobalError({ error }: { error: unknown }) {
  useEffect(() => { if (isStale(error)) reloadOnce(); }, [error]);
  return (
    <html lang="fr">
      <body style={{ margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", background: "#080c18", color: "#f5f7fd", fontFamily: "system-ui, sans-serif", textAlign: "center" }}>
        <title>BTP IA</title>
        <main style={{ padding: 24 }}>
          <h1 style={{ fontSize: 22 }}>Cette page n&apos;a pas pu s&apos;ouvrir</h1>
          <p style={{ color: "#c3cbe0" }}>Rechargez-la. Ce qui était déjà enregistré l&apos;est toujours.</p>
          <button onClick={() => window.location.reload()} style={{ marginTop: 12, padding: "12px 20px", border: 0, borderRadius: 11, background: "#5468f0", color: "#fff", font: "inherit", fontWeight: 600, cursor: "pointer" }}>Recharger la page</button>
        </main>
      </body>
    </html>
  );
}
