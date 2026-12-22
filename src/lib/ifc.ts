import type { IfcAPI } from "web-ifc";

/** Lecture d'une maquette IFC (dans le navigateur) : éléments, étages, quantités fournies par l'architecte, géométrie. */
export interface IfcElement { id: number; type: string; name: string; storey: number | null; area: number | null; volume: number | null; length: number | null }
export interface IfcPart { element: number; color: string; opacity: number; position: Float32Array; normal: Float32Array; index: Uint32Array }
export interface IfcModel { elements: IfcElement[]; storeys: { id: number; name: string; elevation: number }[]; parts: IfcPart[]; triangles: number }

const TYPES: Record<string, string> = {
  IFCWALL: "Murs", IFCWALLSTANDARDCASE: "Murs", IFCWALLELEMENTEDCASE: "Murs", IFCCURTAINWALL: "Murs-rideaux", IFCSLAB: "Dalles et planchers", IFCSLABSTANDARDCASE: "Dalles et planchers", IFCROOF: "Toitures", IFCBEAM: "Poutres", IFCBEAMSTANDARDCASE: "Poutres", IFCCOLUMN: "Poteaux", IFCCOLUMNSTANDARDCASE: "Poteaux", IFCDOOR: "Portes", IFCDOORSTANDARDCASE: "Portes", IFCWINDOW: "Fenêtres", IFCWINDOWSTANDARDCASE: "Fenêtres", IFCSTAIR: "Escaliers", IFCSTAIRFLIGHT: "Volées d'escalier", IFCRAILING: "Garde-corps", IFCRAMP: "Rampes", IFCRAMPFLIGHT: "Rampes", IFCCOVERING: "Revêtements", IFCFOOTING: "Fondations", IFCPILE: "Pieux", IFCMEMBER: "Éléments de charpente", IFCPLATE: "Plaques et panneaux", IFCFURNISHINGELEMENT: "Mobilier", IFCFURNITURE: "Mobilier", IFCSANITARYTERMINAL: "Appareils sanitaires", IFCPIPESEGMENT: "Canalisations", IFCDUCTSEGMENT: "Gaines", IFCFLOWSEGMENT: "Canalisations et gaines", IFCFLOWTERMINAL: "Terminaux de réseau", IFCREINFORCINGBAR: "Armatures", IFCSPACE: "Espaces", IFCSITE: "Terrain", IFCGEOGRAPHICELEMENT: "Terrain", IFCBUILDINGELEMENTPROXY: "Autres éléments",
};
export const ifcTypeLabel = (t: string) => TYPES[t] ?? t.replace(/^IFC/, "").toLowerCase();

/** Première quantité trouvée, de la plus utile (nette) à la moins précise. */
const AREA = ["NetSideArea", "NetArea", "NetSurfaceArea", "GrossSideArea", "GrossArea", "NetFloorArea", "GrossFloorArea", "Area", "GrossSurfaceArea", "OuterSurfaceArea"];
const VOLUME = ["NetVolume", "GrossVolume", "Volume"];
const LENGTH = ["Length", "NetLength", "Depth", "Height"];
const SI: Record<string, number> = { KILO: 1e3, HECTO: 1e2, DECA: 10, DECI: 0.1, CENTI: 0.01, MILLI: 0.001 };

type Line = Record<string, unknown> & { expressID?: number };
const val = (x: unknown): unknown => (x && typeof x === "object" && "value" in x ? (x as { value: unknown }).value : x);
const num = (x: unknown) => {
  const n = Number(val(x));
  return x != null && Number.isFinite(n) ? n : null;
};
const refs = (x: unknown) => (Array.isArray(x) ? x : x ? [x] : []).map((r) => Number(val(r))).filter(Number.isFinite);

