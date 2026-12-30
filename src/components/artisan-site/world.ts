/** Décor des sites d'artisans : vraie vallée photographiée, herbe, arbres, pluie, et matières photographiées (Poly Haven, CC0). */
import * as THREE from "three";
import { GroundedSkybox } from "three/examples/jsm/objects/GroundedSkybox.js";

export type Shots = Record<"paysage" | "orage" | "bois" | "boisN" | "enduit" | "enduitN" | "gravier" | "gravierN" | "ardoise" | "ardoiseN" | "herbe", THREE.Texture>;
const FILES: Record<keyof Shots, string> = { paysage: "paysage-petit", orage: "orage", bois: "bois", boisN: "bois-relief", enduit: "enduit", enduitN: "enduit-relief", gravier: "gravier", gravierN: "gravier-relief", ardoise: "ardoise", ardoiseN: "ardoise-relief", herbe: "herbe" };
const loader = new THREE.TextureLoader();
export async function loadShots(base: string): Promise<Shots> {
  const made = await Promise.all((Object.keys(FILES) as (keyof Shots)[]).map(async (k) => {
    const t = await loader.loadAsync(`${base}${FILES[k]}.webp`);
    if (!k.endsWith("N")) t.colorSpace = THREE.SRGBColorSpace;
    if (k !== "orage") t.wrapS = THREE.RepeatWrapping;
    if (k !== "paysage" && k !== "orage") { t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; }
    if (k === "orage") t.wrapS = THREE.RepeatWrapping;
    return [k, t] as const;
  }));
  return Object.fromEntries(made) as Shots;
}
export const loadWide = async (base: string) => { const t = await loader.loadAsync(`${base}paysage.webp`); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 4; return t; };

