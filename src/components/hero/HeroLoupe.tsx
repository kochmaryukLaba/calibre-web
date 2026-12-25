import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Link } from 'react-router';
import * as THREE from 'three';
import { Volume2, VolumeX, RotateCcw, Sparkles, ArrowRight } from 'lucide-react';
import {
  buildProceduralWatch,
  createStudioEnvironment,
} from '../watch/watch3dBuilder.ts';
import { WatchSchematic2D } from '../watch/WatchSchematic2D.tsx';
import { TimegrapherHud } from './TimegrapherHud.tsx';
import { EscapementAudio } from './escapementAudio.ts';
import { Button } from '../ui/Button.tsx';

function detectWebGL(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext('webgl2') || canvas.getContext('webgl')),
    );
  } catch {
    return false;
  }
}

interface ScratchDef {
  /** Normalized offset relative to watch center (-1..1) */
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  alpha: number;
  width: number;
}

const CRYSTAL_SCRATCHES: readonly ScratchDef[] = [
  { x1: -0.34, y1: -0.28, x2: 0.14, y2: -0.05, alpha: 0.55, width: 1.2 },
  { x1: -0.22, y1: -0.35, x2: 0.08, y2: -0.18, alpha: 0.4, width: 0.9 },
  { x1: 0.12, y1: 0.06, x2: 0.42, y2: 0.24, alpha: 0.52, width: 1.15 },
  { x1: -0.18, y1: 0.18, x2: 0.26, y2: 0.36, alpha: 0.48, width: 1.0 },
  { x1: -0.44, y1: 0.04, x2: -0.08, y2: 0.26, alpha: 0.42, width: 0.85 },
  { x1: 0.02, y1: -0.38, x2: 0.36, y2: -0.12, alpha: 0.44, width: 0.95 },
  { x1: -0.3, y1: 0.32, x2: 0.06, y2: 0.44, alpha: 0.38, width: 0.85 },
  { x1: 0.24, y1: -0.28, x2: 0.46, y2: 0.04, alpha: 0.46, width: 1.05 },
  { x1: -0.12, y1: -0.08, x2: 0.18, y2: 0.08, alpha: 0.36, width: 0.8 },
  { x1: -0.48, y1: -0.14, x2: -0.22, y2: -0.28, alpha: 0.5, width: 1.1 },
];

