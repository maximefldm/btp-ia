import type { ExpressionSpecification as Exp, LayerSpecification, StyleSpecification } from "maplibre-gl";

export type MapLook = "dark" | "light" | "satellite";

/** Couleurs du fond : discrètes, pour que les chantiers ressortent. */
const PALETTE = {
  dark: { land: "#101830", town: "#141e3a", green: "#13271f", farm: "#152430", sand: "#1c2138", water: "#0c2b4d", river: "#17426f", minor: "#25314f", local: "#2d3a5e", main: "#3d4c78", big: "#5a6ba3", motorway: "#8f7447", casing: "#0a1022", rail: "#38456a", path: "#26314e", border: "#5b6a97", wall: "#1c2746", wall3d: "#273359", wall3dHigh: "#4a5c96", text: "#c3cbe0", strong: "#f5f7fd", halo: "#0a1022", street: "#97a2bf", blue: "#6fa8dc", trees: "#6f9c86" },
  light: { land: "#f4f4f1", town: "#ebebe8", green: "#dbe9d5", farm: "#ecefdd", sand: "#f0ead9", water: "#b9d8ee", river: "#9cc6e4", minor: "#ffffff", local: "#ffffff", main: "#ffffff", big: "#fdf1cf", motorway: "#f6cf8b", casing: "#cfd0d6", rail: "#b3b5c0", path: "#cfcac0", border: "#9a93b5", wall: "#dcdce2", wall3d: "#d3d5e0", wall3dHigh: "#b4badb", text: "#363b4d", strong: "#0c0e16", halo: "#ffffff", street: "#565c70", blue: "#2f6f9f", trees: "#4c7a55" },
} as const;

const symbo: Exp = ["get", "symbo"];
const has = (...parts: string[]): Exp => ["any", ...parts.map((p): Exp => ["in", p, symbo])] as Exp;
/** Une valeur par importance de route, de l'autoroute au chemin. */
const byRoad = <V extends string | number>(motorway: V, big: V, main: V, local: V, minor: V): Exp => ["case", has("AUTOROU"), motorway, has("BRET_AUTO", "PRINCIPALE"), big, has("REGIONALE"), main, has("LOCALE"), local, minor] as unknown as Exp;
const wide = (extra: number): Exp => ["interpolate", ["exponential", 1.6], ["zoom"], 5, byRoad(0.8, 0.4, 0, 0, 0), 9, byRoad(2 + extra, 1.2 + extra, 0.7, 0.3, 0), 12, byRoad(3.4 + extra, 2.4 + extra, 1.7 + extra, 1.1 + extra, 0.7), 15, byRoad(9 + extra, 7.5 + extra, 6.5 + extra, 5 + extra, 3.5 + extra), 18, byRoad(26 + extra, 24 + extra, 22 + extra, 18 + extra, 13 + extra)] as Exp;

const TOWNS: [size: number, from: number, to: number, ...typo: string[]][] = [
  [21, 3, 13, "commune 1", "TYPO_A_1", "BAT_COMMUNE_1", "BAT_COMMUNE_1_T"],
  [17, 4, 13, "commune 2 capitale", "commune 2", "TYPO_A_2", "BAT_COMMUNE_2", "BAT_COMMUNE-2", "BAT_COMMUNE_2_T"],
  [15, 6, 13, "commune 3 capitale", "commune 3", "TYPO_A_3", "BAT_COMMUNE_3", "BAT_COMMUNE_3_T"],
  [13, 8, 13, "TYPO_A_4", "BAT_COMMUNE_4", "BAT_COMMUNE_4_T"],
  [12, 10, 13, "TYPO_A_5", "TYPO_A_6", "TYPO_A_7", "BAT_COMMUNE_5", "BAT_COMMUNE_5_T", "BAT_CHEF_LIEU_COM", "BAT_CHEF_LIEU_COM_T", "BAT_CHEF_LIEU_COM-T"],
  [22, 13, 16, "TYPO_A_1", "TYPO_A_2"],
  [18, 13, 16, "TYPO_A_3", "TYPO_A_4"],
  [15, 13, 18, "TYPO_A_5", "TYPO_A_6", "TYPO_A_7"],
  [12, 14, 18, "TYPO_A_8", "TYPO_A_9", "TYPO_A_10", "BAT_QUARTIER", "BAT_QUARTIER_T"],
];