/** Plaque une photo de matière à l'échelle réelle, quelle que soit la taille de la pièce. `along` : le fil du bois suit la longueur. */
export function real(m: THREE.MeshStandardMaterial, map: THREE.Texture, normal: THREE.Texture | null, metres: number, along = false, bump = 1) {
  m.map = map;
  if (normal) { m.normalMap = normal; m.normalScale.setScalar(bump); }
  m.customProgramCacheKey = () => `reel${metres}${along}`;
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <uv_vertex>", `#include <uv_vertex>
      {
        mat4 im = modelMatrix;
        #ifdef USE_INSTANCING
          im = modelMatrix * instanceMatrix;
        #endif
        vec3 sc = vec3(length(im[0].xyz), length(im[1].xyz), length(im[2].xyz));
        vec3 q = position * sc, an = abs(normal);
        vec2 w = an.x > .6 ? q.zy : an.y > .6 ? q.xz : q.xy;
        vec2 ext = an.x > .6 ? sc.zy : an.y > .6 ? sc.xz : sc.xy;
        ${along ? "if (ext.y > ext.x) w = w.yx;" : ""}
        #ifdef USE_INSTANCING
          w += fract(sin(vec2(dot(instanceMatrix[3].xyz, vec3(12.98, 78.23, 37.7)), dot(instanceMatrix[3].xyz, vec3(39.3, 11.1, 83.1)))) * 4375.5);
        #endif
        w /= ${metres.toFixed(3)};
        #ifdef USE_MAP
          vMapUv = w;
        #endif
        #ifdef USE_NORMALMAP
          vNormalMapUv = w;
        #endif
      }`);
  };
  return m;
}

/** Ciel et sol : une vallée photographiée. L'orage remplace le ciel, la nuit assombrit tout et allume les étoiles. */
export function valley(shots: Shots, turn: number) {
  const uniforms = { day: { value: shots.paysage }, storm: { value: shots.orage }, rain: { value: 0 }, night: { value: 0 }, gain: { value: 1 } };
  const form = new GroundedSkybox(shots.paysage, 5, 170, 96);
  const paint = new THREE.ShaderMaterial({
    uniforms, depthWrite: false,
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
    fragmentShader: `varying vec2 vUv; uniform sampler2D day, storm; uniform float rain, night, gain;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5); }
      void main(){
        vec3 c = texture2D(day, vUv).rgb;
        float l = dot(c, vec3(.3, .6, .1)), up = smoothstep(.505, .53, vUv.y);
        float open = up * smoothstep(.085, .19, l + (c.b - c.r) * .35);
        vec3 grey = texture2D(storm, vec2(vUv.x * 1., clamp((vUv.y - .5) * 2., .02, .98))).rgb;
        vec3 wet = mix(vec3(l), c, .55) * vec3(.42, .46, .5);
        // Brume de pluie au pied des montagnes
        wet = mix(wet, vec3(.2, .22, .25), up * (1. - open) * .45);
        c = mix(c, mix(wet, grey * vec3(.42, .47, .55), open), rain);
        vec3 dark = mix(c * vec3(.018, .03, .055), mix(vec3(.012, .022, .06), vec3(.045, .06, .11), pow(1. - clamp((vUv.y - .5) * 2.4, 0., 1.), 3.)), open);
        vec2 g = vUv * vec2(900., 450.), cell = floor(g);
        float s = step(.9965, h(cell)) * smoothstep(.45, .0, length(fract(g) - .5)) * open * (1. - rain);
        c = mix(c, dark + s * vec3(.75, .8, 1.) * h(cell + 3.), night);
        gl_FragColor = vec4(c * gain, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  (form.material as THREE.Material).dispose();
  const box = new THREE.Mesh(form.geometry, paint);
  box.position.y = 4.98; box.rotation.y = turn; box.renderOrder = -10; box.frustumCulled = false;
  return { box, uniforms };
}

/** Bouquet de feuilles dessiné une fois, posé des milliers de fois. */
function sprig() {
  const c = document.createElement("canvas"); c.width = c.height = 256;
  const g = c.getContext("2d")!;
  let s = 5; const r = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  for (let i = 0; i < 46; i++) {
    const a = r() * 6.28, d = Math.sqrt(r()) * 98, l = 17 + r() * 13;
    g.save(); g.translate(128 + Math.cos(a) * d, 128 + Math.sin(a) * d); g.rotate(a + (r() - 0.5) * 1.8);
    const k = 0.55 + (i / 46) * 0.45, f = g.createLinearGradient(0, -l / 2, 0, l / 2);
    f.addColorStop(0, `rgb(${215 * k},${225 * k},${185 * k})`); f.addColorStop(0.5, `rgb(${165 * k},${185 * k},${130 * k})`); f.addColorStop(1, `rgb(${235 * k},${240 * k},${205 * k})`);
    g.fillStyle = f; g.beginPath(); g.moveTo(-l, 0); g.quadraticCurveTo(0, -l * 0.62, l, 0); g.quadraticCurveTo(0, l * 0.62, -l, 0); g.fill(); g.restore();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

type Blob = { at: [number, number, number]; r: [number, number, number]; n: number; square?: boolean };
/** Feuillages : cartes de feuilles tournées dans tous les sens, éclairées comme un volume rond. */
export function leaves(blobs: Blob[], card: number, time: { value: number }) {
  const geo = new THREE.PlaneGeometry(1, 1), map = sprig();
  const total = blobs.reduce((s, b) => s + b.n, 0), out = new Float32Array(total * 3);
  const mat = new THREE.MeshStandardMaterial({ map, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.75 });
  mat.onBeforeCompile = (s) => {
    s.uniforms.vent = time;
    s.vertexShader = `attribute vec3 dehors; uniform float vent;\n${s.vertexShader}`
      .replace("#include <defaultnormal_vertex>", "vec3 transformedNormal = normalMatrix * normalize(dehors);")
      .replace("#include <begin_vertex>", "vec3 transformed = position; transformed.x += sin(vent * 1.7 + instanceMatrix[3].x * 1.3 + instanceMatrix[3].y) * .07; transformed.y += cos(vent * 1.3 + instanceMatrix[3].z * 1.7) * .05;");
    s.fragmentShader = s.fragmentShader.replace("#include <normal_fragment_begin>", "vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;");
  };
  const mesh = new THREE.InstancedMesh(geo, mat, total);
  let s = 11; const r = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), d = new THREE.Vector3(), c = new THREE.Color();
  let i = 0;
  for (const b of blobs) for (let k = 0; k < b.n; k++, i++) {
    if (b.square) { d.set(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1); const f = Math.floor(r() * 5); if (f < 2) d.z = f ? 1 : -1; else if (f < 4) d.y = 1; else d.x = r() < 0.5 ? 1 : -1; }
    else { d.set(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1).normalize().multiplyScalar(0.62 + 0.42 * Math.sqrt(r())); }
    v.set(b.at[0] + d.x * b.r[0], b.at[1] + d.y * b.r[1], b.at[2] + d.z * b.r[2]);
    q.setFromEuler(e.set(r() * 6.28, r() * 6.28, r() * 6.28));
    const w = card * (0.7 + r() * 0.6);
    mesh.setMatrixAt(i, m.compose(v, q, new THREE.Vector3(w, w, w)));
    const n = d.clone().normalize(); n.y += 0.35; n.normalize(); out.set([n.x, n.y, n.z], i * 3);
    // Plus sombre au cœur et dessous, plus clair au bord et dessus.
    const lum = 0.42 + 0.34 * (d.y * 0.5 + 0.5) + r() * 0.16;
    mesh.setColorAt(i, c.setRGB(0.42 * lum, 0.62 * lum, 0.2 * lum));
  }
  geo.setAttribute("dehors", new THREE.InstancedBufferAttribute(out, 3));
  mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false;
  mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.42, side: THREE.DoubleSide });
  return mesh;
}

