import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { WatchClassId, ZoneId } from '../../domain/types.ts';
import {
  getEditionById,
  type WatchEditionId,
  type WatchEditionSpec,
} from './watchEditions.ts';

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

interface SharedTextures {
  brushed: THREE.CanvasTexture;
  radial: THREE.CanvasTexture;
  geneva: THREE.CanvasTexture;
  perlage: THREE.CanvasTexture;
  leather: THREE.CanvasTexture;
  scratch: THREE.CanvasTexture;
}

let sharedTexturesCache: SharedTextures | null = null;
const dialTextureCache = new Map<WatchEditionId, THREE.CanvasTexture>();
const bezelTextureCache = new Map<WatchEditionId, THREE.CanvasTexture | null>();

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

function createSoftboxGradientTexture(
  peakRgb: [number, number, number],
): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const cx = size / 2;
  const g = ctx.createRadialGradient(cx, cx, size * 0.06, cx, cx, size * 0.5);
  const [r, gr, b] = peakRgb;
  g.addColorStop(0, `rgba(${r}, ${gr}, ${b}, 1)`);
  g.addColorStop(0.55, `rgba(${r}, ${gr}, ${b}, 0.72)`);
  g.addColorStop(0.85, `rgba(${r}, ${gr}, ${b}, 0.22)`);
  g.addColorStop(1, `rgba(${r}, ${gr}, ${b}, 0)`);
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Balanced Swiss horology macro-photography studio environment.
 * Uses feathered softbox diffusers + deep obsidian negative-fill flags so 904L steel
 * shows liquid-metal contrast and crisp bevel highlights with ZERO blown-out white clipping.
 */
export function createLuxuryStudioEnvironment(
  renderer: THREE.WebGLRenderer,
): THREE.Texture {
  const existing = envCache.get(renderer);
  if (existing) return existing;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#030406');

  const tempTextures: THREE.Texture[] = [];

  const addSoftbox = (
    w: number,
    h: number,
    pos: [number, number, number],
    rgb: [number, number, number],
    intensity: number,
  ) => {
    const tex = createSoftboxGradientTexture(rgb);
    tempTextures.push(tex);
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({
        map: tex,
        color: new THREE.Color(intensity, intensity, intensity),
        transparent: true,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.lookAt(0, 0, 0);
    envScene.add(mesh);
  };

  // Overhead primary horological diffuser strip (controlled peak — zero clipping)
  addSoftbox(19, 4.6, [0.4, 7.8, 4.8], [255, 248, 238], 1.55);
  // Upper-left cool silver key strip to define chamfered monobloc lugs & rehaut
  addSoftbox(13, 4.8, [-6.4, 5.0, 5.4], [220, 234, 255], 1.25);
  // Right warm brass/tungsten accent strip
  addSoftbox(4.8, 15, [8.2, 1.0, 4.0], [255, 214, 152], 1.35);
  // Left crisp rim strip
  addSoftbox(4.2, 15, [-8.4, 1.6, 3.2], [198, 220, 252], 1.05);
  // Subtle lower warm bench bounce for curved bracelet links & lug undersides
  addSoftbox(15, 4.4, [0, -7.2, 4.2], [228, 206, 176], 0.72);
  // Rear separation hairlight
  addSoftbox(15, 3.2, [0, 5.4, -7.6], [220, 228, 248], 1.15);

  const rt = pmrem.fromScene(envScene, 0.032);
  pmrem.dispose();

  envScene.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      if (Array.isArray(obj.material)) {
        obj.material.forEach((m) => m.dispose());
      } else {
        obj.material.dispose();
      }
    }
  });
  tempTextures.forEach((t) => t.dispose());

  envCache.set(renderer, rt.texture);
  return rt.texture;
}

/**
 * Shared calibrated 3-point watchmaker bench lighting rig.
 * Paired with createLuxuryStudioEnvironment so highlights stay rich and metallic, never washed out.
 */