export function readIfc(api: IfcAPI, C: typeof import("web-ifc"), bytes: Uint8Array): IfcModel {
  const m = api.OpenModel(bytes, { COORDINATE_TO_ORIGIN: true });
  if (m < 0) throw new Error("IFC illisible");
  try {
    const ids = (type: number) => {
      const v = api.GetLineIDsWithType(m, type);
      return Array.from({ length: v.size() }, (_, i) => v.get(i));
    };
    const line = (id: number): Line | null => {
      try {
        return api.GetLine(m, id) as Line;
      } catch {
        return null; // une ligne abîmée ne doit pas empêcher d'ouvrir le reste
      }
    };

    // Unités du projet : une maquette peut être en millimètres, en pieds…
    const unit = { LENGTHUNIT: 1, AREAUNIT: 1, VOLUMEUNIT: 1 } as Record<string, number>;
    const power: Record<string, number> = { LENGTHUNIT: 1, AREAUNIT: 2, VOLUMEUNIT: 3 };
    for (const a of ids(C.IFCUNITASSIGNMENT)) for (const u of refs(line(a)?.Units)) {
      const l = line(u);
      const kind = String(val(l?.UnitType) ?? "");
      if (!l || !(kind in unit)) continue;
      const prefix = val(l.Prefix);
      if (prefix) unit[kind] = (SI[String(prefix)] ?? 1) ** power[kind];
      const conv = refs(l.ConversionFactor)[0];
      if (conv) unit[kind] = num(line(conv)?.ValueComponent) ?? 1;
    }

    const elements = new Map<number, IfcElement>();
    const parts: IfcPart[] = [];
    let triangles = 0;
    api.StreamAllMeshes(m, (mesh) => {
      const type = api.GetNameFromTypeCode(api.GetLineType(m, mesh.expressID)).toUpperCase();
      // Volumes d'air et réservations : ils cacheraient le bâtiment.
      if (type === "IFCSPACE" || type.startsWith("IFCOPENING")) return;
      for (let i = 0; i < mesh.geometries.size(); i++) {
        const g = mesh.geometries.get(i);
        const geo = api.GetGeometry(m, g.geometryExpressID);
        const raw = api.GetVertexArray(geo.GetVertexData(), geo.GetVertexDataSize());
        const index = new Uint32Array(api.GetIndexArray(geo.GetIndexData(), geo.GetIndexDataSize()));
        geo.delete();
        const n = raw.length / 6, t = g.flatTransformation;
        const position = new Float32Array(n * 3), normal = new Float32Array(n * 3);
        for (let k = 0; k < n; k++) {
          const [x, y, z, a, b, c] = raw.subarray(k * 6, k * 6 + 6);
          for (let r = 0; r < 3; r++) {
            position[k * 3 + r] = t[r] * x + t[r + 4] * y + t[r + 8] * z + t[r + 12];
            normal[k * 3 + r] = t[r] * a + t[r + 4] * b + t[r + 8] * c;
          }
        }
        triangles += index.length / 3;
        const hex = [g.color.x, g.color.y, g.color.z].map((v) => Math.round(Math.min(Math.max(v, 0), 1) * 255).toString(16).padStart(2, "0")).join("");
        parts.push({ element: mesh.expressID, color: `#${hex}`, opacity: Math.min(g.color.w || 1, 1), position, normal, index });
      }
      elements.set(mesh.expressID, { id: mesh.expressID, type, name: String(val(line(mesh.expressID)?.Name) ?? ""), storey: null, area: null, volume: null, length: null });
    });

    const storeys = ids(C.IFCBUILDINGSTOREY).map((id) => {
      const l = line(id);
      return { id, name: String(val(l?.Name) ?? val(l?.LongName) ?? "Étage"), elevation: (num(l?.Elevation) ?? 0) * unit.LENGTHUNIT };
    }).sort((a, b) => a.elevation - b.elevation);
    const levels = new Set(storeys.map((s) => s.id));
    // Éléments composés (escalier, toiture) : les morceaux héritent de l'étage de l'ensemble.
    const parent = new Map<number, number>();
    for (const r of ids(C.IFCRELAGGREGATES)) {
      const l = line(r);
      const p = refs(l?.RelatingObject)[0];
      for (const c of refs(l?.RelatedObjects)) parent.set(c, p);
    }
    const placed = new Map<number, number>();
    for (const r of ids(C.IFCRELCONTAINEDINSPATIALSTRUCTURE)) {
      const l = line(r);
      for (const e of refs(l?.RelatedElements)) placed.set(e, refs(l?.RelatingStructure)[0]);
    }
    for (const el of elements.values()) for (let p: number | undefined = el.id, k = 0; el.storey == null && p != null && k < 10; p = parent.get(p), k++) {
      const s = placed.get(p) ?? p;
      if (levels.has(s)) el.storey = s;
    }

    for (const r of ids(C.IFCRELDEFINESBYPROPERTIES)) {
      const l = line(r);
      const set = refs(l?.RelatingPropertyDefinition)[0];
      if (set == null || api.GetLineType(m, set) !== C.IFCELEMENTQUANTITY) continue;
      const found = new Map<string, number>();
      for (const q of refs(line(set)?.Quantities)) {
        const x = line(q);
        const v = num(x?.AreaValue) ?? num(x?.VolumeValue) ?? num(x?.LengthValue);
        const kind = x?.AreaValue ? "AREAUNIT" : x?.VolumeValue ? "VOLUMEUNIT" : "LENGTHUNIT";
        if (v != null && v > 0) found.set(String(val(x?.Name)), v * unit[kind]);
      }
      const pick = (names: string[]) => names.map((n) => found.get(n)).find((v) => v != null) ?? null;
      for (const e of refs(l?.RelatedObjects)) {
        const el = elements.get(e);
        if (!el) continue;
        el.area ??= pick(AREA);
        el.volume ??= pick(VOLUME);
        el.length ??= pick(LENGTH);
      }
    }
    return { elements: [...elements.values()], storeys, parts, triangles };
  } finally {
    api.CloseModel(m);
  }
}

export interface IfcTotal { label: string; count: number; measures: { key: "area" | "volume" | "length"; unit: string; label: string; value: number; missing: number }[] }
/** Totaux par type d'élément. `missing` : éléments sans cette quantité, à mesurer. */
export function ifcTotals(elements: IfcElement[]): IfcTotal[] {
  const groups = new Map<string, IfcElement[]>();
  for (const e of elements) {
    const k = ifcTypeLabel(e.type);
    const list = groups.get(k);
    if (list) list.push(e);
    else groups.set(k, [e]);
  }
  return [...groups].map(([label, list]) => ({
    label,
    count: list.length,
    measures: ([["area", "m²", "surface"], ["volume", "m³", "volume"], ["length", "ml", "longueur"]] as const).flatMap(([key, unit, name]) => {
      const known = list.filter((e) => e[key] != null);
      return known.length ? [{ key, unit, label: name, value: Math.round(known.reduce((s, e) => s + e[key]!, 0) * 100) / 100, missing: list.length - known.length }] : [];
    }),
  })).sort((a, b) => b.count - a.count);
}