/** Fond de carte de BTP IA, dessiné à partir des données vectorielles « Plan IGN ». `origin` : adresse de l'application, qui sert les tuiles. */
export function mapStyle(look: MapLook, origin: string): StyleSpecification {
  const photo = look === "satellite", c = PALETTE[look === "light" ? "light" : "dark"];
  const area = (id: string, from: string, color: string, filter?: Exp, minzoom = 0): LayerSpecification => ({ id, type: "fill", source: "ign", "source-layer": from, minzoom, ...(filter ? { filter } : {}), paint: { "fill-color": color } });
  const line = (id: string, from: string, paint: Record<string, unknown>, filter?: Exp, minzoom = 0): LayerSpecification => ({ id, type: "line", source: "ign", "source-layer": from, minzoom, ...(filter ? { filter } : {}), layout: { "line-cap": "round", "line-join": "round" }, paint }) as LayerSpecification;
  const label = (id: string, from: string, field: string, size: unknown, color: string, more: { filter?: Exp; minzoom?: number; maxzoom?: number; along?: boolean; bold?: boolean; key?: number } = {}): LayerSpecification => ({
    id, type: "symbol", source: "ign", "source-layer": from, minzoom: more.minzoom ?? 0, maxzoom: more.maxzoom ?? 24, ...(more.filter ? { filter: more.filter } : {}),
    layout: { "text-field": ["get", field], "text-font": [more.bold ? "Source Sans Pro Semibold" : "Source Sans Pro Regular"], "text-size": size, "text-max-width": 8, "symbol-placement": more.along ? "line" : "point", "text-padding": 4, ...(more.along ? { "symbol-spacing": 340 } : {}) },
    paint: { "text-color": photo ? "#ffffff" : color, "text-halo-color": photo ? "#000000b3" : c.halo, "text-halo-width": 1.4 },
  }) as LayerSpecification;

  const roads: LayerSpecification[] = [["sou", 0.45], ["", 1], ["sup", 1]].flatMap(([s, opacity]) => {
    const from = `routier_route${s && `_${s}`}`;
    const layer = (id: string, color: unknown, extra: number): LayerSpecification => ({ id: `${from}-${id}`, type: "line", source: "ign", "source-layer": from, minzoom: 5, layout: { "line-cap": s === "sou" ? "butt" : "round", "line-join": "round", "line-sort-key": byRoad(5, 4, 3, 2, 1) }, paint: { "line-color": color, "line-width": wide(extra), "line-opacity": opacity } }) as LayerSpecification;
    return [layer("bord", c.casing, 1.6), layer("voie", byRoad(c.motorway, c.big, c.main, c.local, c.minor), 0)];
  });
  const names: LayerSpecification[] = [
    label("rues", "toponyme_routier_odonyme_lin", "nom_desabrege", ["interpolate", ["linear"], ["zoom"], 15, 10.5, 18, 14], c.street, { minzoom: 15, along: true }),
    label("numeros-routes", "toponyme_routier_numero_lin", "texte", 11, c.street, { minzoom: 9, maxzoom: 15, along: true, bold: true, filter: ["in", ["get", "txt_typo"], ["literal", ["Autoroute", "Nationale"]]] }),
    label("cours-d-eau", "toponyme_hydro_lin", "texte", 12, c.blue, { minzoom: 11, along: true }),
    label("plans-d-eau", "toponyme_hydro_ponc", "texte", 13, c.blue, { minzoom: 5 }),
    label("bois", "toponyme_ocs_ponc", "texte", 12, c.trees, { minzoom: 13, filter: ["==", symbo, "BOIS"] }),
    label("adresses", "toponyme_parcellaire_adresse_ponc", "numero", 11, c.street, { minzoom: 17.5 }),
    ...TOWNS.toReversed().map(([size, from, to, ...typo], i) => label(`lieu-${i}`, "toponyme_localite_ponc", "texte", ["interpolate", ["linear"], ["zoom"], from, size * 0.8, Math.min(from + 3, to), size], size > 12 ? c.strong : c.text, { minzoom: from, maxzoom: to, bold: size > 12, filter: ["in", ["get", "txt_typo"], ["literal", typo]] })),
  ];
  return {
    version: 8,
    name: `BTP IA ${look}`,
    glyphs: `${origin}/api/map/police/{fontstack}/{range}`,
    sources: {
      ign: { type: "vector", tiles: [`${origin}/api/map/plan/{z}/{x}/{y}`], maxzoom: 18 },
      ...(photo ? { photo: { type: "raster" as const, tiles: [`${origin}/api/map/photo/{z}/{x}/{y}`], tileSize: 256, maxzoom: 19 } } : {}),
    },
    light: { anchor: "viewport", color: "#ffffff", intensity: look === "light" ? 0.25 : 0.4, position: [1.3, 210, 35] },
    layers: photo
      ? [{ id: "fond", type: "background", paint: { "background-color": "#1a2320" } }, { id: "photo", type: "raster", source: "photo", paint: { "raster-fade-duration": 150 } }, ...names]
      : [
          { id: "fond", type: "background", paint: { "background-color": c.land } },
          area("ville", "bati_zone_surf", c.town),
          area("foret", "ocs_vegetation_surf", c.green, has("BOISEE", "FORET", "PEUPLERAIE", "LANDE", "MANGROVE")),
          area("cultures", "ocs_vegetation_surf", c.farm, has("VIGNE", "VERGER", "CANNE")),
          area("sols", "ocs_nature_sol_surf", c.sand),
          area("parcs", "bati_zai", c.green, ["in", ["get", "nature"], ["literal", ["Espace public Vert", "Golf", "Hippodrome", "Stade", "Aire de détente", "Camping", "Parc de loisirs", "Parc zoologique", "Autre équipement sportif"]]], 13),
          area("eau", "hydro_surf", c.water, has("SURFACE_D_EAU", "BASSIN", "MARINE")),
          line("rivieres", "hydro_reseau", { "line-color": c.river, "line-width": ["interpolate", ["linear"], ["zoom"], 8, 0.5, 14, 1.6, 18, 4] }, undefined, 8),
          line("chemins", "routier_chemin", { "line-color": c.path, "line-width": ["interpolate", ["linear"], ["zoom"], 13, 0.6, 18, 3], "line-dasharray": [2, 1.5] }, undefined, 13.5),
          line("voies-ferrees", "ferre", { "line-color": c.rail, "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.6, 18, 3] }, undefined, 10),
          ...roads,
          line("limites-regions", "limite_lin", { "line-color": c.border, "line-width": 1, "line-opacity": 0.35, "line-dasharray": [3, 2] }, has("LIM_REGION", "LIM_DEPARTEMENT"), 6),
          line("frontieres", "limite_lin", { "line-color": c.border, "line-width": 1.4, "line-opacity": 0.8 }, has("LIM_ETAT")),
          { id: "batiments", type: "fill-extrusion", source: "ign", "source-layer": "bati_surf", minzoom: 13.5, paint: { "fill-extrusion-color": ["interpolate", ["linear"], ["to-number", ["get", "hauteur"], 5], 3, c.wall3d, 40, c.wall3dHigh], "fill-extrusion-height": ["interpolate", ["linear"], ["zoom"], 13.5, 0, 15, ["to-number", ["get", "hauteur"], 5]], "fill-extrusion-opacity": 0.92, "fill-extrusion-vertical-gradient": true } },
          ...names,
        ],
  };
}

export interface Spot { id: string; lat: number; lon: number }
export interface Group<P extends Spot> { key: string; lat: number; lon: number; points: P[] }

/** Position dans le monde, en pixels d'écran, à un niveau de zoom. */
export const toPixels = (lat: number, lon: number, zoom: number) => {
  const s = 512 * 2 ** zoom, r = (lat * Math.PI) / 180;
  return { x: ((lon + 180) / 360) * s, y: ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * s };
};

/** Repères trop proches réunis en un seul, avec leur nombre. L'ordre des points ne dépend pas du zoom : rien ne saute à l'écran. */
export function groupSpots<P extends Spot>(points: P[], zoom: number, gap = 46): Group<P>[] {
  const out: (Group<P> & { x: number; y: number })[] = [];
  for (const p of points) {
    const at = toPixels(p.lat, p.lon, zoom);
    const g = out.find((o) => Math.hypot(o.x - at.x, o.y - at.y) < gap);
    if (g) g.points.push(p);
    else out.push({ key: p.id, lat: p.lat, lon: p.lon, points: [p], ...at });
  }
  return out.map(({ key, points: l }) => ({ key: l.length > 1 ? `${key}+${l.length}` : key, lat: l.reduce((s, p) => s + p.lat, 0) / l.length, lon: l.reduce((s, p) => s + p.lon, 0) / l.length, points: l }));
}
