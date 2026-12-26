import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { Link } from 'react-router';
import * as THREE from 'three';
import {
  ArrowRight,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useData } from '../../data/DataContext.tsx';
import { calculatePackageQuote } from '../../domain/price.ts';
import { formatDuration } from '../../domain/format.ts';
import type { ZoneId } from '../../domain/types.ts';
import {
  createLuxuryStudioEnvironment,
  loadWatchRig,
  setupWatchStudioLights,
  type WatchRig,
} from '../watch/watchModelLoader.ts';
import {
  WATCH_EDITIONS,
  type WatchEditionId,
} from '../watch/watchEditions.ts';
import { detectWebGL } from '../watch/detectWebGL.ts';
import { WatchSchematic2D } from '../watch/WatchSchematic2D.tsx';
import { TimegrapherHud } from '../hero/TimegrapherHud.tsx';
import { EscapementAudio } from '../hero/escapementAudio.ts';
import { RollingMoney } from '../ui/RollingMoney.tsx';
import { Button } from '../ui/Button.tsx';
import './homeStage.css';

interface TourChapter {
  id: string;
  eyebrow: string;
  title: string;
  text: string;
  packageId?: string;
  telemetry?: string;
}

const CHAPTERS: readonly TourChapter[] = [
  {
    id: 'incoming',
    eyebrow: '01 · Arrival',
    title: 'How a calibre arrives at the bench',
    text: 'Dried oils slow the balance wheel, beat error widens, and years of wrist wear scratch the sapphire dome. Scroll to walk through the complete restoration.',
    telemetry: '-18.4 s/day · 232° · 1.8 ms',
  },
  {
    id: 'exploded',
    eyebrow: '02 · Movement Overhaul',
    title: 'Stripped to the mainplate and rebuilt',
    text: 'Every assembly separates cleanly: bridges, gear train, escapement, and jewels undergo Swiss ultrasonic cleaning before fresh Moebius lubrication.',
    packageId: 'full_overhaul',
  },
  {
    id: 'refinishing',
    eyebrow: '03 · Case & Sapphire',
    title: 'Monobloc 904L bevels and AR sapphire',
    text: 'Hand-regrained satin flanks, razor-crisp mirror anglage, and an anti-reflective domed sapphire crystal restore factory geometry without rounding edges.',
    packageId: 'restoration',
  },
  {
    id: 'regulated',
    eyebrow: '04 · Chronometer Proof',
    title: 'Regulated across five positions',
    text: 'Tested for amplitude, beat error, and 10 ATM water resistance before leaving the atelier with a signed Chronometer Passport.',
    packageId: 'refresh',
    telemetry: '+0.6 s/day · 296° · 0.1 ms',
  },
];

interface Keyframe {
  rotY: number;
  rotX: number;
  rotZ: number;
  camZ: number;
  explode: number;
  wear: number;
  overhauled: boolean;
  highlightZone: ZoneId | null;
}

const MOBILE_EDITION_LABELS: Record<WatchEditionId, string> = {
  chrono_anthracite: '321 Anthracite',
  chrono_rosegold_panda: '321 Rose Gold',
  diver_abyss_blue: '300M Blue',
  diver_emerald: '300M Emerald',
  dress_obsidian: 'Genève Steel',
  dress_champagne_gold: 'Genève Gold',
};

const KEYFRAMES: readonly Keyframe[] = [
  {
    rotY: -0.24,
    rotX: -0.15,
    rotZ: 0.04,
    camZ: 6.75,
    explode: 0.0,
    wear: 0.92,
    overhauled: false,
    highlightZone: null,
  },
  {
    rotY: -0.82,
    rotX: -0.17,
    rotZ: 0.02,
    camZ: 8.35,
    explode: 1.0,
    wear: 0.2,
    overhauled: true,
    highlightZone: 'movement',
  },
  {
    rotY: 0.48,
    rotX: 0.16,
    rotZ: -0.04,
    camZ: 6.85,
    explode: 0.0,
    wear: 0.0,
    overhauled: true,
    highlightZone: 'case_bracelet',
  },
  {
    rotY: -0.2,
    rotX: -0.09,
    rotZ: 0.0,
    camZ: 6.65,
    explode: 0.0,
    wear: 0.0,
    overhauled: true,
    highlightZone: null,
  },
];

