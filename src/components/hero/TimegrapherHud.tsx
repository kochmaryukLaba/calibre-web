import { useEffect, useRef, useState } from 'react';

interface TimegrapherHudProps {
  overhauled: boolean;
  reducedMotion: boolean;
  paused?: boolean;
}

export function TimegrapherHud({
  overhauled,
  reducedMotion,
  paused = false,
}: TimegrapherHudProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overhauledRef = useRef(overhauled);
  const [telemetry, setTelemetry] = useState(() => ({
    rate: overhauled ? 0.6 : -18.4,
    amp: overhauled ? 296 : 232,
    beat: overhauled ? 0.1 : 1.8,
  }));
  const telemetryRef = useRef(telemetry);

  useEffect(() => {
    overhauledRef.current = overhauled;
    const target = overhauled
      ? { rate: 0.6, amp: 296, beat: 0.1 }
      : { rate: -18.4, amp: 232, beat: 1.8 };

    if (reducedMotion) {
      telemetryRef.current = target;
      const id = window.requestAnimationFrame(() => setTelemetry(target));
      return () => window.cancelAnimationFrame(id);
    }

    const from = { ...telemetryRef.current };
    const start = performance.now();
    const duration = 750;
    let rafId = 0;

    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const e = 1 - Math.pow(1 - t, 3);
      const next = {
        rate: from.rate + (target.rate - from.rate) * e,
        amp: Math.round(from.amp + (target.amp - from.amp) * e),
        beat: from.beat + (target.beat - from.beat) * e,
      };
      telemetryRef.current = next;
      setTelemetry(next);
      if (t < 1) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [overhauled, reducedMotion]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = 232;
    const h = 58;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.scale(dpr, dpr);

    let offset = 0;
    let rafId = 0;

    const draw = () => {
      const clean = overhauledRef.current;

      ctx.clearRect(0, 0, w, h);

      // Subtle oscilloscope grid
      ctx.strokeStyle = 'rgba(40, 44, 52, 0.75)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, h / 2);
      ctx.lineTo(w, h / 2);
      for (let x = 32; x < w; x += 32) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
      }
      ctx.stroke();

      // Beat trace dots (Witschi Chronoscope style)
      const count = 46;
      const stepX = w / count;

      for (let i = 0; i < count; i++) {
        const x = i * stepX + 3;
        const phase = i + offset;

        if (clean) {
          // Razor-straight regulated line (+0.6 s/day, 0.1 ms beat error)
          const drift = (i / count) * -1.4;
          const jitter = Math.sin(phase * 1.7) * 0.45;
          const y = h / 2 + drift + jitter;
          ctx.fillStyle = '#6FCF97';
          ctx.fillRect(x, y - 1, 2.5, 2.2);
        } else {
          // Diverging downward dual trace (-18.4 s/day, 1.8 ms beat error)
          const slope = (i / count) * 16;
          const scatterA = Math.sin(phase * 2.3) * 2.6;
          const scatterB = Math.cos(phase * 1.9) * 2.8;
          const yA = h * 0.28 + slope + scatterA;
          const yB = h * 0.28 + slope + 11 + scatterB;

          ctx.fillStyle = i % 2 === 0 ? '#FF7A70' : '#D4AF6A';
          ctx.fillRect(x, yA, 2.4, 2.2);
          ctx.fillStyle = 'rgba(255, 122, 112, 0.75)';
          ctx.fillRect(x, yB, 2.4, 2.2);
        }
      }

      if (!reducedMotion && !paused) {
        offset += 0.22;
        rafId = window.requestAnimationFrame(draw);
      }
    };

    draw();
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [overhauled, reducedMotion, paused]);

  return (
    <div
      className="rounded-[12px] border border-white/[0.07] bg-bg/55 p-3 backdrop-blur-md shadow-[0_8px_32px_rgba(0,0,0,0.45)]"
      aria-live="polite"
    >
      <div className="flex items-center justify-between gap-4 font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
        <span>Timegrapher · 28,800 vph</span>
        <span
          className={
            overhauled ? 'text-status-ready' : 'text-status-cancelled'
          }
        >
          {overhauled ? 'COSC PASS' : 'OFF-BEAT'}
        </span>
      </div>

      <canvas
        ref={canvasRef}
        className="mt-2 block h-[58px] w-[232px]"
        aria-hidden="true"
      />

      <div className="mt-2 flex items-center justify-between gap-3 border-t border-line/70 pt-2 font-mono text-[11px] tabular-nums">
        <span
          className={
            overhauled
              ? 'font-medium text-status-ready'
              : 'font-medium text-status-cancelled'
          }
        >
          {telemetry.rate > 0 ? `+${telemetry.rate.toFixed(1)}` : telemetry.rate.toFixed(1)} s/day
        </span>
        <span className="text-text">{telemetry.amp}°</span>
        <span className="text-muted">{telemetry.beat.toFixed(1)} ms</span>
      </div>
    </div>
  );
}
