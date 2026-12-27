import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { WatchClassId, ZoneId } from '../../domain/types.ts';
import { isSoftwareWebGL } from './detectWebGL.ts';
import {
  getEditionById,
  type WatchEditionId,
  type WatchEditionSpec,
} from './watchEditions.ts';
import {
  BEZEL_THEMES,
  CASE_METALS,
  DIAL_THEMES,
  drawDialPattern,
} from './watchThemes.ts';
import {
  captureSceneBehind,
  createSapphireMaterial,
  createWatchUniforms,
  finishMaterial,
} from './watchShaders.ts';

// Decode geometry off the main thread
// eslint-disable-next-line react-hooks/rules-of-hooks -- not a React hook
MeshoptDecoder.useWorkers(2);

export interface WatchRig {
  root: THREE.Group;
  layers: Record<ZoneId, THREE.Object3D>;
  /** Pre-collected standard materials per zone so rAF loops NEVER call scene.traverse() */
  zoneMaterials: Record<ZoneId, THREE.MeshStandardMaterial[]>;
  animated: {
    balanceWheel: THREE.Object3D;
    escapeWheel: THREE.Object3D;
    centerGear: THREE.Object3D;
    hourHand: THREE.Object3D;
    minuteHand: THREE.Object3D;
    secondsHand: THREE.Object3D;
  };
  assembledZ: Record<ZoneId, number>;
  explodedZ: Record<ZoneId, number>;
  /** Uniform wear multiplier (0 = freshly overhauled, 1 = damaged crystal & scuffed case) */
  setWear: (wear: number) => void;
  /** Sweeps a physical 3D restoration wave across the watch geometry (-2.6 .. +2.6) */
  setPolishWave: (waveX: number, glow: number) => void;
  dispose: () => void;
}

const ZONE_IDS: readonly ZoneId[] = [
  'crystal',
  'bezel',
  'dial',
  'movement',
  'case_bracelet',
];

const ASSEMBLED_Z: Record<ZoneId, number> = {
  case_bracelet: 0,
  movement: 0,
  dial: 0,
  bezel: 0,
  crystal: 0,
};

const EXPLODED_Z: Record<ZoneId, number> = {
  case_bracelet: -1.15,
  movement: -0.35,
  dial: 0.48,
  bezel: 1.25,
  crystal: 2.02,
};

// ---------------------------------------------------------------------------
// Module-level caches: zero redundant GLB fetches, zero redundant texture work
// ---------------------------------------------------------------------------
const glbCache = new Map<WatchClassId, Promise<THREE.Group>>();
const envCache = new WeakMap<THREE.WebGLRenderer, THREE.Texture>();

type SharedTextureName =
  | 'brushed'
  | 'geneva'
  | 'perlage'
  | 'leather'
  | 'leatherPlain';
const sharedTextures: Partial<Record<SharedTextureName, THREE.CanvasTexture>> =
  {};
const uploaded = new WeakMap<THREE.WebGLRenderer, WeakSet<THREE.Texture>>();
const dialTextureCache = new Map<string, THREE.CanvasTexture>();
const bezelTextureCache = new Map<string, THREE.CanvasTexture>();

/** A dial takes over 20 MB of video memory, so only the latest ones stay loaded. */
const TEXTURES_KEPT = 4;

function getCachedTexture(
  cache: Map<string, THREE.CanvasTexture>,
  key: string,
  draw: () => THREE.CanvasTexture,
): THREE.CanvasTexture {
  const texture = cache.get(key) ?? draw();
  cache.delete(key);
  cache.set(key, texture);
  for (const [oldKey, old] of cache) {
    if (cache.size <= TEXTURES_KEPT) break;
    cache.delete(oldKey);
    old.dispose();
  }
  return texture;
}

function loadRawWatchGlb(watchClass: WatchClassId): Promise<THREE.Group> {
  const cached = glbCache.get(watchClass);
  if (cached) return cached;

  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const url = `${import.meta.env.BASE_URL}models/${watchClass}.glb`;

  const promise = loader
    .loadAsync(url)
    .then((gltf) => gltf.scene)
    .catch((err) => {
      glbCache.delete(watchClass);
      throw err;
    });

  glbCache.set(watchClass, promise);
  return promise;
}