export function HeroLoupe() {
  const [webglAvailable] = useState<boolean>(() => detectWebGL());
  const [reducedMotion] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false,
  );
  const [overhauled, setOverhauled] = useState(false);
  const [soundOn, setSoundOn] = useState(false);

  const sectionRef = useRef<HTMLElement>(null);
  const glHostRef = useRef<HTMLDivElement>(null);
  const loupeCanvasRef = useRef<HTMLCanvasElement>(null);
  const audioRef = useRef<EscapementAudio | null>(null);

  // Live animation refs (never trigger React re-renders per frame)
  const overhauledRef = useRef(false);
  const sweepStartRef = useRef<number | null>(null);
  const wearAmountRef = useRef(1); // 1 = worn/scratched, 0 = restored
  const pointerActiveRef = useRef(false);
  const loupeTargetAlphaRef = useRef(1);
  const loupeAlphaRef = useRef(1);
  const pointerTargetRef = useRef({ x: 0.54, y: 0.48 }); // normalized 0..1
  const pointerCurrentRef = useRef({ x: 0.54, y: 0.48 });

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
      wearAmountRef.current = next ? 0 : 1;
      sweepStartRef.current = null;
    } else if (next) {
      sweepStartRef.current = performance.now();
    } else {
      wearAmountRef.current = 1;
      sweepStartRef.current = null;
    }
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

  const handlePointerMove = (e: PointerEvent<HTMLElement>) => {
    if (e.target instanceof Element && e.target.closest('button, a')) {
      loupeTargetAlphaRef.current = 0;
      return;
    }
    loupeTargetAlphaRef.current = 1;
    const rect = sectionRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;
    pointerActiveRef.current = true;
    pointerTargetRef.current = {
      x: Math.max(0.06, Math.min(0.94, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0.08, Math.min(0.92, (e.clientY - rect.top) / rect.height)),
    };
  };

  const handlePointerLeave = () => {
    loupeTargetAlphaRef.current = 1;
    pointerActiveRef.current = false;
  };

  useEffect(() => {
    if (!webglAvailable) return;
    const glHost = glHostRef.current;
    const loupeCanvas = loupeCanvasRef.current;
    if (!glHost || !loupeCanvas) return;
    const loupeCtx = loupeCanvas.getContext('2d');
    if (!loupeCtx) return;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      30,
      Math.max(1, glHost.clientWidth) / Math.max(1, glHost.clientHeight),
      0.1,
      50,
    );
    camera.position.set(0, 0.08, 5.4);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    renderer.setPixelRatio(dpr);
    renderer.setSize(glHost.clientWidth, glHost.clientHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.28;

    glHost.innerHTML = '';
    glHost.appendChild(renderer.domElement);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';

    const envMap = createStudioEnvironment(renderer);
    scene.environment = envMap;

    // Dramatic macro watchmaker's bench lighting
    const keyLight = new THREE.DirectionalLight('#fff5e0', 2.8);
    keyLight.position.set(3.2, 4.8, 5.5);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#94bdf0', 1.45);
    rimLight.position.set(-5.0, 2.5, -2.0);
    scene.add(rimLight);

    const brassBounce = new THREE.PointLight('#d4af6a', 1.7, 14);
    brassBounce.position.set(2.5, -2.5, 3.6);
    scene.add(brassBounce);

    scene.add(new THREE.AmbientLight('#8e95a0', 0.4));

    // Hero watch: Chronograph with Open-Heart balance wheel aperture at 6 o'clock
    const rig = buildProceduralWatch('chronograph', { openHeart: true });
    rig.root.position.set(0, 0.08, 0);
    rig.root.rotation.set(-0.16, -0.22, 0.06);
    scene.add(rig.root);

    let width = glHost.clientWidth;
    let height = glHost.clientHeight;

    const syncSize = () => {
      width = Math.max(1, glHost.clientWidth);
      height = Math.max(1, glHost.clientHeight);
      camera.aspect = width / height;
      // Slightly pull back on narrow mobile viewports so the macro case fills nicely without clipping
      camera.position.z = width < 640 ? 6.6 : 5.35;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
      loupeCanvas.width = Math.floor(width * dpr);
      loupeCanvas.height = Math.floor(height * dpr);
    };
    syncSize();

    const resizeObserver = new ResizeObserver(syncSize);
    resizeObserver.observe(glHost);

    let rafId = 0;
    const startMs = performance.now();

    const animate = (now: number) => {
      rafId = window.requestAnimationFrame(animate);
      const t = (now - startMs) / 1000;

      // Golden restoration sweep progress (0..1 over 850ms)
      let sweepX = -1;
      if (sweepStartRef.current !== null) {
        const progress = Math.min(1, (now - sweepStartRef.current) / 850);
        sweepX = progress;
        wearAmountRef.current = Math.max(0, 1 - progress * 1.15);
        if (progress >= 1) {
          sweepStartRef.current = null;
          wearAmountRef.current = 0;
        }
      }

      // Idle loupe drift along a subtle arc before first pointer interaction
      if (!pointerActiveRef.current && !reducedMotion) {
        pointerTargetRef.current = {
          x: 0.5 + Math.cos(t * 0.55) * 0.085,
          y: 0.47 + Math.sin(t * 0.85) * 0.055,
        };
      }

      const damp = reducedMotion ? 1 : 0.14;
      pointerCurrentRef.current.x +=
        (pointerTargetRef.current.x - pointerCurrentRef.current.x) * damp;
      pointerCurrentRef.current.y +=
        (pointerTargetRef.current.y - pointerCurrentRef.current.y) * damp;

      // Subtle parallax tilt of the 3D watch following the loupe
      const px = pointerCurrentRef.current.x - 0.5;
      const py = pointerCurrentRef.current.y - 0.5;
      rig.root.rotation.y = -0.2 + px * 0.28;
      rig.root.rotation.x = -0.14 + py * 0.2;

      // Balance wheel & gears: irregular limping oscillation before overhaul, silky 28,800 vph after
      if (!reducedMotion) {
        if (overhauledRef.current) {
          rig.animated.balanceWheel.rotation.z = Math.sin(t * 25.13) * 0.62;
          rig.animated.escapeWheel.rotation.z = -t * 1.1;
          rig.animated.centerGear.rotation.z = t * 0.4;
          rig.animated.secondsHand.rotation.z = -t * ((Math.PI * 2) / 60);
        } else {
          // Off-beat, lower-amplitude stuttering oscillation
          const stutter =
            Math.sin(t * 18.5) * 0.32 + Math.sin(t * 37.0 + 0.9) * 0.1;
          rig.animated.balanceWheel.rotation.z = stutter;
          rig.animated.escapeWheel.rotation.z = -t * 0.72;
          rig.animated.centerGear.rotation.z = t * 0.26;
          rig.animated.secondsHand.rotation.z =
            -Math.floor(t * 5) * ((Math.PI * 2) / 300);
        }
      }

      // Render WebGL watch frame
      renderer.render(scene, camera);

      // Draw 2.5x Optical Loupe & Golden Restoration Sweep on overlay 2D canvas
      loupeCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      loupeCtx.clearRect(0, 0, width, height);

      const wear = wearAmountRef.current;

      // 1. Golden restoration light sweep across the watch
      if (sweepX >= 0 && sweepX <= 1) {
        const sx = sweepX * (width + 260) - 130;
        const grad = loupeCtx.createLinearGradient(sx - 110, 0, sx + 110, 0);
        grad.addColorStop(0, 'rgba(212, 175, 106, 0)');
        grad.addColorStop(0.45, 'rgba(212, 175, 106, 0.22)');
        grad.addColorStop(0.5, 'rgba(242, 240, 235, 0.42)');
        grad.addColorStop(0.55, 'rgba(212, 175, 106, 0.22)');
        grad.addColorStop(1, 'rgba(212, 175, 106, 0)');
        loupeCtx.fillStyle = grad;
        loupeCtx.fillRect(0, 0, width, height);
      }

      // 2. Optical 2.5x Watchmaker's Loupe (smoothly fades when pointer hovers over CTA buttons)
      loupeAlphaRef.current +=
        (loupeTargetAlphaRef.current - loupeAlphaRef.current) *
        (reducedMotion ? 1 : 0.18);
      if (loupeAlphaRef.current < 0.02) return;

      const lx = pointerCurrentRef.current.x * width;
      const ly = pointerCurrentRef.current.y * height;
      const radius = width < 640 ? 72 : 104;
      const zoom = 2.5;

      loupeCtx.save();
      loupeCtx.globalAlpha = loupeAlphaRef.current;
      loupeCtx.save();
      loupeCtx.beginPath();
      loupeCtx.arc(lx, ly, radius, 0, Math.PI * 2);
      loupeCtx.clip();

      // Dark backing inside lens
      loupeCtx.fillStyle = '#08090c';
      loupeCtx.fillRect(lx - radius, ly - radius, radius * 2, radius * 2);

      // Magnified 2.5x sample from the live WebGL canvas
      const srcW = (radius * 2 * dpr) / zoom;
      const srcH = (radius * 2 * dpr) / zoom;
      const srcX = lx * dpr - srcW / 2;
      const srcY = ly * dpr - srcH / 2;
      loupeCtx.drawImage(
        renderer.domElement,
        srcX,
        srcY,
        srcW,
        srcH,
        lx - radius,
        ly - radius,
        radius * 2,
        radius * 2,
      );

      // Micro-scratches & bezel scuffs revealed ONLY inside the 2.5x loupe before overhaul
      if (wear > 0.01) {
        const watchRadiusPx = Math.min(width, height) * 0.34;
        const watchCx = width * 0.5;
        const watchCy = height * 0.5;

        loupeCtx.save();
        // Map watch-space scratches into magnified loupe-space
        loupeCtx.translate(lx, ly);
        loupeCtx.scale(zoom, zoom);
        loupeCtx.translate(watchCx - lx, watchCy - ly);

        for (const sc of CRYSTAL_SCRATCHES) {
          loupeCtx.beginPath();
          loupeCtx.moveTo(sc.x1 * watchRadiusPx, sc.y1 * watchRadiusPx);
          loupeCtx.lineTo(sc.x2 * watchRadiusPx, sc.y2 * watchRadiusPx);
          loupeCtx.strokeStyle = `rgba(242, 240, 235, ${sc.alpha * wear})`;
          loupeCtx.lineWidth = sc.width / zoom;
          loupeCtx.lineCap = 'round';
          loupeCtx.stroke();
        }
        loupeCtx.restore();
      }

      // Subtle optical glass reflection + chromatic edge tint inside lens
      const glassSheen = loupeCtx.createRadialGradient(
        lx - radius * 0.32,
        ly - radius * 0.32,
        radius * 0.05,
        lx,
        ly,
        radius,
      );
      glassSheen.addColorStop(0, 'rgba(255, 255, 255, 0.11)');
      glassSheen.addColorStop(0.55, 'rgba(127, 178, 229, 0.03)');
      glassSheen.addColorStop(0.88, 'rgba(127, 178, 229, 0.14)');
      glassSheen.addColorStop(1, 'rgba(212, 175, 106, 0.25)');
      loupeCtx.fillStyle = glassSheen;
      loupeCtx.fillRect(lx - radius, ly - radius, radius * 2, radius * 2);

      // Precision reticle ticks on lens edge
      loupeCtx.strokeStyle = 'rgba(212, 175, 106, 0.35)';
      loupeCtx.lineWidth = 1;
      for (const a of [0, Math.PI / 2, Math.PI, (Math.PI * 3) / 2]) {
        loupeCtx.beginPath();
        loupeCtx.moveTo(
          lx + Math.cos(a) * (radius - 10),
          ly + Math.sin(a) * (radius - 10),
        );
        loupeCtx.lineTo(lx + Math.cos(a) * radius, ly + Math.sin(a) * radius);
        loupeCtx.stroke();
      }
      loupeCtx.restore();

      // Outer chromatic rim + brushed brass loupe bezel ring
      loupeCtx.beginPath();
      loupeCtx.arc(lx, ly, radius + 1.5, 0, Math.PI * 2);
      loupeCtx.strokeStyle = 'rgba(127, 178, 229, 0.38)';
      loupeCtx.lineWidth = 2;
      loupeCtx.stroke();

      loupeCtx.beginPath();
      loupeCtx.arc(lx, ly, radius, 0, Math.PI * 2);
      loupeCtx.strokeStyle = '#D4AF6A';
      loupeCtx.lineWidth = 2.2;
      loupeCtx.stroke();

      // Tiny 2.5x magnification engraving at bottom of loupe rim
      loupeCtx.fillStyle = '#D4AF6A';
      loupeCtx.font = '500 10px "JetBrains Mono", monospace';
      loupeCtx.textAlign = 'center';
      loupeCtx.fillText('2.5×', lx, ly + radius + 14);
      loupeCtx.restore();
    };

    rafId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      rig.dispose();
      envMap.dispose();
      renderer.dispose();
    };
  }, [webglAvailable, reducedMotion]);

  return (
    <section
      ref={sectionRef}
      onPointerMove={handlePointerMove}
      onPointerDown={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className="relative flex h-[clamp(540px,calc(100svh-57px),920px)] w-full overflow-hidden bg-bg select-none"
      style={{
        background:
          'radial-gradient(56% 48% at 50% 44%, rgba(44, 36, 24, 0.62) 0%, rgba(16, 17, 21, 0.35) 50%, #0B0C0E 84%)',
        touchAction: 'pan-y',
      }}
    >
      {/* Full-bleed WebGL Watch Canvas or 2D fallback */}
      {webglAvailable ? (
        <>
          <div
            ref={glHostRef}
            className="absolute inset-0 h-full w-full"
            aria-hidden="true"
          />
          <canvas
            ref={loupeCanvasRef}
            className="pointer-events-none absolute inset-0 h-full w-full"
            aria-hidden="true"
          />
        </>
      ) : (
        <div className="absolute inset-0 flex items-center justify-center p-8 opacity-85">
          <div className="w-full max-w-3xl">
            <WatchSchematic2D watchClass="chronograph" interactive={false} borderless />
          </div>
        </div>
      )}

      {/* Seamless top & bottom fades so the Hero dissolves smoothly into #0B0C0E with zero visible seam */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-44"
        style={{
          background:
            'linear-gradient(to bottom, #0B0C0E 0%, rgba(11,12,14,0.65) 38%, rgba(11,12,14,0) 100%)',
        }}
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 h-72"
        style={{
          background:
            'linear-gradient(to top, #0B0C0E 0%, #0B0C0E 14%, rgba(11,12,14,0.84) 44%, rgba(11,12,14,0.34) 74%, rgba(11,12,14,0) 100%)',
        }}
        aria-hidden="true"
      />

      {/* Floating Editorial Overlay (matching halden-detailing restraint) */}
      <div className="pointer-events-none relative z-10 mx-auto flex w-full max-w-[1320px] flex-col justify-between px-4 pt-6 pb-7 sm:px-8 sm:pt-10 sm:pb-10">
        {/* Top Row: Minimal Title left + Live Timegrapher & Audio right */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="font-display text-4xl font-semibold leading-[1.04] tracking-tight text-text sm:text-5xl lg:text-6xl">
              {overhauled ? 'Calibre regulated.' : 'Inspect the calibre.'}
            </h1>
            <p className="mt-2.5 text-sm text-text/75 sm:text-base">
              Mechanical watch restoration · Overhaul, regulation &amp; refinishing
            </p>
          </div>

          <div className="pointer-events-auto flex flex-col items-start gap-2 sm:items-end">
            <div className="hidden sm:block">
              <TimegrapherHud
                overhauled={overhauled}
                reducedMotion={reducedMotion}
              />
            </div>

            <button
              type="button"
              onClick={handleToggleSound}
              aria-pressed={soundOn}
              className="inline-flex items-center gap-1.5 rounded-[6px] border border-line bg-bg/80 px-2.5 py-1.5 font-mono text-[11px] text-muted hover:border-brass/60 hover:text-text cursor-pointer"
            >
              {soundOn ? (
                <>
                  <Volume2 className="h-3.5 w-3.5 text-brass" aria-hidden="true" />
                  <span className="text-text">Sound: On</span>
                </>
              ) : (
                <>
                  <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Sound: Off</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Bottom Row: Concise telemetry hint left + Primary Action buttons right */}
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between sm:gap-10">
          <div className="space-y-1.5">
            {/* Compact mobile telemetry badge */}
            <div className="flex items-center gap-2 font-mono text-[11px] sm:hidden tabular-nums">
              <span
                className={
                  overhauled ? 'text-status-ready' : 'text-status-cancelled'
                }
              >
                {overhauled ? '+0.6 s/day' : '-18.4 s/day'}
              </span>
              <span className="text-muted">·</span>
              <span className="text-text">{overhauled ? '296°' : '232°'}</span>
              <span className="text-muted">·</span>
              <span className="text-muted">{overhauled ? '0.1 ms' : '1.8 ms'}</span>
            </div>

            <p
              aria-live="polite"
              className="max-w-[44ch] text-sm text-text/85 sm:text-base"
            >
              {overhauled
                ? 'Sapphire cleared, escapement lubricated, balance locked at +0.6 s/day.'
                : 'Move the 2.5× loupe across the sapphire — micro-scratches and an off-beat balance wheel appear inside the lens.'}
            </p>
          </div>

          <div className="pointer-events-auto grid grid-cols-2 gap-2.5 sm:flex sm:gap-3 shrink-0">
            <Button
              variant={overhauled ? 'secondary' : 'primary'}
              className="h-12 px-4 sm:min-w-48 sm:px-6"
              onClick={handleToggleOverhaul}
            >
              {overhauled ? (
                <>
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  Reset wear
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  Perform Overhaul
                </>
              )}
            </Button>

            <Link to="/book" className="contents">
              <Button
                variant={overhauled ? 'primary' : 'secondary'}
                className="h-12 px-4 sm:min-w-44 sm:px-6"
              >
                Book Service
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
