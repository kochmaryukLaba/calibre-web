import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  Layers,
  RotateCcw,
  RotateCw,
  Compass,
  Grid2x2,
  Box,
} from 'lucide-react';
import {
  loadWatchRig,
  createLuxuryStudioEnvironment,
  setupWatchStudioLights,
  type WatchRig,
} from './watchModelLoader.ts';
import type { WatchEditionId } from './watchEditions.ts';
import { detectWebGL } from './detectWebGL.ts';
import { WatchSchematic2D } from './WatchSchematic2D.tsx';
import type { WatchClassId, ZoneId } from '../../domain/types.ts';

const ZONE_NAMES: Record<ZoneId, string> = {
  crystal: 'Sapphire Crystal',
  bezel: 'Bezel & Crown',
  dial: 'Dial & Hands',
  movement: 'Mechanical Movement',
  case_bracelet: 'Case & Bracelet',
};

const ZONE_CAMERA_HINTS: Record<ZoneId, { rotY: number; rotX: number }> = {
  crystal: { rotY: 0.62, rotX: -0.22 },
  bezel: { rotY: 0.52, rotX: -0.15 },
  dial: { rotY: 0.28, rotX: -0.12 },
  movement: { rotY: -0.68, rotX: -0.18 },
  case_bracelet: { rotY: -0.58, rotX: 0.14 },
};

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

interface WatchViewer3DProps {
  watchClass: WatchClassId;
  editionId?: WatchEditionId;
  selectedZones: readonly ZoneId[];
  focusedZone?: ZoneId | null;
  exploded: boolean;
  onToggleExploded: () => void;
  onToggleZone: (zoneId: ZoneId) => void;
  onHoverZone?: (zoneId: ZoneId | null) => void;
  className?: string;
}