/** A diffuser panel: even in the middle, soft on the edges, like a real light tent. */
function createSoftboxTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const edge = (t: number) => {
    const d = Math.min(1, Math.min(t, 1 - t) / 0.16);
    return d * d * (3 - 2 * d);
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = edge(x / (size - 1)) * edge(y / (size - 1));
      const p = (y * size + x) * 4;
      img.data[p] = img.data[p + 1] = img.data[p + 2] = Math.round(v * 255);
      img.data[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(canvas);
}

/**
 * Product-photography light tent: hard-edged panels with black gaps between them.
 * The gaps matter as much as the light, they are what makes steel read as steel.
 */
export function createLuxuryStudioEnvironment(
  renderer: THREE.WebGLRenderer,
): THREE.Texture {
  const existing = envCache.get(renderer);
  if (existing) return existing;

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#07090c');
  const panelTex = createSoftboxTexture();

  const addPanel = (
    w: number,
    h: number,
    pos: [number, number, number],
    color: string,
    intensity: number,
  ) => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({
        map: panelTex,
        color: new THREE.Color(color).multiplyScalar(intensity),
        transparent: true,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    mesh.position.set(...pos);
    mesh.lookAt(0, 0, 0);
    envScene.add(mesh);
  };

  // Overhead key panel
  addPanel(12, 5, [1, 8, 4.5], '#fff6ea', 3.7);
  // Tall strips left and right of the lens
  addPanel(2.6, 13, [-7.6, 1.5, 4.6], '#dbe8ff', 4.2);
  addPanel(2.2, 12, [8, 0.5, 3.6], '#fff0dc', 3.8);
  // Large, dim front fill: keeps faces turned to the camera from going black
  addPanel(9, 8, [-3.5, 3.5, 9], '#cfd8e6', 0.62);
  addPanel(7, 4, [4.5, -4.5, 8], '#dfe1e4', 0.42);
  // Rim strips behind the watch outline the case against the dark page
  addPanel(12, 2.2, [0, 6, -7], '#e6eeff', 3.4);
  addPanel(2.4, 10, [-8, -1, -4.5], '#bcd2ff', 2.6);
  addPanel(10, 2, [1, -7.5, -1.5], '#f2e6d2', 1.5);

  // Reflections are the slowest part of loading when the processor draws them
  const size = isSoftwareWebGL() ? 64 : 512;
  const rt = pmrem.fromScene(envScene, 0.012, 0.1, 100, { size });
  pmrem.dispose();
  envScene.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      (obj.material as THREE.Material).dispose();
    }
  });
  panelTex.dispose();

  envCache.set(renderer, rt.texture);
  return rt.texture;
}

/** One key light with a real shadow (hands and markers on the dial) and a cool rim. */
export function setupWatchStudioLights(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
): void {
  renderer.shadowMap.enabled = !isSoftwareWebGL();
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const key = new THREE.DirectionalLight('#fff3e2', 2.1);
  key.position.set(2.6, 4.6, 6.2);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.radius = 2.4;
  key.shadow.bias = -0.0006;
  key.shadow.normalBias = 0.004;
  const cam = key.shadow.camera;
  cam.left = cam.bottom = -1.75;
  cam.right = cam.top = 1.75;
  cam.near = 3;
  cam.far = 12;
  scene.add(key);

  const rim = new THREE.DirectionalLight('#9cc2f5', 0.7);
  rim.position.set(-4.8, 2.5, -2.4);
  scene.add(rim);
}