export function setupWatchStudioLights(scene: THREE.Scene): void {
  const keyLight = new THREE.DirectionalLight('#fff5e4', 1.35);
  keyLight.position.set(3.4, 4.8, 5.4);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight('#90bdf5', 0.78);
  rimLight.position.set(-4.8, 2.5, -2.4);
  scene.add(rimLight);

  const brassBounce = new THREE.PointLight('#d4af6a', 0.95, 14);
  brassBounce.position.set(2.6, -2.6, 3.5);
  scene.add(brassBounce);

  scene.add(new THREE.AmbientLight('#8e95a0', 0.18));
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

function createRadialSteelTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;

  ctx.fillStyle = '#cdd3dd';
  ctx.fillRect(0, 0, size, size);

  for (let r = 6; r < size * 0.72; r += 1.3) {
    const wave = Math.sin(r * 1.6) * 0.5 + Math.cos(r * 4.1) * 0.5;
    const v = Math.max(148, Math.min(242, Math.round(198 + wave * 34)));
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctx.lineWidth = 1.05;
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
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

function createLeatherTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#36241b';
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
      g.addColorStop(0, '#4a3226');
      g.addColorStop(0.75, '#2e1e16');
      g.addColorStop(1, '#170f0b');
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

/**
 * Physical Anisotropic Scratch & Fracture Map (inspired by halden-detailing's LampRenderer):
 * - R, G : 2D tangent orientation (0.5 + 0.5*cos(2a), 0.5 + 0.5*sin(2a)) so scratches
 *          flare up ONLY when perpendicular to the specular half-vector as the user rotates!
 * - B    : Fine hairline wrist-wear scratches & desk-diving scuffs
 * - A    : Deep sapphire impact fracture & edge chip near 8 o'clock
 */
function createAnisotropicScratchTexture(): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Neutral RG (0.5, 0.5), zero depth (B=0, A=0) — NOTE: canvas premultiplies alpha if A=0!
  // So we draw RGB onto an opaque canvas first, then populate B & encode fracture into a second buffer,
  // writing exact non-premultiplied RGBA bytes via ImageData!
  const dirCanvas = document.createElement('canvas');
  dirCanvas.width = size;
  dirCanvas.height = size;
  const dCtx = dirCanvas.getContext('2d')!;
  dCtx.fillStyle = 'rgb(128, 128, 0)';
  dCtx.fillRect(0, 0, size, size);
  dCtx.lineCap = 'round';

  // 1. Chaotic wrist-wear hairline scratches (180 fine curved strokes with encoded tangent angle)
  for (let i = 0; i < 180; i++) {
    const seed = i * 97.31 + 13.7;
    const cx = (0.16 + ((Math.sin(seed) * 0.5 + 0.5) * 0.68)) * size;
    const cy = (0.16 + ((Math.cos(seed * 1.37) * 0.5 + 0.5) * 0.68)) * size;
    const ang = (seed * 1.13) % Math.PI;
    const len = (0.045 + ((i * 31) % 100) / 480) * size;
    const dx = Math.cos(ang) * len * 0.5;
    const dy = Math.sin(ang) * len * 0.5;

    const r = Math.round((0.5 + 0.5 * Math.cos(2 * ang)) * 255);
    const g = Math.round((0.5 + 0.5 * Math.sin(2 * ang)) * 255);
    const depth = Math.round((0.36 + (i % 5) * 0.13) * 255);

    dCtx.beginPath();
    dCtx.moveTo(cx - dx, cy - dy);
    dCtx.quadraticCurveTo(
      cx + Math.sin(seed * 2.1) * 10,
      cy + Math.cos(seed * 2.1) * 10,
      cx + dx,
      cy + dy,
    );
    dCtx.strokeStyle = `rgb(${r}, ${g}, ${depth})`;
    dCtx.lineWidth = 0.7 + (i % 3) * 0.35;
    dCtx.stroke();
  }

  // 2. Prominent diagonal crystal/bezel drag scuffs
  const scuffs: Array<[number, number, number, number, number]> = [
    [220, 290, 610, 435, 1.55],
    [330, 640, 725, 515, 1.35],
    [410, 210, 690, 345, 1.25],
    [265, 480, 520, 720, 1.4],
    [195, 540, 450, 410, 1.2],
  ];
  for (const [x1, y1, x2, y2, w] of scuffs) {
    const ang = Math.atan2(y2 - y1, x2 - x1);
    const r = Math.round((0.5 + 0.5 * Math.cos(2 * ang)) * 255);
    const g = Math.round((0.5 + 0.5 * Math.sin(2 * ang)) * 255);
    dCtx.beginPath();
    dCtx.moveTo(x1, y1);
    dCtx.lineTo(x2, y2);
    dCtx.strokeStyle = `rgb(${r}, ${g}, 235)`;
    dCtx.lineWidth = w;
    dCtx.stroke();
  }

  // 3. Separate fracture buffer for deep sapphire edge impact & branching crack near 8 o'clock
  const crackCanvas = document.createElement('canvas');
  crackCanvas.width = size;
  crackCanvas.height = size;
  const cCtx = crackCanvas.getContext('2d')!;
  cCtx.fillStyle = '#000000';
  cCtx.fillRect(0, 0, size, size);
  cCtx.lineCap = 'round';
  cCtx.lineJoin = 'round';

  const ix = size * 0.24;
  const iy = size * 0.66;
  const branches: Array<Array<[number, number]>> = [
    [[0, 0], [0.09, -0.07], [0.19, -0.11], [0.28, -0.13]],
    [[0, 0], [0.07, 0.05], [0.16, 0.08], [0.23, 0.13]],
    [[0, 0], [-0.04, -0.09], [-0.06, -0.19]],
    [[0.09, -0.07], [0.15, -0.16], [0.21, -0.22]],
    [[0.07, 0.05], [0.12, -0.01], [0.20, -0.02]],
  ];
  for (const pts of branches) {
    cCtx.beginPath();
    cCtx.moveTo(ix + pts[0][0] * size, iy + pts[0][1] * size);
    for (let k = 1; k < pts.length; k++) {
      cCtx.lineTo(ix + pts[k][0] * size, iy + pts[k][1] * size);
    }
    cCtx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    cCtx.lineWidth = 1.45;
    cCtx.stroke();
  }
  const chip = cCtx.createRadialGradient(ix, iy, 1, ix, iy, 18);
  chip.addColorStop(0, 'rgba(255, 255, 255, 1)');
  chip.addColorStop(0.4, 'rgba(255, 255, 255, 0.55)');
  chip.addColorStop(1, 'rgba(255, 255, 255, 0)');
  cCtx.fillStyle = chip;
  cCtx.beginPath();
  cCtx.arc(ix, iy, 18, 0, Math.PI * 2);
  cCtx.fill();

  const dirData = dCtx.getImageData(0, 0, size, size);
  const crackData = cCtx.getImageData(0, 0, size, size);
  const out = ctx.createImageData(size, size);
  const dSrc = dirData.data;
  const cSrc = crackData.data;
  const dst = out.data;

  for (let p = 0; p < dst.length; p += 4) {
    dst[p] = dSrc[p];         // R: cos(2*angle)
    dst[p + 1] = dSrc[p + 1]; // G: sin(2*angle)
    dst[p + 2] = dSrc[p + 2]; // B: fine scratch depth
    dst[p + 3] = cSrc[p];     // A: deep fracture mask
  }
  ctx.putImageData(out, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 8;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.flipY = true;
  tex.premultiplyAlpha = false;
  return tex;
}

function getSharedTextures(): SharedTextures {
  if (!sharedTexturesCache) {
    sharedTexturesCache = {
      brushed: createBrushedSteelTexture(),
      radial: createRadialSteelTexture(),
      geneva: createGenevaStripesTexture(),
      perlage: createPerlageTexture(),
      leather: createLeatherTexture(),
      scratch: createAnisotropicScratchTexture(),
    };
  }
  return sharedTexturesCache;
}

function getDialTexture(edition: WatchEditionSpec): THREE.CanvasTexture {
  const cached = dialTextureCache.get(edition.id);
  if (cached) return cached;

  const { watchClass, dialTheme } = edition;
  const isLightDial = dialTheme === 'panda' || dialTheme === 'champagne';
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;

  const grad = ctx.createRadialGradient(cx, cy - 110, 24, cx, cy, size * 0.54);
  if (dialTheme === 'panda') {
    grad.addColorStop(0, '#f4f0e8');
    grad.addColorStop(0.58, '#e3ddd2');
    grad.addColorStop(1, '#c5beb0');
  } else if (dialTheme === 'champagne') {
    grad.addColorStop(0, '#f3ebd8');
    grad.addColorStop(0.55, '#dfd2b5');
    grad.addColorStop(1, '#b9a682');
  } else if (dialTheme === 'emerald') {
    grad.addColorStop(0, '#125a43');
    grad.addColorStop(0.55, '#093426');
    grad.addColorStop(1, '#041912');
  } else if (dialTheme === 'abyss_blue') {
    grad.addColorStop(0, '#16355c');
    grad.addColorStop(0.55, '#0b1c33');
    grad.addColorStop(1, '#050c17');
  } else if (dialTheme === 'obsidian') {
    grad.addColorStop(0, '#272d3a');
    grad.addColorStop(0.52, '#13161f');
    grad.addColorStop(1, '#07090d');
  } else {
    grad.addColorStop(0, '#242934');
    grad.addColorStop(0.56, '#11141b');
    grad.addColorStop(1, '#06080b');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Fine metallic sunburst rays
  ctx.save();
  ctx.translate(cx, cy);
  for (let i = 0; i < 360; i++) {
    ctx.rotate((Math.PI * 2) / 360);
    ctx.fillStyle =
      i % 2 === 0
        ? isLightDial
          ? 'rgba(255,255,255,0.14)'
          : 'rgba(255,255,255,0.028)'
        : 'rgba(0,0,0,0.032)';
    ctx.fillRect(0, -0.75, size * 0.49, 1.5);
  }
  ctx.restore();

  // Engine-turned concentric medallion ring
  ctx.save();
  ctx.translate(cx, cy);
  for (let r = 24; r <= 325; r += 5) {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.strokeStyle =
      Math.round(r) % 2 === 0
        ? isLightDial
          ? 'rgba(255,255,255,0.14)'
          : 'rgba(255,255,255,0.026)'
        : 'rgba(0,0,0,0.04)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }
  ctx.restore();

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
  ctx.font = '500 13px "JetBrains Mono", monospace';
  ctx.fillText(
    watchClass === 'dress'
      ? 'GENÈVE · AUTOMATIC'
      : watchClass === 'diver'
        ? '300M · SUPERLATIVE CHRONOMETER'
        : 'CALIBRE 321 · CHRONOGRAPH',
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
      ctx.fillStyle = dialTheme === 'panda' ? '#111318' : '#07090d';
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
      ctx.font = '600 17px "JetBrains Mono", monospace';
      ctx.fillText(sub.label, sub.x, sub.y - 44);
    }
  }

  if (watchClass === 'diver') {
    ctx.fillStyle = '#07090d';
    ctx.fillRect(cx + 196, cy - 30, 74, 60);
    ctx.fillStyle = '#F2F0EB';
    ctx.font = '600 33px "JetBrains Mono", monospace';
    ctx.fillText('26', cx + 233, cy + 11);
  }

  if (watchClass !== 'chronograph') {
    ctx.fillStyle = isLightDial ? '#5a5347' : '#8E95A0';
    ctx.font = '500 12px "JetBrains Mono", monospace';
    ctx.fillText('SWISS DEMO CALIBRE', cx, cy + 392);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.flipY = false;
  dialTextureCache.set(edition.id, texture);
  return texture;
}

function getBezelTexture(edition: WatchEditionSpec): THREE.CanvasTexture | null {
  if (edition.bezelTheme === 'none') return null;
  if (bezelTextureCache.has(edition.id)) {
    return bezelTextureCache.get(edition.id) ?? null;
  }

  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;

  const g = ctx.createRadialGradient(cx, cy, size * 0.34, cx, cy, size * 0.5);
  if (edition.bezelTheme === 'emerald') {
    g.addColorStop(0, '#072a1e');
    g.addColorStop(1, '#104936');
  } else if (edition.bezelTheme === 'navy') {
    g.addColorStop(0, '#08172b');
    g.addColorStop(1, '#132e4f');
  } else if (edition.bezelTheme === 'brown_gold') {
    g.addColorStop(0, '#1e140e');
    g.addColorStop(1, '#362318');
  } else {
    g.addColorStop(0, '#080b10');
    g.addColorStop(1, '#141923');
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  ctx.save();
  ctx.translate(cx, cy);
  const rMid = size * 0.436;

  if (edition.watchClass === 'diver') {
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
    const marks = [
      { deg: 0, text: '500' },
      { deg: 26, text: '400' },
      { deg: 52, text: '350' },
      { deg: 82, text: '300' },
      { deg: 128, text: '240' },
      { deg: 180, text: '180' },
      { deg: 225, text: '140' },
      { deg: 270, text: '110' },
      { deg: 315, text: '85' },
    ];
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (rMid - 16), Math.sin(a) * (rMid - 16));
      ctx.lineTo(Math.cos(a) * (rMid - 3), Math.sin(a) * (rMid - 3));
      ctx.strokeStyle = 'rgba(212,175,106,0.82)';
      ctx.lineWidth = i % 5 === 0 ? 2.6 : 1.5;
      ctx.stroke();
    }
    for (const m of marks) {
      ctx.save();
      ctx.rotate((m.deg * Math.PI) / 180);
      ctx.fillStyle = '#F2F0EB';
      ctx.font = '600 24px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (m.deg > 95 && m.deg < 265) {
        ctx.translate(0, -rMid - 2);
        ctx.rotate(Math.PI);
        ctx.fillText(m.text, 0, 0);
      } else {
        ctx.fillText(m.text, 0, -rMid - 2);
      }
      ctx.restore();
    }
  }

  ctx.restore();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.flipY = false;
  bezelTextureCache.set(edition.id, texture);
  return texture;
}

interface WearShaderUniforms {
  uWear: { value: number };
  uWaveX: { value: number };
  uGlow: { value: number };
  uScratchMap: { value: THREE.Texture };
}

/**
 * Injects baked physical Ambient & Specular Occlusion (from TEXCOORD_1 / uv1.x)
 * plus realistic 3D case wear scuffs and the golden watchmaker polish wave!
 */
function enhanceHorologyMaterial<T extends THREE.MeshStandardMaterial>(
  mat: T,
  uniforms: WearShaderUniforms,
  enableSurfaceWear: boolean,
  cacheKey: string,
): T {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWear = uniforms.uWear;
    shader.uniforms.uWaveX = uniforms.uWaveX;
    shader.uniforms.uGlow = uniforms.uGlow;
    shader.uniforms.uScratchMap = uniforms.uScratchMap;

    shader.vertexShader =
      `attribute vec2 uv1;\nvarying float vBakedAo;\nvarying vec3 vLocalWatchPos;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vBakedAo = uv1.x > 0.001 ? uv1.x : 1.0;
        vLocalWatchPos = position;`,
      );

    shader.fragmentShader =
      `uniform float uWear;\nuniform float uWaveX;\nuniform float uGlow;\nuniform sampler2D uScratchMap;\nvarying float vBakedAo;\nvarying vec3 vLocalWatchPos;\n` +
      shader.fragmentShader
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
          float csWaveMask = smoothstep(uWaveX - 0.14, uWaveX + 0.14, vLocalWatchPos.x);
          float csLocalWear = uWear * csWaveMask;
          ${
            enableSurfaceWear
              ? `
          vec2 csCaseUv = vLocalWatchPos.xy * 0.34 + 0.5;
          vec4 csDmg = texture2D(uScratchMap, csCaseUv * 1.6);
          roughnessFactor = clamp(roughnessFactor + csLocalWear * (0.14 + csDmg.b * 0.24), 0.03, 0.92);
          `
              : ''
          }`,
        )
        .replace(
          '#include <aomap_fragment>',
          `#include <aomap_fragment>
          // Physical Ambient & Specular Occlusion baked in OpenCASCADE Python pipeline
          reflectedLight.indirectDiffuse *= vBakedAo;
          reflectedLight.indirectSpecular *= smoothstep(0.05, 0.94, vBakedAo);`,
        )
        .replace(
          '#include <dithering_fragment>',
          `
          ${
            enableSurfaceWear
              ? `
          if (csLocalWear > 0.005) {
            vec2 csUv2 = vLocalWatchPos.xy * 0.54 + 0.5;
            vec4 csSc = texture2D(uScratchMap, csUv2);
            vec2 csDir = csSc.rg * 2.0 - 1.0;
            float csAng = 0.5 * atan(csDir.y, csDir.x);
            vec2 csT = vec2(cos(csAng), sin(csAng));
            vec3 csV = normalize(vViewPosition);
            vec3 csL = normalize(vec3(0.48, 0.65, 0.60));
            vec3 csH = normalize(csL + csV);
            float csAniso = pow(max(0.0, 1.0 - abs(dot(csT, normalize(csH.xy + vec2(1e-4))))), 12.0);
            gl_FragColor.rgb += vec3(0.86, 0.88, 0.92) * csSc.b * csLocalWear * (0.10 + 0.38 * csAniso);
          }
          `
              : ''
          }
          if (uGlow > 0.005) {
            float csBand = exp(-pow((vLocalWatchPos.x - uWaveX) / 0.11, 2.0));
            gl_FragColor.rgb += vec3(0.92, 0.76, 0.44) * csBand * uGlow * 0.52;
          }
          #include <dithering_fragment>`,
        );
  };
  mat.customProgramCacheKey = () => cacheKey;
  return mat;
}

