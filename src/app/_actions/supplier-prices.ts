"use server";
import { requireCtx } from "@/server/auth/session";
import * as sp from "@/server/services/supplier-prices";
import { readCsvFile } from "@/server/lib/csv-file";
import { euros } from "@/lib/format";
import { str, type ActionState } from "@/lib/forms";
import { run } from "./run";

export async function importSupplierPricesAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const text = await readCsvFile(fd.get("file"), 4_000_000);
    const r = await sp.importSupplierPrices(ctx, str(fd, "supplierId") ?? "", text, str(fd, "validFrom"));
    const parts = [`${r.imported} tarif(s) importé(s), dont ${r.matched} rattaché(s) à la base de prix`];
    if (r.skipped.length) parts.push(`${r.skipped.length} ignoré(s) (${r.skipped.slice(0, 3).map((s) => `ligne ${s.line} : ${s.reason}`).join(" ; ")}${r.skipped.length > 3 ? "…" : ""})`);
    if (r.unmappedColumns.length) parts.push(`colonnes non reprises : ${r.unmappedColumns.join(", ")}`);
    return parts.join(" · ");
  });
}

export async function applySupplierPriceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const r = await sp.applySupplierPrice(ctx, str(fd, "priceItemId") ?? "", str(fd, "supplierId"));
    return `${r.label} : achat ${euros(r.purchasePriceCents)} chez ${r.supplierName}${r.marginPct != null ? `, marge ${String(r.marginPct).replace(".", ",")} %` : ""}`;
  });
}

export async function linkSupplierPriceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await sp.linkSupplierPrice(ctx, str(fd, "id") ?? "", str(fd, "priceItemId"));
    return "Tarif rattaché";
  });
}