/** Cap total pixel budget (like halden-detailing) so 4K/Retina displays hold locked 60 FPS */
const MAX_PIXELS = 2.25e6;
const POLISH_DURATION_MS = 1700;
/** Full frame rate after the last interaction; then one frame per beat (8 per second) */
const ACTIVE_MS = 5000;
const BEAT_MS = 125;

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

interface HomeWatchStageProps {
  editionId: WatchEditionId;
  onSelectEdition: (editionId: WatchEditionId) => void;
}

export function HomeWatchStage({
  editionId,
  onSelectEdition,
}: HomeWatchStageProps) {
  const { catalog } = useData();
  const [webglAvailable] = useState<boolean>(() => detectWebGL());
  const [reducedMotion] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false,
  );

  const [overhauled, setOverhauled] = useState(false);
  const [soundOn, setSoundOn] = useState(false);
  const [heroHidden, setHeroHidden] = useState(false);
  const [activeChapter, setActiveChapter] = useState(0);

  const activeEdition =
    WATCH_EDITIONS.find((e) => e.id === editionId) ?? WATCH_EDITIONS[0];

  const sectionRef = useRef<HTMLElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const heroPanelRef = useRef<HTMLDivElement>(null);
  const chapterRefs = useRef<Array<HTMLDivElement | null>>([]);
  const audioRef = useRef<EscapementAudio | null>(null);

  // Mutable animation refs (zero React re-renders per frame)
  const overhauledRef = useRef(false);
  const heroWearRef = useRef(1);
  const waveStartMsRef = useRef<number | null>(null);
  const waveDirectionRef = useRef<1 | -1>(1);

  const isDraggingRef = useRef(false);
  const dragStartRef = useRef({ x: 0, y: 0, rotY: -0.24, rotX: -0.15 });
  const heroRotTargetRef = useRef({ y: -0.24, x: -0.15 });
  const heroRotCurrentRef = useRef({ y: -0.24, x: -0.15 });
  const hoverOffsetRef = useRef({ x: 0, y: 0 });

  // Persistent Three.js handles for edition hot-swapping without recreating WebGL context
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const rigRef = useRef<WatchRig | null>(null);
  const origEmissiveRef = useRef<
    Map<THREE.MeshStandardMaterial, { color: THREE.Color; intensity: number }>
  >(new Map());
  const wakeRef = useRef<() => void>(() => {});

  const chapterQuotes = useMemo(
    () =>
      CHAPTERS.map((ch) => {
        if (!ch.packageId) return { chapter: ch, pkgName: null, quote: null };
        const pkg = catalog.packages.find((p) => p.id === ch.packageId);
        if (!pkg) return { chapter: ch, pkgName: null, quote: null };
        const quote = calculatePackageQuote(
          catalog,
          pkg.id,
          activeEdition.watchClass,
        );
        return { chapter: ch, pkgName: pkg.name, quote };
      }),
    [catalog, activeEdition.watchClass],
  );

  useEffect(() => {
    const audio = new EscapementAudio();
    audioRef.current = audio;
    return () => {
      audio.dispose();
      audioRef.current = null;
    };
  }, []);

  const handleToggleOverhaul = () => {
    const next = !overhauled;
    setOverhauled(next);
    overhauledRef.current = next;
    audioRef.current?.setOverhauled(next);

    if (reducedMotion) {
      heroWearRef.current = next ? 0 : 1;
      waveStartMsRef.current = null;
      rigRef.current?.setPolishWave(-10, 0);
      rigRef.current?.setWear(heroWearRef.current);
    } else if (next) {
      // Sweep 3D golden restoration wave left-to-right across the watch
      heroWearRef.current = 1;
      waveDirectionRef.current = 1;
      waveStartMsRef.current = performance.now();
    } else {
      heroWearRef.current = 1;
      waveStartMsRef.current = null;
      rigRef.current?.setPolishWave(-10, 0);
    }
    wakeRef.current();
  };

  const handleToggleSound = () => {
    if (!audioRef.current) return;
    if (soundOn) {
      audioRef.current.stop();
      setSoundOn(false);
    } else {
      const ok = audioRef.current.start(overhauledRef.current);
      setSoundOn(ok);
    }
  };

  // Free 3D drag rotation while on Hero screen
  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (heroHidden) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    isDraggingRef.current = true;
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      rotY: heroRotTargetRef.current.y,
      rotX: heroRotTargetRef.current.x,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
    wakeRef.current();
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (heroHidden) return;
    if (isDraggingRef.current) {
      const dx = e.clientX - dragStartRef.current.x;
      const dy = e.clientY - dragStartRef.current.y;
      heroRotTargetRef.current.y = dragStartRef.current.rotY + dx * 0.0082;
      heroRotTargetRef.current.x = Math.max(
        -0.82,
        Math.min(0.82, dragStartRef.current.rotX + dy * 0.0062),
      );
      wakeRef.current();
      return;
    }

    if (e.pointerType === 'mouse') {
      const rect = viewportRef.current?.getBoundingClientRect();
      if (!rect || rect.width === 0 || rect.height === 0) return;
      hoverOffsetRef.current = {
        x: ((e.clientX - rect.left) / rect.width - 0.5) * 0.12,
        y: ((e.clientY - rect.top) / rect.height - 0.5) * 0.08,
      };
      wakeRef.current();
    }
  };

  const handlePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handlePointerLeave = () => {
    if (!isDraggingRef.current) {
      hoverOffsetRef.current = { x: 0, y: 0 };
    }
  };

  // Single unified Three.js WebGL context & adaptive 60 FPS loop
  useEffect(() => {
    if (!webglAvailable) return;
    const canvas = canvasRef.current;
    const viewport = viewportRef.current;
    const section = sectionRef.current;
    if (!canvas || !viewport || !section) return;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 60);
    camera.position.set(0, 0.04, 5.55);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      return;
    }

    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.02;

    const envMap = createLuxuryStudioEnvironment(renderer);
    scene.environment = envMap;
    setupWatchStudioLights(scene, renderer);

    sceneRef.current = scene;
    cameraRef.current = camera;
    rendererRef.current = renderer;

    let stageW = 1;
    let stageH = 1;
    // Same breakpoints as the CSS (window width, scrollbar included)
    let isWide = false;
    let isExtraWide = false;
    let quality = 1;
    let slowTime = 0;
    let slowFrames = 0;

    const syncSize = () => {
      stageW = Math.max(1, viewport.clientWidth);
      stageH = Math.max(1, viewport.clientHeight);
      isWide = window.innerWidth >= 1024;
      isExtraWide = window.innerWidth >= 1280;
      const rawDpr = Math.min(window.devicePixelRatio || 1, 1.75);
      const fit = Math.min(
        1,
        Math.sqrt(MAX_PIXELS / (stageW * stageH * rawDpr * rawDpr)),
      );
      renderer.setPixelRatio(rawDpr * fit * quality);
      renderer.setSize(stageW, stageH, false);
      camera.aspect = stageW / stageH;
      camera.updateProjectionMatrix();
    };

    // Pre-measured absolute document scroll anchors (ZERO getBoundingClientRect during scroll!)
    let sectionTopDoc = 0;
    let chapterCentersDoc: number[] = [];

    let targetTourMix = 0; // 0 = Hero interactive mode, 1 = Scroll Tour mode
    let currentTourMix = 0;
    let targetChapterProgress = 0; // 0 .. 3 across CHAPTERS
    let currentChapterProgress = 0;
    let inViewport = true;
    let highlightedZone: ZoneId | null = null;
    const brassHighlight = new THREE.Color('#D4AF6A');

    const updateFromScroll = () => {
      const scrolled = Math.max(0, window.scrollY - sectionTopDoc);
      const fadeSpan = Math.max(1, window.innerHeight * 0.42);
      const mix = Math.min(1, scrolled / fadeSpan);
      targetTourMix = mix;

      const heroNode = heroPanelRef.current;
      if (heroNode) {
        const heroOpacity = Math.max(0, 1 - mix * 1.15);
        heroNode.style.setProperty('--hero-opacity', heroOpacity.toFixed(3));
        const isGone = heroOpacity <= 0.005;
        heroNode.dataset.hidden = String(isGone);
        setHeroHidden((prev) => (prev === isGone ? prev : isGone));
      }

      if (chapterCentersDoc.length >= 2) {
        const anchorDocY = window.scrollY + window.innerHeight * 0.52;
        if (anchorDocY <= chapterCentersDoc[0]) {
          targetChapterProgress = 0;
        } else if (
          anchorDocY >= chapterCentersDoc[chapterCentersDoc.length - 1]
        ) {
          targetChapterProgress = chapterCentersDoc.length - 1;
        } else {
          for (let i = 0; i < chapterCentersDoc.length - 1; i++) {
            const c0 = chapterCentersDoc[i];
            const c1 = chapterCentersDoc[i + 1];
            if (anchorDocY >= c0 && anchorDocY <= c1) {
              targetChapterProgress =
                i + (anchorDocY - c0) / Math.max(1, c1 - c0);
              break;
            }
          }
        }
        const nearest = Math.round(targetChapterProgress);
        setActiveChapter((prev) => (prev === nearest ? prev : nearest));
      }

      wake();
    };

    const measureAnchors = () => {
      syncSize();
      sectionTopDoc = section.getBoundingClientRect().top + window.scrollY;
      chapterCentersDoc = chapterRefs.current
        .filter((el): el is HTMLDivElement => el !== null)
        .map((el) => {
          const r = el.getBoundingClientRect();
          return r.top + window.scrollY + r.height * 0.42;
        });
      updateFromScroll();
    };

    const applyZoneEmphasis = (nextZone: ZoneId | null) => {
      if (nextZone === highlightedZone) return;
      highlightedZone = nextZone;
      const activeRig = rigRef.current;
      if (!activeRig) return;
      const origMap = origEmissiveRef.current;
      (Object.keys(activeRig.zoneMaterials) as ZoneId[]).forEach((zId) => {
        const emphasized = zId === nextZone;
        for (const m of activeRig.zoneMaterials[zId]) {
          const orig = origMap.get(m);
          if (!orig) continue;
          if (emphasized) {
            m.emissive.copy(brassHighlight);
            m.emissiveIntensity = 0.035;
          } else {
            m.emissive.copy(orig.color);
            m.emissiveIntensity = orig.intensity;
          }
        }
      });
    };

    let rafId = 0;
    let beatTimer = 0;
    let activeUntil = 0;
    let lastNow = 0;
    const startMs = performance.now();

    const frame = (now: number) => {
      rafId = 0;
      if (!inViewport) {
        lastNow = 0;
        return;
      }

      const elapsed = lastNow ? now - lastNow : 16;
      lastNow = now;

      // Adaptive resolution safeguard (from halden-detailing): preserve 60 FPS on integrated GPUs
      if (rigRef.current && now < activeUntil && elapsed > 0 && elapsed < 90) {
        slowTime += elapsed;
        if (++slowFrames >= 36) {
          if (slowTime / slowFrames > 27 && quality > 0.58) {
            quality *= 0.82;
            syncSize();
          }
          slowTime = 0;
          slowFrames = 0;
        }
      }

      const dt = Math.min(elapsed, 50) / 1000;
      const t = (now - startMs) / 1000;
      const damp = reducedMotion ? 1 : 1 - Math.exp(-dt * 10.5);
      // Fast motion eases out before the stage drops to one frame per beat
      const live = Math.max(0, Math.min(1, (activeUntil - now) / 900));

      currentTourMix += (targetTourMix - currentTourMix) * damp;
      currentChapterProgress +=
        (targetChapterProgress - currentChapterProgress) * damp;

      heroRotCurrentRef.current.y +=
        (heroRotTargetRef.current.y - heroRotCurrentRef.current.y) * damp;
      heroRotCurrentRef.current.x +=
        (heroRotTargetRef.current.x - heroRotCurrentRef.current.x) * damp;

      // Evaluate 3D golden restoration wave when active
      let waveActive = false;
      const activeRig = rigRef.current;
      if (waveStartMsRef.current !== null && activeRig) {
        const p = Math.min(1, (now - waveStartMsRef.current) / POLISH_DURATION_MS);
        const eased = smoothstep(p);
        const waveX = -1.95 + eased * 3.9;
        const glow = Math.sin(p * Math.PI);
        activeRig.setPolishWave(waveX, glow);
        waveActive = true;
        if (p >= 1) {
          waveStartMsRef.current = null;
          heroWearRef.current = 0;
          activeRig.setPolishWave(-10, 0);
        }
      }

      // Compute Tour pose from chapter keyframes
      const idx0 = Math.max(
        0,
        Math.min(KEYFRAMES.length - 1, Math.floor(currentChapterProgress)),
      );
      const idx1 = Math.min(KEYFRAMES.length - 1, idx0 + 1);
      const localT = smoothstep(currentChapterProgress - idx0);
      const kf0 = KEYFRAMES[idx0];
      const kf1 = KEYFRAMES[idx1];

      const tourRotY =
        lerp(kf0.rotY, kf1.rotY, localT) +
        (reducedMotion ? 0 : Math.sin(t * 0.45) * 0.035 * live);
      const tourRotX = lerp(kf0.rotX, kf1.rotX, localT);
      const tourRotZ = lerp(kf0.rotZ, kf1.rotZ, localT);
      const tourCamZ = lerp(kf0.camZ, kf1.camZ, localT);
      const tourExplode = lerp(kf0.explode, kf1.explode, localT);
      const tourWear = lerp(kf0.wear, kf1.wear, localT);

      // Far enough back for the case and crown to fit their share of the width
      const fitZ = isWide
        ? Math.max(6.9, (10.9 * stageH) / stageW)
        : Math.max(8.6, (6.5 * stageH) / stageW);
      const tourScale = isWide ? fitZ / 6.75 : 1.38;

      const mix = smoothstep(currentTourMix);
      camera.position.z = lerp(fitZ, tourCamZ * tourScale, mix);

      // The watch keeps its own side of the stage; copy never sits on top of it
      const centreX = !isWide ? 0.5 : isExtraWide ? 0.655 : 0.7;
      const centreY = isWide ? 0.5 : lerp(0.45, 0.33, mix);
      camera.setViewOffset(
        stageW,
        stageH,
        (0.5 - centreX) * stageW,
        (0.5 - centreY) * stageH,
        stageW,
        stageH,
      );

      if (activeRig) {
        const hoverScale = isDraggingRef.current ? 0 : 1 - mix;
        const heroY =
          heroRotCurrentRef.current.y + hoverOffsetRef.current.x * hoverScale;
        const heroX =
          heroRotCurrentRef.current.x + hoverOffsetRef.current.y * hoverScale;

        activeRig.root.rotation.y = lerp(heroY, tourRotY, mix);
        activeRig.root.rotation.x = lerp(heroX, tourRotX, mix);
        activeRig.root.rotation.z = lerp(0.04, tourRotZ, mix);

        const explodeP = tourExplode * mix;
        (Object.keys(activeRig.layers) as ZoneId[]).forEach((zId) => {
          const z0 = activeRig.assembledZ[zId];
          const z1 = activeRig.explodedZ[zId];
          activeRig.layers[zId].position.z = z0 + (z1 - z0) * explodeP;
        });

        const blendedWear = waveActive
          ? 1
          : lerp(heroWearRef.current, tourWear, mix);
        activeRig.setWear(blendedWear);

        const nearestKf = KEYFRAMES[Math.round(currentChapterProgress)];
        applyZoneEmphasis(mix > 0.45 ? nearestKf.highlightZone : null);

        if (!reducedMotion) {
          const runningClean =
            mix < 0.45 ? overhauledRef.current : currentChapterProgress > 0.45;
          if (runningClean) {
            activeRig.animated.balanceWheel.rotation.z =
              Math.sin(t * 25.13) * 0.62 * live;
            activeRig.animated.escapeWheel.rotation.z = -t * 1.1;
            activeRig.animated.centerGear.rotation.z = t * 0.4;
            activeRig.animated.secondsHand.rotation.z =
              -t * ((Math.PI * 2) / 60);
          } else {
            activeRig.animated.balanceWheel.rotation.z =
              (Math.sin(t * 18.5) * 0.3 + Math.sin(t * 37.0 + 0.9) * 0.11) *
              live;
            activeRig.animated.escapeWheel.rotation.z = -t * 0.65;
            activeRig.animated.centerGear.rotation.z = t * 0.22;
            activeRig.animated.secondsHand.rotation.z =
              -Math.floor(t * 4) * ((Math.PI * 2) / 240);
          }
        }
      }

      renderer.render(scene, camera);

      const settling =
        Math.abs(targetTourMix - currentTourMix) > 1e-3 ||
        Math.abs(targetChapterProgress - currentChapterProgress) > 1e-3 ||
        Math.abs(heroRotTargetRef.current.y - heroRotCurrentRef.current.y) >
          1e-3 ||
        Math.abs(heroRotTargetRef.current.x - heroRotCurrentRef.current.x) >
          1e-3 ||
        waveActive;

      if (settling || (!reducedMotion && now < activeUntil)) {
        requestFrame();
      } else if (!reducedMotion && activeRig) {
        beatTimer = window.setTimeout(requestFrame, BEAT_MS);
      } else {
        lastNow = 0;
      }
    };

    function requestFrame() {
      window.clearTimeout(beatTimer);
      if (!rafId && inViewport) {
        rafId = window.requestAnimationFrame(frame);
      }
    }

    function wake() {
      activeUntil = performance.now() + ACTIVE_MS;
      requestFrame();
    }
    wakeRef.current = wake;

    measureAnchors();

    const ro = new ResizeObserver(measureAnchors);
    ro.observe(section);
    ro.observe(viewport);

    const io = new IntersectionObserver(
      (entries) => {
        inViewport = entries[0]?.isIntersecting ?? false;
        if (inViewport) requestFrame();
        else window.clearTimeout(beatTimer);
      },
      { rootMargin: '100px 0px 100px 0px' },
    );
    io.observe(section);

    window.addEventListener('scroll', updateFromScroll, { passive: true });

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.clearTimeout(beatTimer);
      window.removeEventListener('scroll', updateFromScroll);
      ro.disconnect();
      io.disconnect();
      if (rigRef.current) {
        scene.remove(rigRef.current.root);
        rigRef.current.dispose();
        rigRef.current = null;
      }
      origEmissiveRef.current.clear();
      sceneRef.current = null;
      cameraRef.current = null;
      rendererRef.current = null;
      envMap.dispose();
      renderer.dispose();
    };
  }, [webglAvailable, reducedMotion]);

  // Load or hot-swap the active WatchEdition inside the single WebGL context using compileAsync
  useEffect(() => {
    if (!webglAvailable) return;
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    const renderer = rendererRef.current;
    if (!scene || !camera || !renderer) return;

    let cancelled = false;
    const ed =
      WATCH_EDITIONS.find((e) => e.id === editionId) ?? WATCH_EDITIONS[0];

    void loadWatchRig(ed.watchClass, ed.id, renderer)
      .then(async (loaded) => {
        if (cancelled) {
          loaded.dispose();
          return;
        }
        loaded.setWear(heroWearRef.current);
        loaded.root.rotation.set(
          heroRotCurrentRef.current.x,
          heroRotCurrentRef.current.y,
          0.04,
        );

        // Compile before the rig joins the scene. If it were already in the scene, the
        // running loop would draw it and block on every unfinished shader.
        await renderer.compileAsync(loaded.root, camera, scene);
        if (cancelled) {
          loaded.dispose();
          return;
        }
        scene.add(loaded.root);

        const prev = rigRef.current;
        if (prev) {
          scene.remove(prev.root);
          prev.dispose();
        }

        const origMap = new Map<
          THREE.MeshStandardMaterial,
          { color: THREE.Color; intensity: number }
        >();
        (Object.keys(loaded.zoneMaterials) as ZoneId[]).forEach((zId) => {
          for (const m of loaded.zoneMaterials[zId]) {
            if (!origMap.has(m)) {
              origMap.set(m, {
                color: m.emissive.clone(),
                intensity: m.emissiveIntensity,
              });
            }
          }
        });
        origEmissiveRef.current = origMap;
        rigRef.current = loaded;
        viewportRef.current?.setAttribute('data-ready', 'true');
        performance.mark('watch-ready');
        wakeRef.current();
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [editionId, webglAvailable]);

  const soundButton = (
    <button
      type="button"
      onClick={handleToggleSound}
      aria-pressed={soundOn}
      className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-[6px] border border-line bg-bg/80 px-2.5 py-1.5 font-mono text-[11px] text-muted hover:border-brass/60 hover:text-text"
    >
      {soundOn ? (
        <Volume2 className="h-3.5 w-3.5 text-brass" aria-hidden="true" />
      ) : (
        <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
      )}
      Sound: {soundOn ? 'On' : 'Off'}
    </button>
  );

  return (
    <section
      ref={sectionRef}
      aria-label="Interactive 3D timepiece restoration stage"
      className="home-stage select-none"
    >
      {/* 1. Single Sticky 3D WebGL Stage shared seamlessly across Hero & Scroll Tour */}
      <div
        ref={viewportRef}
        className={`home-stage-viewport ${
          heroHidden ? '' : 'cursor-grab active:cursor-grabbing'
        }`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={handlePointerLeave}
      >
        {webglAvailable ? (
          <>
          {/* A still of this very scene, on screen while shaders compile */}
          {editionId === WATCH_EDITIONS[0].id && !overhauled && (
            <picture className="home-stage-poster" aria-hidden="true">
              <source
                media="(min-width: 1024px)"
                srcSet={`${import.meta.env.BASE_URL}textures/poster-wide.webp`}
              />
              <img
                src={`${import.meta.env.BASE_URL}textures/poster-tall.webp`}
                alt=""
                draggable={false}
              />
            </picture>
          )}
          <canvas
            ref={canvasRef}
            className="home-stage-canvas"
            aria-hidden="true"
          />
          </>
        ) : (
          <div className="flex h-full w-full items-center justify-center p-8 opacity-85">
            <div className="w-full max-w-3xl">
              <WatchSchematic2D
                watchClass={activeEdition.watchClass}
                interactive={false}
                borderless
              />
            </div>
          </div>
        )}

        {/* Top & bottom ambient studio vignettes for crisp editorial contrast */}
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-48 lg:h-32"
          style={{
            background:
              'linear-gradient(to bottom, #0B0C0E 0%, rgba(11,12,14,0.62) 46%, rgba(11,12,14,0) 100%)',
          }}
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 h-72 lg:h-44"
          style={{
            background:
              'linear-gradient(to top, #0B0C0E 0%, rgba(11,12,14,0.84) 52%, rgba(11,12,14,0) 100%)',
          }}
          aria-hidden="true"
        />
      </div>

      {/* 2. Scrolling Editorial Flow layered cleanly over the single sticky 3D canvas */}
      <div className="home-stage-flow">
        {/* Screen 1: Interactive Hero Overlay */}
        <div
          ref={heroPanelRef}
          className="home-hero-panel mx-auto w-full max-w-[1320px] px-4 pt-4 pb-5 sm:px-8 sm:pt-9 sm:pb-9"
        >
          <div className="lg:max-w-[24rem] xl:max-w-[30rem]">
            <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-brass">
              <span className="hidden sm:inline">
                Swiss Horological Restoration ·{' '}
              </span>
              {activeEdition.reference}
            </p>
            {/* Two lines are reserved so nothing jumps when the headline changes */}
            <h1 className="mt-1.5 min-h-[2.06em] font-display text-4xl font-semibold leading-[1.03] tracking-tight text-text sm:text-5xl xl:text-6xl">
              {overhauled ? 'Restored to chronometer grade.' : 'Restore damaged timepieces.'}
            </h1>
            <p className="mt-2 hidden text-base text-text/75 lg:block">
              Sapphire replacement, mechanical overhaul, 904L refinishing
            </p>
            <div className="mt-6 hidden flex-wrap items-end gap-2.5 lg:flex">
              <TimegrapherHud
                overhauled={overhauled}
                reducedMotion={reducedMotion}
                paused={heroHidden}
              />
              {soundButton}
            </div>
          </div>

          <div className="lg:max-w-[24rem] xl:max-w-[30rem]">
            <div
              role="group"
              aria-label="Select 3D watch reference"
              className="home-edition-row"
            >
              {WATCH_EDITIONS.map((ed) => {
                const active = ed.id === editionId;
                return (
                  <button
                    key={ed.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onSelectEdition(ed.id)}
                    className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-[6px] border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                      active
                        ? 'border-brass bg-brass text-bg'
                        : 'border-line bg-bg/80 text-muted hover:border-brass/50 hover:text-text'
                    }`}
                  >
                    <span
                      className="h-2 w-2 rounded-full border border-white/30"
                      style={{ backgroundColor: ed.swatchHex }}
                      aria-hidden="true"
                    />
                    <span className="hidden sm:inline">{ed.name}</span>
                    <span className="sm:hidden">
                      {MOBILE_EDITION_LABELS[ed.id]}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="mt-3 flex items-center justify-between gap-3 lg:hidden">
              <p className="font-mono text-[11px] tabular-nums text-muted">
                <span
                  className={
                    overhauled ? 'text-status-ready' : 'text-status-cancelled'
                  }
                >
                  {overhauled ? '+0.6 s/day' : '-18.4 s/day'}
                </span>{' '}
                · {overhauled ? '296°' : '232°'} ·{' '}
                {overhauled ? '0.1 ms' : '1.8 ms'}
              </p>
              {soundButton}
            </div>

            <p
              aria-live="polite"
              className="mt-3 text-sm text-text/85 lg:min-h-[4.5em] lg:text-base"
            >
              {overhauled
                ? 'New sapphire fitted, case bevels re-grained, balance locked at +0.6 s/day. Drag to inspect.'
                : 'Fractured sapphire, dented case, off-beat escapement. Drag to rotate it, then perform the overhaul.'}
            </p>

            <div className="mt-3 grid grid-cols-2 gap-2.5 sm:flex sm:gap-3 lg:mt-4">
              <Button
                variant={overhauled ? 'secondary' : 'primary'}
                className="h-12 whitespace-nowrap px-3 sm:min-w-48 sm:px-6"
                onClick={handleToggleOverhaul}
              >
                {overhauled ? (
                  <>
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                    Show Damage
                  </>
                ) : (
                  <>
                    <Sparkles
                      className="hidden h-4 w-4 sm:block"
                      aria-hidden="true"
                    />
                    Perform Overhaul
                  </>
                )}
              </Button>

              <Link
                to={`/book?class=${activeEdition.watchClass}&edition=${activeEdition.id}`}
                className="contents"
              >
                <Button
                  variant={overhauled ? 'primary' : 'secondary'}
                  className="h-12 px-3 sm:min-w-44 sm:px-6"
                >
                  Book Service
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </Link>
            </div>
          </div>
        </div>

        {/* Screens 2–5: 4-Chapter Interactive 3D Restoration Walkthrough */}
        {webglAvailable && (
          <div className="home-tour-list mx-auto w-full max-w-[1320px] px-4 sm:px-8">
            {chapterQuotes.map(({ chapter, pkgName, quote }, idx) => {
              const isActive = idx === activeChapter;
              return (
                <div
                  key={chapter.id}
                  ref={(el) => {
                    chapterRefs.current[idx] = el;
                  }}
                  className="home-tour-step"
                >
                  <div
                    className={`home-tour-card transition-opacity duration-300 ${
                      isActive ? 'opacity-100' : 'opacity-45'
                    }`}
                  >
                    <p className="font-mono text-xs uppercase tracking-[0.18em] text-brass">
                      {chapter.eyebrow}
                    </p>
                    <h2 className="mt-2.5 font-display text-3xl font-semibold leading-[1.08] text-text sm:text-5xl">
                      {chapter.title}
                    </h2>
                    <p className="mt-3.5 max-w-[42ch] text-sm leading-relaxed text-text/80 sm:text-base">
                      {chapter.text}
                    </p>

                    {chapter.telemetry && (
                      <p className="mt-4 inline-flex items-center gap-2 font-mono text-xs text-muted tabular-nums">
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            idx === 0
                              ? 'bg-status-cancelled'
                              : 'bg-status-ready'
                          }`}
                        />
                        {chapter.telemetry}
                      </p>
                    )}

                    {pkgName && quote && (
                      <div className="mt-5 border-t border-white/[0.08] pt-4">
                        <p className="text-xs uppercase tracking-wider text-muted">
                          {pkgName}
                        </p>
                        <p className="mt-1 flex items-baseline gap-2.5">
                          <RollingMoney
                            value={quote.total}
                            className="text-2xl font-medium text-text"
                          />
                          <span className="font-mono text-xs text-muted">
                            {activeEdition.name} ·{' '}
                            {formatDuration(quote.totalMinutes)}
                          </span>
                        </p>
                        <div className="mt-4">
                          <Link
                            to={`/book?class=${activeEdition.watchClass}&edition=${activeEdition.id}&package=${chapter.packageId}`}
                          >
                            <Button variant="primary" className="h-11 px-5">
                              Book with {pkgName}
                              <ArrowRight
                                className="h-4 w-4"
                                aria-hidden="true"
                              />
                            </Button>
                          </Link>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