export function WatchViewer3D({
  watchClass,
  editionId,
  selectedZones,
  focusedZone = null,
  exploded,
  onToggleExploded,
  onToggleZone,
  onHoverZone,
  className = '',
}: WatchViewer3DProps) {
  const [webglAvailable] = useState<boolean>(() => detectWebGL());
  const [viewMode, setViewMode] = useState<'3d' | '2d'>(() =>
    detectWebGL() ? '3d' : '2d',
  );
  const [hoveredZone, setHoveredZone] = useState<ZoneId | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const wakeRef = useRef<() => void>(() => {});
  const rigRef = useRef<WatchRig | null>(null);
  const originalEmissiveRef = useRef<
    Map<THREE.MeshStandardMaterial, { color: THREE.Color; intensity: number }>
  >(new Map());
  const selectedRef = useRef<Set<ZoneId>>(new Set(selectedZones));
  const hoveredRef = useRef<ZoneId | null>(null);
  const explodedRef = useRef<boolean>(exploded);
  const onToggleZoneRef = useRef(onToggleZone);
  const onHoverZoneRef = useRef(onHoverZone);

  // Rotation target refs so corner buttons & focusedZone can steer smoothly
  const rotTargetRef = useRef({ y: -0.26, x: -0.14 });
  const rotCurrentRef = useRef({ y: -0.26, x: -0.14 });
  const explodeProgressRef = useRef(exploded ? 1 : 0);
  const explodeAnimRef = useRef<{
    from: number;
    to: number;
    startMs: number;
  } | null>(null);

  useEffect(() => {
    selectedRef.current = new Set(selectedZones);
    wakeRef.current();
  }, [selectedZones]);

  useEffect(() => {
    onToggleZoneRef.current = onToggleZone;
  }, [onToggleZone]);

  useEffect(() => {
    onHoverZoneRef.current = onHoverZone;
  }, [onHoverZone]);

  useEffect(() => {
    const prev = explodedRef.current;
    explodedRef.current = exploded;
    if (prev !== exploded) {
      const reduced =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reduced) {
        explodeProgressRef.current = exploded ? 1 : 0;
        explodeAnimRef.current = null;
      } else {
        explodeAnimRef.current = {
          from: explodeProgressRef.current,
          to: exploded ? 1 : 0,
          startMs: performance.now(),
        };
      }
      // Gently angle the watch into a crisp 3/4 view when exploding so all 5 layers separate cleanly
      if (exploded) {
        rotTargetRef.current = { y: -0.78, x: -0.18 };
      } else {
        rotTargetRef.current = { y: -0.24, x: -0.14 };
      }
      wakeRef.current();
    }
  }, [exploded]);

  useEffect(() => {
    if (!focusedZone) return;
    const hint = ZONE_CAMERA_HINTS[focusedZone];
    if (hint) {
      rotTargetRef.current = { y: hint.rotY, x: hint.rotX };
      wakeRef.current();
    }
  }, [focusedZone]);

  useEffect(() => {
    if (viewMode !== '3d' || !webglAvailable) return;
    const container = containerRef.current;
    if (!container) return;

    const reducedMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      34,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.1,
      50,
    );
    camera.position.set(0, 0.1, 8.6);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      queueMicrotask(() => setViewMode('2d'));
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.02;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'pan-y';

    const envMap = createLuxuryStudioEnvironment(renderer);
    scene.environment = envMap;

    setupWatchStudioLights(scene, renderer);
    sceneRef.current = scene;
    cameraRef.current = camera;
    rendererRef.current = renderer;

    const brassHighlight = new THREE.Color('#D4AF6A');

    // Raycaster & pointer drag state
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let isDragging = false;
    let movedDuringDrag = false;
    let pointerStartX = 0;
    let pointerStartY = 0;
    let dragStartRotY = 0;
    let dragStartRotX = 0;

    const getHitZone = (clientX: number, clientY: number): ZoneId | null => {
      const activeRig = rigRef.current;
      if (!activeRig) return null;
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return null;
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(activeRig.root.children, true);
      for (const hit of hits) {
        const zid = hit.object.userData.zoneId as ZoneId | undefined;
        if (zid) return zid;
      }
      return null;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      isDragging = true;
      movedDuringDrag = false;
      pointerStartX = e.clientX;
      pointerStartY = e.clientY;
      dragStartRotY = rotTargetRef.current.y;
      dragStartRotX = rotTargetRef.current.x;
      renderer.domElement.setPointerCapture(e.pointerId);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (isDragging) {
        const dx = e.clientX - pointerStartX;
        const dy = e.clientY - pointerStartY;
        if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
          movedDuringDrag = true;
        }
        rotTargetRef.current.y = dragStartRotY + dx * 0.0085;
        rotTargetRef.current.x = Math.max(
          -0.75,
          Math.min(0.75, dragStartRotX + dy * 0.006),
        );
        renderer.domElement.style.cursor = 'grabbing';
        wake();
        return;
      }

      if (e.pointerType === 'mouse') {
        const hit = getHitZone(e.clientX, e.clientY);
        if (hit !== hoveredRef.current) {
          hoveredRef.current = hit;
          wake();
          setHoveredZone(hit);
          onHoverZoneRef.current?.(hit);
        }
        renderer.domElement.style.cursor = hit ? 'pointer' : 'grab';
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!isDragging) return;
      isDragging = false;
      if (renderer.domElement.hasPointerCapture(e.pointerId)) {
        renderer.domElement.releasePointerCapture(e.pointerId);
      }
      renderer.domElement.style.cursor = hoveredRef.current ? 'pointer' : 'grab';

      if (!movedDuringDrag) {
        const hit = getHitZone(e.clientX, e.clientY);
        if (hit) {
          onToggleZoneRef.current(hit);
        }
      }
    };

    const onPointerLeave = () => {
      if (!isDragging && hoveredRef.current !== null) {
        hoveredRef.current = null;
        wake();
        setHoveredZone(null);
        onHoverZoneRef.current?.(null);
      }
    };

    const domEl = renderer.domElement;
    domEl.addEventListener('pointerdown', onPointerDown);
    domEl.addEventListener('pointermove', onPointerMove);
    domEl.addEventListener('pointerup', onPointerUp);
    domEl.addEventListener('pointercancel', onPointerUp);
    domEl.addEventListener('pointerleave', onPointerLeave);

    const resizeObserver = new ResizeObserver(() => {
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      wake();
    });
    resizeObserver.observe(container);

    let rafId = 0;
    let beatTimer = 0;
    let activeUntil = 0;
    let visible = true;
    const startTime = performance.now();

    const animate = (now: number) => {
      rafId = 0;
      const elapsedSec = (now - startTime) / 1000;
      const live = Math.max(0, Math.min(1, (activeUntil - now) / 900));

      // Exploded view 450ms cubic ease-out transition
      const anim = explodeAnimRef.current;
      if (anim) {
        const t = Math.min(1, (now - anim.startMs) / 450);
        explodeProgressRef.current =
          anim.from + (anim.to - anim.from) * easeOutCubic(t);
        if (t >= 1) {
          explodeAnimRef.current = null;
        }
      }

      const p = explodeProgressRef.current;
      const activeRig = rigRef.current;
      const originalEmissive = originalEmissiveRef.current;
      if (activeRig) {
        (Object.keys(activeRig.layers) as ZoneId[]).forEach((zoneId) => {
          const z0 = activeRig.assembledZ[zoneId];
          const z1 = activeRig.explodedZ[zoneId];
          activeRig.layers[zoneId].position.z = z0 + (z1 - z0) * p;
        });

        // Smooth camera/rig rotation damping
        const damp = reducedMotion ? 1 : 0.1;
        rotCurrentRef.current.y +=
          (rotTargetRef.current.y - rotCurrentRef.current.y) * damp;
        rotCurrentRef.current.x +=
          (rotTargetRef.current.x - rotCurrentRef.current.x) * damp;

        activeRig.root.rotation.y = rotCurrentRef.current.y;
        activeRig.root.rotation.x = rotCurrentRef.current.x;

        // Adjust camera distance slightly when exploded so all 5 layers stay comfortably framed
        const targetCamZ = 8.6 + p * 1.15;
        camera.position.z += (targetCamZ - camera.position.z) * damp;

        // Live mechanical movement animation (respects prefers-reduced-motion)
        if (!reducedMotion) {
          // 4 Hz (28,800 vph) smooth balance wheel oscillation
          activeRig.animated.balanceWheel.rotation.z =
            Math.sin(elapsedSec * 25.13) * 0.55 * live;
          activeRig.animated.escapeWheel.rotation.z = -elapsedSec * 0.9;
          activeRig.animated.centerGear.rotation.z = elapsedSec * 0.35;
          activeRig.animated.secondsHand.rotation.z =
            -elapsedSec * ((Math.PI * 2) / 60);
        }

        // Warm brass highlight for selected / hovered zones (zero scene.traverse!)
        const selected = selectedRef.current;
        const hovered = hoveredRef.current;
        (Object.keys(activeRig.zoneMaterials) as ZoneId[]).forEach((zoneId) => {
          const isSelected = selected.has(zoneId);
          const isHovered = hovered === zoneId;
          for (const m of activeRig.zoneMaterials[zoneId]) {
            const orig = originalEmissive.get(m);
            if (!orig) continue;
            if (isSelected) {
              m.emissive.copy(brassHighlight);
              m.emissiveIntensity = 0.11;
            } else if (isHovered) {
              m.emissive.copy(brassHighlight);
              m.emissiveIntensity = 0.05;
            } else {
              m.emissive.copy(orig.color);
              m.emissiveIntensity = orig.intensity;
            }
          }
        });
      }

      renderer.render(scene, camera);

      const settling =
        explodeAnimRef.current !== null ||
        Math.abs(rotTargetRef.current.y - rotCurrentRef.current.y) > 1e-3 ||
        Math.abs(rotTargetRef.current.x - rotCurrentRef.current.x) > 1e-3 ||
        Math.abs(8.6 + p * 1.15 - camera.position.z) > 1e-3;
      if (settling || (!reducedMotion && now < activeUntil)) {
        requestFrame();
      } else if (!reducedMotion && activeRig) {
        // At rest: one frame per beat is enough for the seconds hand
        beatTimer = window.setTimeout(requestFrame, 125);
      }
    };

    function requestFrame() {
      window.clearTimeout(beatTimer);
      if (!rafId && visible) rafId = window.requestAnimationFrame(animate);
    }

    function wake() {
      activeUntil = performance.now() + 5000;
      requestFrame();
    }
    wakeRef.current = wake;

    const visibility = new IntersectionObserver((entries) => {
      visible = entries[0]?.isIntersecting ?? false;
      if (visible) requestFrame();
      else window.clearTimeout(beatTimer);
    });
    visibility.observe(container);
    wake();

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(beatTimer);
      visibility.disconnect();
      resizeObserver.disconnect();
      wakeRef.current = () => {};
      domEl.removeEventListener('pointerdown', onPointerDown);
      domEl.removeEventListener('pointermove', onPointerMove);
      domEl.removeEventListener('pointerup', onPointerUp);
      domEl.removeEventListener('pointercancel', onPointerUp);
      domEl.removeEventListener('pointerleave', onPointerLeave);
      if (rigRef.current) {
        scene.remove(rigRef.current.root);
        rigRef.current.dispose();
        rigRef.current = null;
      }
      originalEmissiveRef.current.clear();
      sceneRef.current = null;
      cameraRef.current = null;
      rendererRef.current = null;
      envMap.dispose();
      renderer.dispose();
    };
  }, [viewMode, webglAvailable]);

  // Swap watch rig seamlessly inside the persistent WebGL scene (zero context recreation or blank flash)
  useEffect(() => {
    if (viewMode !== '3d' || !webglAvailable) return;
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    const renderer = rendererRef.current;
    if (!scene || !camera || !renderer) return;
    let cancelled = false;

    void loadWatchRig(watchClass, editionId, renderer)
      .then(async (loaded) => {
        if (!cancelled) {
          await renderer.compileAsync(loaded.root, camera, scene);
        }
        if (cancelled) {
          loaded.dispose();
          return;
        }
        const prev = rigRef.current;
        if (prev) {
          scene.remove(prev.root);
          prev.dispose();
        }
        const emissiveMap = new Map<
          THREE.MeshStandardMaterial,
          { color: THREE.Color; intensity: number }
        >();
        loaded.root.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            const mats = Array.isArray(obj.material)
              ? obj.material
              : [obj.material];
            for (const m of mats) {
              if (
                m instanceof THREE.MeshStandardMaterial &&
                !emissiveMap.has(m)
              ) {
                emissiveMap.set(m, {
                  color: m.emissive.clone(),
                  intensity: m.emissiveIntensity,
                });
              }
            }
          }
        });
        // Preserve current rotation & explode offset immediately on swap
        loaded.root.rotation.y = rotCurrentRef.current.y;
        loaded.root.rotation.x = rotCurrentRef.current.x;
        const p = explodeProgressRef.current;
        (Object.keys(loaded.layers) as ZoneId[]).forEach((zoneId) => {
          loaded.layers[zoneId].position.z =
            loaded.assembledZ[zoneId] +
            (loaded.explodedZ[zoneId] - loaded.assembledZ[zoneId]) * p;
        });

        originalEmissiveRef.current = emissiveMap;
        rigRef.current = loaded;
        scene.add(loaded.root);
        wakeRef.current();
      })
      .catch(() => {
        if (!cancelled) setViewMode('2d');
      });

    return () => {
      cancelled = true;
    };
  }, [watchClass, editionId, viewMode, webglAvailable]);

  const nudgeRotation = (deltaY: number) => {
    rotTargetRef.current.y += deltaY;
    wakeRef.current();
  };

  const resetCamera = () => {
    rotTargetRef.current = exploded
      ? { y: -0.78, x: -0.18 }
      : { y: -0.24, x: -0.14 };
    wakeRef.current();
  };

  return (
    <div className={`relative overflow-hidden rounded-[12px] bg-bg ${className}`}>
      {/* Subtle radial watchmaker bench lamp glow behind the watch */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 45%, rgba(212, 175, 106, 0.09) 0%, rgba(11, 12, 14, 0) 68%)',
        }}
        aria-hidden="true"
      />

      {/* Minimal floating controls (no heavy boxed toolbar) */}
      <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex items-center justify-between gap-2">
        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleExploded}
            aria-pressed={exploded}
            className={`inline-flex items-center gap-1.5 rounded-[6px] border px-3 py-1.5 text-xs font-medium backdrop-blur-md transition-colors cursor-pointer ${
              exploded
                ? 'border-brass bg-brass text-bg'
                : 'border-brass/45 bg-bg/65 text-brass hover:bg-brass hover:text-bg'
            }`}
          >
            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            {exploded ? 'Assemble case' : 'Explode case'}
          </button>

          {hoveredZone && (
            <span className="hidden sm:inline-flex items-center rounded-[6px] border border-white/[0.08] bg-bg/70 px-2.5 py-1 font-mono text-[11px] text-brass backdrop-blur-md">
              {ZONE_NAMES[hoveredZone]}
            </span>
          )}
        </div>

        <div className="pointer-events-auto flex items-center gap-1">
          {viewMode === '3d' && (
            <>
              <button
                type="button"
                onClick={() => nudgeRotation(-0.45)}
                aria-label="Rotate watch left"
                title="Rotate left"
                className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] border border-white/[0.08] bg-bg/65 text-muted backdrop-blur-md hover:border-brass/50 hover:text-text cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => nudgeRotation(0.45)}
                aria-label="Rotate watch right"
                title="Rotate right"
                className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] border border-white/[0.08] bg-bg/65 text-muted backdrop-blur-md hover:border-brass/50 hover:text-text cursor-pointer"
              >
                <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={resetCamera}
                aria-label="Reset camera angle"
                title="Reset view"
                className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] border border-white/[0.08] bg-bg/65 text-muted backdrop-blur-md hover:border-brass/50 hover:text-text cursor-pointer"
              >
                <Compass className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </>
          )}

          {webglAvailable && (
            <button
              type="button"
              onClick={() => setViewMode((m) => (m === '3d' ? '2d' : '3d'))}
              className="ml-1 inline-flex h-7 items-center gap-1 rounded-[6px] border border-white/[0.08] bg-bg/65 px-2 font-mono text-[11px] text-muted backdrop-blur-md hover:border-brass/50 hover:text-text cursor-pointer"
              title={
                viewMode === '3d'
                  ? 'Switch to 2D technical schematic'
                  : 'Switch to 3D interactive calibre'
              }
            >
              {viewMode === '3d' ? (
                <>
                  <Grid2x2 className="h-3 w-3" aria-hidden="true" />
                  <span>2D</span>
                </>
              ) : (
                <>
                  <Box className="h-3 w-3" aria-hidden="true" />
                  <span>3D</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Viewport */}
      {viewMode === '3d' && webglAvailable ? (
        <div className="relative h-[380px] sm:h-[490px] w-full">
          <div ref={containerRef} className="h-full w-full" />
          <div className="pointer-events-none absolute bottom-2.5 left-3 right-3 flex items-center justify-between text-[11px] text-muted/85">
            <span className="rounded-[4px] bg-bg/90 px-1.5 py-0.5 font-mono">
              Drag to turn · Tap a part
            </span>
            <span className="hidden sm:inline font-mono text-brass/90">
              {selectedZones.length > 0
                ? `${selectedZones.length} ${selectedZones.length === 1 ? 'part' : 'parts'} selected`
                : '5 parts'}
            </span>
          </div>
        </div>
      ) : (
        <div className="pt-12 p-3">
          <WatchSchematic2D
            watchClass={watchClass}
            selectedZones={selectedZones}
            activeZone={focusedZone}
            onToggleZone={onToggleZone}
          />
        </div>
      )}
    </div>
  );
}