/** Pelouse en vrais brins autour de la maison. `free(x, z)` : faux là où il y a la maison, l'allée ou la terrasse. */
export function lawn(count: number, free: (x: number, z: number) => boolean, time: { value: number }) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, -0.36, 0.5, 0.06, 0.36, 0.5, 0.06, 0, 1, 0.22], 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute([0, 1, 0.3, 0, 1, 0.3, 0, 1, 0.3, 0, 1, 0.3, 0, 1, 0.3], 3));
  geo.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4]);
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.85, side: THREE.DoubleSide });
  mat.onBeforeCompile = (s) => {
    s.uniforms.vent = time;
    s.vertexShader = `uniform float vent; varying float haut;\n${s.vertexShader}`
      .replace("#include <defaultnormal_vertex>", "vec3 transformedNormal = normalMatrix * vec3(0., 1., 0.);")
      .replace("#include <begin_vertex>", "vec3 transformed = position; haut = position.y; float vv = sin(vent * 1.5 + instanceMatrix[3].x * .55 + instanceMatrix[3].z * .35) * .5 + sin(vent * 3.1 + instanceMatrix[3].x * 2.) * .2; transformed.z += vv * .9 * position.y * position.y;");
    s.fragmentShader = `varying float haut;\n${s.fragmentShader}`
      .replace("#include <normal_fragment_begin>", "vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;")
      .replace("#include <color_fragment>", "#include <color_fragment>\n diffuseColor.rgb *= mix(.3, 1.25, haut);");
  };
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  let s = 23, i = 0; const r = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color();
  while (i < count) {
    const a = r() * 6.28, d = 21 * Math.sqrt(r()), x = 1.5 + Math.cos(a) * d * 1.15, z = 2.5 + Math.sin(a) * d;
    if (!free(x, z)) continue;
    const tall = (0.14 + r() * 0.2) * (d > 15 ? Math.max(0.15, 1 - (d - 15) / 7) : 1);
    q.setFromEuler(e.set((r() - 0.5) * 0.7, r() * 6.28, (r() - 0.5) * 0.7));
    mesh.setMatrixAt(i, m.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(0.026 + r() * 0.024, tall, tall)));
    const l = 0.75 + r() * 0.5, dry = r() < 0.12 ? 1 : 0;
    mesh.setColorAt(i++, c.setRGB((0.23 + dry * 0.14) * l, (0.27 + dry * 0.05) * l, 0.05 * l));
  }
  mesh.receiveShadow = true; mesh.frustumCulled = false;
  return mesh;
}

/** Pluie : des milliers de traits qui tombent, dessinés par la carte graphique. */
export function downpour(count: number, time: { value: number }) {
  const pos = new Float32Array(count * 6), k = new Float32Array(count * 2), sp = new Float32Array(count * 2);
  let s = 3; const r = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  for (let i = 0; i < count; i++) {
    const x = r() * 44 - 21, y = r() * 20, z = r() * 40 - 16, v = 15 + r() * 7;
    pos.set([x, y, z, x, y, z], i * 6); k.set([0, 1], i * 2); sp.set([v, v], i * 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3)); geo.setAttribute("bout", new THREE.BufferAttribute(k, 1)); geo.setAttribute("vite", new THREE.BufferAttribute(sp, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { vent: time, force: { value: 0 } },
    vertexShader: "attribute float bout, vite; uniform float vent; varying float b; void main(){ b = bout; vec3 p = position; p.y = mod(p.y - vent * vite, 20.); p.x -= (20. - p.y) * .12; p += vec3(.07, .62, 0.) * bout; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }",
    fragmentShader: "uniform float force; varying float b; void main(){ gl_FragColor = vec4(.8, .87, .95, force * .42 * b); }",
  });
  const mesh = new THREE.LineSegments(geo, mat); mesh.frustumCulled = false; mesh.visible = false;
  return { mesh, set(v: number) { mat.uniforms.force.value = v; mesh.visible = v > 0.02; } };
}

/** Éclaboussures : `spots` donne la place de chaque goutte qui frappe. */
export function splashes(spots: [number, number, number][], time: { value: number }) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(spots.flat(), 3));
  geo.setAttribute("quand", new THREE.Float32BufferAttribute(spots.map((_, i) => (i * 0.618) % 1), 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { vent: time, force: { value: 0 }, dpr: { value: 1 } },
    vertexShader: "attribute float quand; uniform float vent, dpr; varying float a; void main(){ a = fract(vent * 1.9 + quand); vec4 v = viewMatrix * vec4(position + vec3(0., a * (1. - a) * .5, 0.), 1.); gl_Position = projectionMatrix * v; gl_PointSize = dpr * (40. + 90. * a) / -v.z; }",
    fragmentShader: "uniform float force; varying float a; void main(){ float d = length(gl_PointCoord - .5) * 2.; float ring = smoothstep(1., .8, d) * smoothstep(.45, .8, d); gl_FragColor = vec4(.9, .95, 1., ring * (1. - a) * force * .55); }",
  });
  const mesh = new THREE.Points(geo, mat); mesh.frustumCulled = false; mesh.visible = false;
  return { mesh, set(v: number, dpr: number) { mat.uniforms.force.value = v; mat.uniforms.dpr.value = dpr; mesh.visible = v > 0.02; } };
}

/** Halo doux autour d'une lampe allumée. */
export function halo() {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d")!, f = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  f.addColorStop(0, "rgba(255,214,150,.9)"); f.addColorStop(0.25, "rgba(255,180,95,.32)"); f.addColorStop(1, "rgba(255,160,70,0)");
  g.fillStyle = f; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.SpriteMaterial({ map: t, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 });
}