/**
 * Physical Anisotropic GLSL Sapphire Crystal Shader:
 * - Scratches flare with directional micro-specular glints perpendicular to the half-angle vector
 *   as the user drags/rotates the watch (just like real scratched sapphire under a bench lamp).
 * - Deep 8-o'clock edge impact fracture refracts light with a crisp facet rim & haze.
 * - Sweeps cleanly into crystal-clear Swiss blue-violet AR sapphire on Perform Overhaul.
 */
function createSapphireMaterial(
  uniforms: WearShaderUniforms,
): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({
    color: '#dcecff',
    metalness: 0.0,
    roughness: 0.03,
    transparent: true,
    opacity: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    reflectivity: 0.96,
    envMapIntensity: 1.45,
    side: THREE.FrontSide,
    depthWrite: false,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWear = uniforms.uWear;
    shader.uniforms.uWaveX = uniforms.uWaveX;
    shader.uniforms.uGlow = uniforms.uGlow;
    shader.uniforms.uScratchMap = uniforms.uScratchMap;

    shader.vertexShader =
      `varying vec2 vCrystalUv;\nvarying vec3 vLocalCrystalPos;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vCrystalUv = uv;
        vLocalCrystalPos = position;`,
      );

    shader.fragmentShader =
      `uniform float uWear;\nuniform float uWaveX;\nuniform float uGlow;\nuniform sampler2D uScratchMap;\nvarying vec2 vCrystalUv;\nvarying vec3 vLocalCrystalPos;\n` +
      shader.fragmentShader.replace(
        '#include <dithering_fragment>',
        `
        vec3 csN = normalize(normal);
        vec3 csV = normalize(vViewPosition);
        float ndv = clamp(abs(dot(csN, csV)), 0.0, 1.0);
        float arRim = pow(1.0 - ndv, 3.6);

        float waveMask = smoothstep(uWaveX - 0.13, uWaveX + 0.13, vLocalCrystalPos.x);
        float localWear = uWear * waveMask;

        // Clean Swiss blue-violet AR gleam (stronger once restored)
        vec3 arTint = vec3(0.28, 0.54, 0.98) * arRim * mix(0.46, 0.22, localWear);

        // Anisotropic micro-scratches + deep fracture from RGBA damage map
        vec4 dmg = texture2D(uScratchMap, vCrystalUv);
        vec2 dir2 = dmg.rg * 2.0 - 1.0;
        float ang = 0.5 * atan(dir2.y, dir2.x);
        vec2 T = vec2(cos(ang), sin(ang));

        // Dual bench lights so rotating the watch in any direction catches realistic scratch glints
        vec3 L1 = normalize(vec3(0.52, 0.66, 0.55));
        vec3 L2 = normalize(vec3(-0.58, 0.32, 0.74));
        vec2 H1 = normalize((L1 + csV).xy + vec2(1e-4));
        vec2 H2 = normalize((L2 + csV).xy + vec2(1e-4));
        float glint1 = pow(max(0.0, 1.0 - abs(dot(T, H1))), 14.0);
        float glint2 = pow(max(0.0, 1.0 - abs(dot(T, H2))), 10.0) * 0.65;
        float anisoGlint = 0.22 + 1.45 * (glint1 + glint2);

        float fineScratch = dmg.b * localWear;
        float deepFracture = dmg.a * localWear;

        vec3 scratchLight = vec3(0.95, 0.96, 0.98) * (fineScratch * 0.52 * anisoGlint + deepFracture * (0.78 + 0.55 * (1.0 - ndv)));
        vec3 wearHaze = vec3(0.72, 0.70, 0.66) * localWear * (0.042 + 0.085 * arRim);

        float sweepGlow = 0.0;
        if (uGlow > 0.005) {
          sweepGlow = exp(-pow((vLocalCrystalPos.x - uWaveX) / 0.10, 2.0)) * uGlow;
        }

        gl_FragColor.rgb += arTint + wearHaze + scratchLight + vec3(0.96, 0.80, 0.46) * sweepGlow * 0.65;
        gl_FragColor.a = clamp(
          0.05 + arRim * 0.32 + localWear * 0.065 + fineScratch * (0.22 + 0.42 * anisoGlint) + deepFracture * 0.86 + sweepGlow * 0.35,
          0.0,
          0.95
        );
        #include <dithering_fragment>
        `,
      );
  };
  mat.customProgramCacheKey = () => 'calibre-sapphire-aniso-v6';
  return mat;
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
  editionId?: WatchEditionId,
): Promise<WatchRig> {
  const edition = getEditionById(editionId, watchClass);
  const rawScene = await loadRawWatchGlb(edition.watchClass);
  const root = rawScene.clone(true);

  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const sharedTex = getSharedTextures();
  const dialTex = getDialTexture(edition);
  const bezelTex = getBezelTexture(edition);

  const wearUniforms: WearShaderUniforms = {
    uWear: { value: 0 },
    uWaveX: { value: -10.0 },
    uGlow: { value: 0 },
    uScratchMap: { value: sharedTex.scratch },
  };

  const mirrorColor =
    edition.caseMetal === 'rosegold'
      ? '#e8b093'
      : edition.caseMetal === 'yellowgold'
        ? '#e8cb82'
        : '#e2e8f2';
  const brushedColor =
    edition.caseMetal === 'rosegold'
      ? '#d89d7f'
      : edition.caseMetal === 'yellowgold'
        ? '#dcbe70'
        : '#cbd3df';

  const makeBaseMaterial = (matName: string): THREE.Material => {
    switch (matName) {
      case 'mat_steel_mirror':
        return enhanceHorologyMaterial(
          new THREE.MeshPhysicalMaterial({
            color: mirrorColor,
            metalness: 0.96,
            roughness: 0.08,
            clearcoat: 0.55,
            clearcoatRoughness: 0.05,
            envMapIntensity: 1.38,
          }),
          wearUniforms,
          true,
          'calibre-mat-mirror-v6',
        );
      case 'mat_steel_brushed':
        return enhanceHorologyMaterial(
          new THREE.MeshPhysicalMaterial({
            color: brushedColor,
            metalness: 0.93,
            roughness: 0.3,
            map: sharedTex.brushed,
            roughnessMap: sharedTex.brushed,
            bumpMap: sharedTex.brushed,
            bumpScale: 0.012,
            anisotropy: 0.84,
            anisotropyRotation: Math.PI / 2,
            clearcoat: 0.12,
            clearcoatRoughness: 0.2,
            envMapIntensity: 1.08,
          }),
          wearUniforms,
          true,
          'calibre-mat-brushed-v7',
        );
      case 'mat_steel_radial':
        return enhanceHorologyMaterial(
          new THREE.MeshPhysicalMaterial({
            color: brushedColor,
            metalness: 0.94,
            roughness: 0.22,
            map: sharedTex.radial,
            roughnessMap: sharedTex.radial,
            bumpMap: sharedTex.radial,
            bumpScale: 0.014,
            anisotropy: 0.78,
            envMapIntensity: 1.28,
          }),
          wearUniforms,
          false,
          'calibre-mat-radial-v6',
        );
      case 'mat_brass':
        return enhanceHorologyMaterial(
          new THREE.MeshPhysicalMaterial({
            color: '#e0bc72',
            metalness: 0.97,
            roughness: 0.13,
            anisotropy: 0.55,
            clearcoat: 0.4,
            clearcoatRoughness: 0.08,
            envMapIntensity: 1.65,
          }),
          wearUniforms,
          false,
          'calibre-mat-brass-v6',
        );
      case 'mat_dial':
        return enhanceHorologyMaterial(
          new THREE.MeshPhysicalMaterial({
            map: dialTex,
            metalness: 0.26,
            roughness: 0.34,
            clearcoat: 0.38,
            clearcoatRoughness: 0.16,
            envMapIntensity: 1.05,
          }),
          wearUniforms,
          false,
          'calibre-mat-dial-v6',
        );
      case 'mat_bezel_insert':
        return enhanceHorologyMaterial(
          new THREE.MeshPhysicalMaterial({
            map: bezelTex ?? undefined,
            color: bezelTex ? '#ffffff' : '#12151c',
            metalness: 0.16,
            roughness: 0.09,
            clearcoat: 1.0,
            clearcoatRoughness: 0.04,
            envMapIntensity: 1.55,
          }),
          wearUniforms,
          true,
          'calibre-mat-bezel-v6',
        );
      case 'mat_sapphire':
        return createSapphireMaterial(wearUniforms);
      case 'mat_ruby':
        return new THREE.MeshPhysicalMaterial({
          color: '#b81438',
          emissive: '#4d0618',
          emissiveIntensity: 0.48,
          metalness: 0.08,
          roughness: 0.05,
          clearcoat: 1.0,
          envMapIntensity: 1.75,
        });
      case 'mat_blued_steel':
        return new THREE.MeshPhysicalMaterial({
          color: '#1b54b8',
          metalness: 0.97,
          roughness: 0.11,
          iridescence: 0.38,
          clearcoat: 0.55,
          envMapIntensity: 1.75,
        });
      case 'mat_lume':
        return new THREE.MeshStandardMaterial({
          color: '#eef8ea',
          emissive: '#7be0b4',
          emissiveIntensity: 0.24,
          roughness: 0.3,
          metalness: 0.0,
        });
      case 'mat_geneva':
        return enhanceHorologyMaterial(
          new THREE.MeshPhysicalMaterial({
            map: sharedTex.geneva,
            bumpMap: sharedTex.geneva,
            bumpScale: 0.016,
            metalness: 0.94,
            roughness: 0.2,
            anisotropy: 0.75,
            envMapIntensity: 1.45,
          }),
          wearUniforms,
          false,
          'calibre-mat-geneva-v6',
        );
      case 'mat_perlage':
        return enhanceHorologyMaterial(
          new THREE.MeshPhysicalMaterial({
            map: sharedTex.perlage,
            bumpMap: sharedTex.perlage,
            bumpScale: 0.015,
            metalness: 0.92,
            roughness: 0.26,
            envMapIntensity: 1.35,
          }),
          wearUniforms,
          false,
          'calibre-mat-perlage-v6',
        );
      case 'mat_leather':
        return enhanceHorologyMaterial(
          new THREE.MeshPhysicalMaterial({
            map: sharedTex.leather,
            bumpMap: sharedTex.leather,
            bumpScale: 0.032,
            color: edition.leatherHex ?? '#4a3225',
            roughness: 0.74,
            metalness: 0.0,
            clearcoat: 0.08,
            clearcoatRoughness: 0.5,
            envMapIntensity: 0.52,
          }),
          wearUniforms,
          false,
          'calibre-mat-leather-v6',
        );
      case 'mat_stitch':
        return new THREE.MeshStandardMaterial({
          color: '#d8c7a6',
          roughness: 0.78,
          metalness: 0.0,
        });
      case 'mat_dark_metal':
        return new THREE.MeshStandardMaterial({
          color: '#181b22',
          metalness: 0.85,
          roughness: 0.42,
          envMapIntensity: 0.85,
        });
      default:
        return enhanceHorologyMaterial(
          new THREE.MeshPhysicalMaterial({
            color: mirrorColor,
            metalness: 0.96,
            roughness: 0.09,
            envMapIntensity: 1.35,
          }),
          wearUniforms,
          true,
          'calibre-mat-mirror-v6',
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
        sapphireMat = track(makeBaseMaterial('mat_sapphire'));
        if (sapphireMat instanceof THREE.MeshStandardMaterial) {
          zoneMaterials[zoneId].push(sapphireMat);
        }
      }
      return sapphireMat;
    }
    const key = `${zoneId}::${matName}`;
    const existing = zoneMaterialMap.get(key);
    if (existing) return existing;
    const created = track(makeBaseMaterial(matName));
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
      wearUniforms.uWear.value = Math.max(0, Math.min(1, wear));
    },
    setPolishWave: (waveX: number, glow: number) => {
      wearUniforms.uWaveX.value = waveX;
      wearUniforms.uGlow.value = Math.max(0, Math.min(1, glow));
    },
    dispose: () => {
      // Only dispose per-rig cloned materials (shared textures & envMap stay cached!)
      disposables.forEach((d) => d.dispose());
    },
  };
}
