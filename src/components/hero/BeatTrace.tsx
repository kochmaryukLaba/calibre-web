import { useEffect, useRef, useState } from 'react';

interface BeatTraceProps {
  overhauled: boolean;
  reducedMotion: boolean;
  paused?: boolean;
}

/** The strip of a timegrapher: scattered dots when the beat is off, one straight line when it is right. */
export function BeatTrace({
  overhauled,
  reducedMotion,
  paused = false,
}: BeatTraceProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overhauledRef = useRef(overhauled);
  const [rate, setRate] = useState(overhauled ? 0.6 : -18.4);
  const rateRef = useRef(rate);

  useEffect(() => {
    overhauledRef.current = overhauled;
    const target = overhauled ? 0.6 : -18.4;
    const from = rateRef.current;
    const start = performance.now();
    const duration = reducedMotion ? 0 : 750;
    let rafId = 0;

    const tick = (now: number) => {
      const t = duration ? Math.min(1, (now - start) / duration) : 1;
      rateRef.current = from + (target - from) * (1 - Math.pow(1 - t, 3));
      setRate(rateRef.current);
      if (t < 1) rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [overhauled, reducedMotion]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = 220;
    const h = 32;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.scale(dpr, dpr);

    let offset = 0;
    let timer = 0;

    const draw = () => {
      const clean = overhauledRef.current;

      ctx.clearRect(0, 0, w, h);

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
          const slope = (i / count) * 9;
          const scatterA = Math.sin(phase * 2.3) * 2.2;
          const scatterB = Math.cos(phase * 1.9) * 2.2;
          const yA = h * 0.2 + slope + scatterA;
          const yB = h * 0.2 + slope + 8 + scatterB;

          ctx.fillStyle = i % 2 === 0 ? '#FF7A70' : '#D4AF6A';
          ctx.fillRect(x, yA, 2.4, 2.2);
          ctx.fillStyle = 'rgba(255, 122, 112, 0.75)';
          ctx.fillRect(x, yB, 2.4, 2.2);
        }
      }

      if (!reducedMotion && !paused) {
        // The trace advances once per beat, like the printout of a real timegrapher
        offset += 1;
        timer = window.setTimeout(draw, 125);
      }
    };

    draw();
    return () => {
      window.clearTimeout(timer);
    };
  }, [overhauled, reducedMotion, paused]);

  return (
    <div className="flex items-center gap-4">
      <canvas
        ref={canvasRef}
        className="block h-8 w-[220px] max-w-[60%]"
        aria-hidden="true"
      />
      <span
        className={`whitespace-nowrap font-mono text-xs tabular-nums ${
          overhauled ? 'text-status-ready' : 'text-status-cancelled'
        }`}
      >
        {rate > 0 ? '+' : ''}
        {rate.toFixed(1)} s/day
      </span>
    </div>
  );
}