// ---------------------------------------------------------------------------
// High-resolution procedural horology textures (cached once per session)
// ---------------------------------------------------------------------------
function createBrushedSteelTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#c8ced8';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y++) {
    const wave =
      Math.sin(y * 1.9) * 0.4 +
      Math.cos(y * 5.7) * 0.34 +
      Math.sin(y * 14.3) * 0.26;
    const v = Math.max(146, Math.min(242, Math.round(198 + wave * 34)));
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 4})`;
    ctx.fillRect(0, y, size, 1);
  }
  for (let i = 0; i < 900; i++) {
    const y = (i * 9.7) % size;
    const x = (i * 71.3) % size;
    const len = 80 + ((i * 43) % 240);
    const bright = i % 2 === 0 ? 240 : 128;
    ctx.fillStyle = `rgba(${bright},${bright},${bright},0.28)`;
    ctx.fillRect(x, y, len, 1);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.anisotropy = 8;
  tex.flipY = false;
  return tex;
}

function createGenevaStripesTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#aeb5c2';
  ctx.fillRect(0, 0, size, size);

  const stripes = 14;
  const stripeW = size / stripes;
  for (let i = 0; i < stripes; i++) {
    const x = i * stripeW;
    const g = ctx.createLinearGradient(x, 0, x + stripeW, 0);
    g.addColorStop(0, '#747c8a');
    g.addColorStop(0.24, '#dbe1eb');
    g.addColorStop(0.55, '#b4bcc9');
    g.addColorStop(0.88, '#ced5e1');
    g.addColorStop(1, '#6a7280');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, stripeW, size);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.flipY = false;
  return tex;
}

function createPerlageTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#8d94a0';
  ctx.fillRect(0, 0, size, size);

  const step = 28;
  for (let y = 0; y <= size + step; y += step * 0.72) {
    for (let x = 0; x <= size + step; x += step * 0.72) {
      const g = ctx.createRadialGradient(x, y, 1, x, y, step * 0.55);
      g.addColorStop(0, '#cfd6e2');
      g.addColorStop(0.5, '#8a919e');
      g.addColorStop(0.85, '#bcc4d1');
      g.addColorStop(1, 'rgba(130,136,148,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, step * 0.55, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  return tex;
}

function createLeatherTexture(
  [base, scale, edge, gap]: readonly [string, string, string, string],
): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);

  // Authentic rectangular alligator scale pattern with soft bevel shading
  const rows = 10;
  const rowH = size / rows;
  for (let r = 0; r < rows; r++) {
    const y0 = r * rowH;
    const cols = 7;
    const colW = size / cols;
    const shift = (r % 2) * (colW * 0.35);
    for (let c = -1; c <= cols; c++) {
      const x0 = c * colW + shift;
      const g = ctx.createRadialGradient(
        x0 + colW * 0.5,
        y0 + rowH * 0.45,
        4,
        x0 + colW * 0.5,
        y0 + rowH * 0.5,
        colW * 0.65,
      );
      g.addColorStop(0, scale);
      g.addColorStop(0.75, edge);
      g.addColorStop(1, gap);
      ctx.fillStyle = g;
      ctx.fillRect(x0 + 2, y0 + 2, colW - 4, rowH - 4);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 4);
  tex.flipY = false;
  return tex;
}

const SHARED_FACTORIES: Record<SharedTextureName, () => THREE.CanvasTexture> = {
  brushed: createBrushedSteelTexture,
  geneva: createGenevaStripesTexture,
  perlage: createPerlageTexture,
  leather: () =>
    createLeatherTexture(['#36241b', '#4a3226', '#2e1e16', '#170f0b']),
  // Colourless, so the strap takes exactly the dye it is given
  leatherPlain: () =>
    createLeatherTexture(['#8a8a8a', '#ffffff', '#b4b4b4', '#5c5c5c']),
};

function getSharedTexture(name: SharedTextureName): THREE.CanvasTexture {
  return (sharedTextures[name] ??= SHARED_FACTORIES[name]());
}

function getDialTexture(edition: WatchEditionSpec): THREE.CanvasTexture {
  return getCachedTexture(dialTextureCache, edition.id, () =>
    drawDialTexture(edition),
  );
}

/** Dial and bezel are drawn at double size, except when the processor draws the page */
function textureDetail(): number {
  return isSoftwareWebGL() ? 1 : 2;
}

function drawDialTexture({
  watchClass,
  dialTheme,
}: WatchEditionSpec): THREE.CanvasTexture {
  const { colors, light: isLightDial = false, pattern } = DIAL_THEMES[dialTheme];
  const detail = textureDetail();
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size * detail;
  canvas.height = size * detail;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(detail, detail);
  const cx = size / 2;
  const cy = size / 2;

  const grad = ctx.createRadialGradient(cx, cy - 110, 24, cx, cy, size * 0.54);
  grad.addColorStop(0, colors[0]);
  grad.addColorStop(0.55, colors[1]);
  grad.addColorStop(1, colors[2]);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  if (pattern) drawDialPattern(ctx, size, pattern, isLightDial);

  // Outer perimeter vignette where dial meets angled rehaut (authentic depth)
  const rimShade = ctx.createRadialGradient(cx, cy, size * 0.41, cx, cy, size * 0.5);
  rimShade.addColorStop(0, 'rgba(0,0,0,0)');
  rimShade.addColorStop(1, isLightDial ? 'rgba(20,16,12,0.28)' : 'rgba(0,0,0,0.52)');
  ctx.fillStyle = rimShade;
  ctx.fillRect(0, 0, size, size);

  // Chemin-de-fer precision railway minute / 1/5th-second track
  ctx.save();
  ctx.translate(cx, cy);
  const trackOuter = size * 0.468;
  const trackInner = size * 0.444;
  ctx.beginPath();
  ctx.arc(0, 0, trackOuter, 0, Math.PI * 2);
  ctx.strokeStyle = isLightDial
    ? 'rgba(42, 34, 24, 0.38)'
    : 'rgba(212, 175, 106, 0.38)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const totalTicks = watchClass === 'chronograph' ? 300 : 60;
  for (let i = 0; i < totalTicks; i++) {
    const angle = (i / totalTicks) * Math.PI * 2 - Math.PI / 2;
    const isHour = i % (totalTicks / 12) === 0;
    const isMin = i % (totalTicks / 60) === 0;
    const r0 = isHour
      ? trackInner - 14
      : isMin
        ? trackInner - 4
        : trackInner + 5;
    ctx.beginPath();
    ctx.moveTo(Math.cos(angle) * r0, Math.sin(angle) * r0);
    ctx.lineTo(Math.cos(angle) * trackOuter, Math.sin(angle) * trackOuter);
    ctx.strokeStyle = isLightDial
      ? isHour
        ? 'rgba(22,20,18,0.9)'
        : isMin
          ? 'rgba(22,20,18,0.54)'
          : 'rgba(60,55,48,0.28)'
      : isHour
        ? 'rgba(242,240,235,0.92)'
        : isMin
          ? 'rgba(242,240,235,0.58)'
          : 'rgba(142,149,160,0.32)';
    ctx.lineWidth = isHour ? 2.6 : isMin ? 1.5 : 0.85;
    ctx.stroke();
  }
  ctx.restore();

  // Brand typography at 12 o'clock
  ctx.fillStyle = isLightDial ? '#181614' : '#F2F0EB';
  ctx.font = '600 38px "Cormorant Garamond", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('CALIBRE', cx, cy - 178);

  ctx.fillStyle = isLightDial ? '#9C7A3C' : '#D4AF6A';
  ctx.fillRect(cx - 36, cy - 163, 72, 1.6);

  ctx.fillStyle = isLightDial ? '#7A5E2B' : '#D4AF6A';
  ctx.font = '500 13px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(
    watchClass === 'dress'
      ? 'GENÈVE · AUTOMATIC'
      : watchClass === 'diver'
        ? '300M · AUTOMATIC'
        : 'CALIBRE CS1 · CHRONOGRAPH',
    cx,
    cy - 140,
  );

  // Chronograph recessed subdials at 9 and 3 o'clock (exact coordinates matching 3D recessed wells!)
  if (watchClass === 'chronograph') {
    const subs = [
      { x: cx - 190, y: cy - 8, label: '60' },
      { x: cx + 190, y: cy - 8, label: '30' },
    ];
    for (const sub of subs) {
      ctx.beginPath();
      ctx.arc(sub.x, sub.y, 96, 0, Math.PI * 2);
      ctx.fillStyle = isLightDial ? '#111318' : '#07090d';
      ctx.fill();

      for (let r = 16; r <= 88; r += 4.5) {
        ctx.beginPath();
        ctx.arc(sub.x, sub.y, r, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255,255,255,0.065)';
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
      for (let t = 0; t < 12; t++) {
        const a = (t / 12) * Math.PI * 2 - Math.PI / 2;
        ctx.beginPath();
        ctx.moveTo(sub.x + Math.cos(a) * 68, sub.y + Math.sin(a) * 68);
        ctx.lineTo(sub.x + Math.cos(a) * 86, sub.y + Math.sin(a) * 86);
        ctx.strokeStyle = 'rgba(242,240,235,0.88)';
        ctx.lineWidth = t % 3 === 0 ? 2.6 : 1.3;
        ctx.stroke();
      }
      ctx.fillStyle = '#D4DCE8';
      ctx.font = '600 17px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(sub.label, sub.x, sub.y - 48);
    }
  }

  if (watchClass === 'diver') {
    ctx.fillStyle = '#07090d';
    ctx.fillRect(cx + 196, cy - 30, 74, 60);
    ctx.fillStyle = '#F2F0EB';
    ctx.font = '600 33px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('26', cx + 233, cy + 11);
  }

  if (watchClass !== 'chronograph') {
    ctx.fillStyle = isLightDial ? '#5a5347' : '#8E95A0';
    ctx.font = '500 12px "Plus Jakarta Sans", sans-serif';
    // Either side of the marker at 6, where real dials carry their origin
    ctx.textAlign = 'right';
    ctx.fillText('CALIBRE', cx - 24, cy + 432);
    ctx.textAlign = 'left';
    ctx.fillText('DEMO', cx + 24, cy + 432);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.flipY = false;
  return texture;
}

function getBezelTexture(edition: WatchEditionSpec): THREE.CanvasTexture | null {
  const { bezelTheme, watchClass, caseMetal } = edition;
  if (bezelTheme === 'none') return null;
  const warm = CASE_METALS[caseMetal].warm ?? false;
  return getCachedTexture(
    bezelTextureCache,
    `${watchClass}:${bezelTheme}:${warm}`,
    () => drawBezelTexture(watchClass, BEZEL_THEMES[bezelTheme], warm),
  );
}

function drawBezelTexture(
  watchClass: WatchClassId,
  [inner, outer]: readonly [string, string],
  warm: boolean,
): THREE.CanvasTexture {
  const detail = textureDetail();
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size * detail;
  canvas.height = size * detail;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(detail, detail);
  const cx = size / 2;
  const cy = size / 2;

  const g = ctx.createRadialGradient(cx, cy, size * 0.34, cx, cy, size * 0.5);
  g.addColorStop(0, inner);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  ctx.save();
  ctx.translate(cx, cy);
  const rMid = size * 0.436;

  if (watchClass === 'diver') {
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
      if (i === 0) continue;
      if (i % 10 === 0) {
        ctx.save();
        ctx.rotate(a + Math.PI / 2);
        ctx.fillStyle = '#F2F0EB';
        ctx.font = '700 36px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(i), 0, -rMid);
        ctx.restore();
      } else if (i % 5 === 0 || i <= 15) {
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * (rMid - 15), Math.sin(a) * (rMid - 15));
        ctx.lineTo(Math.cos(a) * (rMid + 15), Math.sin(a) * (rMid + 15));
        ctx.strokeStyle = i <= 15 ? '#D4AF6A' : '#F2F0EB';
        ctx.lineWidth = i % 5 === 0 ? 5.2 : 2.5;
        ctx.stroke();
      }
    }
  } else {
    const ink = warm ? '#e9cfa6' : '#e6e9ee';
    ctx.fillStyle = ink;
    ctx.strokeStyle = ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // A tachymeter reads 3600 / elapsed seconds, so 60 sits at 12 and 120 at 6
    const angleOf = (speed: number) => (3600 / speed / 60) * Math.PI * 2;
    const drawUpright = (text: string, a: number) => {
      ctx.save();
      ctx.rotate(a);
      ctx.translate(0, -rMid);
      if (Math.cos(a) < -0.1) ctx.rotate(Math.PI);
      ctx.fillText(text, 0, 0);
      ctx.restore();
    };
    ctx.font = '600 25px "Plus Jakarta Sans", sans-serif';
    for (const v of [
      60, 65, 70, 75, 80, 90, 100, 110, 120, 140, 160, 180, 200, 240, 300, 400,
    ]) {
      drawUpright(String(v), angleOf(v));
      ctx.save();
      ctx.rotate(angleOf(v));
      ctx.beginPath();
      ctx.arc(0, -rMid + 23, 2.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.font = '600 17px "Plus Jakarta Sans", sans-serif';
    [...'TACHYMETRE'].forEach((ch, i) =>
      drawUpright(ch, ((9.5 + i * 3.3) * Math.PI) / 180),
    );
  }

  ctx.restore();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.flipY = false;
  return texture;
}

interface DamageMaps {
  crack: THREE.Texture;
  hair: THREE.Texture;
  metal: THREE.Texture;
}

let damageMapsCache: Promise<DamageMaps> | null = null;

async function loadDataTexture(name: string): Promise<THREE.Texture> {
  const res = await fetch(`${import.meta.env.BASE_URL}textures/${name}.webp`);
  if (!res.ok) throw new Error(`Texture ${name} failed: ${res.status}`);
  // Decoded off the main thread, bytes untouched: these are data, not colours
  const bitmap = await createImageBitmap(await res.blob(), {
    imageOrientation: 'flipY',
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  });
  const tex = new THREE.Texture(bitmap);
  tex.flipY = false;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function loadDamageMaps(): Promise<DamageMaps> {
  damageMapsCache ??= Promise.all([
    loadDataTexture('crystal-crack'),
    loadDataTexture('crystal-hair'),
    loadDataTexture('metal-wear'),
  ])
    .then(([crack, hair, metal]) => {
      metal.wrapS = metal.wrapT = THREE.RepeatWrapping;
      return { crack, hair, metal };
    })
    .catch((err) => {
      damageMapsCache = null;
      throw err;
    });
  return damageMapsCache;
}

/** Lets the browser paint between heavy steps, so loading never freezes the page. */
function yieldToBrowser(): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => resolve();
    if (document.hidden) channel.port2.postMessage(0);
    else requestAnimationFrame(() => channel.port2.postMessage(0));
  });
}

function tagZone(obj: THREE.Object3D, zoneId: ZoneId): void {
  obj.userData.zoneId = zoneId;
  obj.traverse((child) => {
    child.userData.zoneId = zoneId;
  });
}

/**
 * Preloads the default Chronograph GLB in the background so initial mount resolves immediately.
 */
export function preloadWatchGlb(watchClass: WatchClassId = 'chronograph'): void {
  void loadRawWatchGlb(watchClass).catch(() => {});
}

export async function loadWatchRig(
  watchClass: WatchClassId,
  editionId: WatchEditionId | undefined,
  renderer: THREE.WebGLRenderer,
): Promise<WatchRig> {
  const edition = getEditionById(editionId, watchClass);
  await document.fonts?.ready;
  const [rawScene, damage] = await Promise.all([
    loadRawWatchGlb(edition.watchClass),
    loadDamageMaps(),
  ]);

  const strapTexture = edition.strapHex ? 'leatherPlain' : 'leather';

  // Draw and upload textures one per frame instead of all at once
  const prepare = [
    () => damage.crack,
    () => damage.hair,
    () => damage.metal,
    () => getSharedTexture('brushed'),
    () => getSharedTexture('geneva'),
    () => getSharedTexture('perlage'),
    ...(edition.watchClass === 'dress'
      ? [() => getSharedTexture(strapTexture)]
      : []),
    () => getDialTexture(edition),
    () => getBezelTexture(edition),
  ];
  for (const make of prepare) {
    const tex = make();
    if (!tex || uploaded.get(renderer)?.has(tex)) continue;
    renderer.initTexture(tex);
    let seen = uploaded.get(renderer);
    if (!seen) uploaded.set(renderer, (seen = new WeakSet()));
    seen.add(tex);
    await yieldToBrowser();
  }

  const root = rawScene.clone(true);

  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };


  const uniforms = createWatchUniforms();
  uniforms.uMetalWear.value = damage.metal;
  uniforms.uCrack.value = damage.crack;
  uniforms.uHair.value = damage.hair;

  const dial = DIAL_THEMES[edition.dialTheme];
  const isLightDial = dial.light ?? false;
  const isChrono = edition.watchClass === 'chronograph';
  const metal = CASE_METALS[edition.caseMetal];

  const physical = (params: THREE.MeshPhysicalMaterialParameters) =>
    new THREE.MeshPhysicalMaterial(params);

  const makeBaseMaterial = (zoneId: ZoneId, matName: string): THREE.Material => {
    switch (matName) {
      case 'mat_steel_brushed':
        if (zoneId === 'dial') {
          // Rehaut: the sloped ring under the crystal
          return finishMaterial(
            physical({
              color: isLightDial ? '#b5ab9a' : '#4a505b',
              metalness: 0.75,
              roughness: 0.42,
            }),
            uniforms,
            'plain',
            { underCrystal: true },
          );
        }
        return finishMaterial(
          physical({
            color: metal.brushed,
            metalness: 1,
            roughness: 0.42,
            map: getSharedTexture('brushed'),
            roughnessMap: getSharedTexture('brushed'),
            anisotropy: 0.62,
          }),
          uniforms,
          'grain',
          { wear: 0.8 },
        );
      case 'mat_steel_radial':
        return finishMaterial(
          physical({
            color: metal.brushed,
            metalness: 1,
            roughness: 0.3,
            anisotropy: 0.7,
          }),
          uniforms,
          'circular',
        );
      case 'mat_brass': {
        // Trim on the dial follows the case metal; inside the movement it is gilt brass
        const trim = zoneId === 'dial' || zoneId === 'bezel';
        return finishMaterial(
          physical({
            color:
              zoneId === 'dial'
                ? (dial.hands ?? metal.trim)
                : trim
                  ? metal.trim
                  : '#e4c282',
            metalness: 1,
            roughness: trim ? 0.14 : 0.2,
          }),
          uniforms,
          'plain',
        );
      }
      case 'mat_dial':
        return finishMaterial(
          physical({
            map: getDialTexture(edition),
            metalness: isLightDial ? 0.25 : 0.55,
            roughness: 0.4,
            anisotropy: 0.72,
            envMapIntensity: 0.9,
          }),
          uniforms,
          isChrono ? 'sunray_subdials' : 'sunray',
          { underCrystal: true },
        );
      case 'mat_bezel_insert':
        return finishMaterial(
          physical({
            map: getBezelTexture(edition) ?? undefined,
            metalness: 0,
            roughness: 0.12,
            ior: 1.9,
          }),
          uniforms,
          'plain',
          { wear: 0.35 },
        );
      case 'mat_sapphire':
        return createSapphireMaterial(uniforms);
      case 'mat_ruby':
        return finishMaterial(
          physical({
            color: '#a50f30',
            emissive: '#3a0412',
            emissiveIntensity: 0.4,
            metalness: 0,
            roughness: 0.08,
            ior: 1.77,
          }),
          uniforms,
          'plain',
        );
      case 'mat_cock':
        return finishMaterial(
          physical({
            color: '#ccd2da',
            metalness: 1,
            roughness: 0.3,
            anisotropy: 0.5,
          }),
          uniforms,
          'grain',
        );
      case 'mat_blued_steel':
        return finishMaterial(
          physical({ color: '#182f5e', metalness: 1, roughness: 0.2 }),
          uniforms,
          'plain',
        );
      case 'mat_lume':
        return finishMaterial(
          physical({
            color: '#e9efe0',
            emissive: '#7fcfae',
            emissiveIntensity: 0.05,
            roughness: 0.6,
            metalness: 0,
          }),
          uniforms,
          'plain',
        );
      case 'mat_geneva':
        return finishMaterial(
          physical({
            map: getSharedTexture('geneva'),
            color: '#a4a8ae',
            metalness: 1,
            roughness: 0.3,
          }),
          uniforms,
          'plain',
        );
      case 'mat_perlage':
        return finishMaterial(
          physical({
            map: getSharedTexture('perlage'),
            color: '#8d9299',
            metalness: 1,
            roughness: 0.34,
          }),
          uniforms,
          'plain',
        );
      case 'mat_leather':
        return finishMaterial(
          physical({
            map: getSharedTexture(strapTexture),
            color: edition.strapHex ?? edition.leatherHex ?? '#4a3225',
            roughness: 0.7,
            metalness: 0,
          }),
          uniforms,
          'plain',
        );
      case 'mat_stitch':
        return finishMaterial(
          physical({ color: '#cdbb98', roughness: 0.85, metalness: 0 }),
          uniforms,
          'plain',
        );
      case 'mat_dark_metal':
        return finishMaterial(
          physical({ color: '#23272e', metalness: 1, roughness: 0.45 }),
          uniforms,
          'plain',
        );
      default:
        return finishMaterial(
          physical({
            color:
              zoneId === 'dial' ? (dial.hands ?? metal.mirror) : metal.mirror,
            metalness: 1,
            roughness: 0.09,
          }),
          uniforms,
          'plain',
          // Polished hands and markers sit safely under the crystal
          { wear: zoneId === 'case_bracelet' || zoneId === 'bezel' ? 0.8 : 0 },
        );
    }
  };

  const zoneMaterialMap = new Map<string, THREE.Material>();
  const zoneMaterials: Record<ZoneId, THREE.MeshStandardMaterial[]> = {
    crystal: [],
    bezel: [],
    dial: [],
    movement: [],
    case_bracelet: [],
  };
  let sapphireMat: THREE.Material | null = null;

  const getZoneMaterial = (zoneId: ZoneId, matName: string): THREE.Material => {
    if (matName === 'mat_sapphire') {
      if (!sapphireMat) {
        sapphireMat = track(makeBaseMaterial(zoneId, 'mat_sapphire'));
        if (sapphireMat instanceof THREE.MeshStandardMaterial) {
          zoneMaterials[zoneId].push(sapphireMat);
        }
      }
      return sapphireMat;
    }
    const key = `${zoneId}::${matName}`;
    const existing = zoneMaterialMap.get(key);
    if (existing) return existing;
    const created = track(makeBaseMaterial(zoneId, matName));
    zoneMaterialMap.set(key, created);
    if (created instanceof THREE.MeshStandardMaterial) {
      zoneMaterials[zoneId].push(created);
    }
    return created;
  };

  const layers = {} as Record<ZoneId, THREE.Object3D>;
  for (const zoneId of ZONE_IDS) {
    const found = root.getObjectByName(`zone_${zoneId}`);
    if (found) {
      layers[zoneId] = found;
      tagZone(found, zoneId);
      found.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          const rawMat = Array.isArray(obj.material)
            ? obj.material[0]
            : obj.material;
          const nameFromMesh = obj.name.includes('__')
            ? obj.name.split('__')[1]
            : '';
          const matName =
            rawMat?.name || nameFromMesh || 'mat_steel_mirror';
          obj.material = getZoneMaterial(zoneId, matName);
          if (matName === 'mat_sapphire') {
            obj.renderOrder = 10;
            obj.onBeforeRender = (r) => captureSceneBehind(r, uniforms);
            const s = obj.scale.x;
            uniforms.uDequant.value.set(
              obj.position.x,
              obj.position.y,
              obj.position.z,
              s,
            );
            obj.geometry.computeBoundingBox();
            const box = obj.geometry.boundingBox;
            if (box) uniforms.uCrystalR.value = ((box.max.x - box.min.x) * s) / 2;
          }
          // Only small parts above the dial cast: a cheap shadow pass
          if (zoneId === 'dial') {
            obj.receiveShadow = true;
            obj.castShadow = matName !== 'mat_dial';
          }
          if (zoneId === 'bezel' && matName === 'mat_steel_mirror') {
            obj.castShadow = true;
          }
        }
      });
    } else {
      const fallback = new THREE.Group();
      root.add(fallback);
      layers[zoneId] = fallback;
    }
  }

  const findAnim = (name: string): THREE.Object3D => {
    return root.getObjectByName(name) ?? new THREE.Object3D();
  };

  return {
    root,
    layers,
    zoneMaterials,
    animated: {
      balanceWheel: findAnim('anim_balance_wheel'),
      escapeWheel: findAnim('anim_escape_wheel'),
      centerGear: findAnim('anim_center_gear'),
      hourHand: findAnim('anim_hour_hand'),
      minuteHand: findAnim('anim_minute_hand'),
      secondsHand: findAnim('anim_seconds_hand'),
    },
    assembledZ: { ...ASSEMBLED_Z },
    explodedZ: { ...EXPLODED_Z },
    setWear: (wear: number) => {
      uniforms.uWear.value = Math.max(0, Math.min(1, wear));
    },
    setPolishWave: (waveX: number, glow: number) => {
      uniforms.uWaveX.value = waveX;
      uniforms.uGlow.value = Math.max(0, Math.min(1, glow));
    },
    dispose: () => {
      // Only dispose per-rig cloned materials (shared textures & envMap stay cached!)
      disposables.forEach((d) => d.dispose());
    },
  };
}
