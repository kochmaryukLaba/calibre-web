import type { WatchEditionSpec } from './watchEditions.ts';

export type CaseMetal = WatchEditionSpec['caseMetal'];
export type DialTheme = WatchEditionSpec['dialTheme'];
export type BezelTheme = WatchEditionSpec['bezelTheme'];

export const CASE_METALS: Record<
  CaseMetal,
  { mirror: string; brushed: string; trim: string; warm?: boolean }
> = {
  steel: { mirror: '#e4e7ec', brushed: '#c3c8d0', trim: '#d6dae1' },
  platinum: { mirror: '#f1f1ee', brushed: '#d9d9d5', trim: '#ecece8' },
  black: { mirror: '#30343b', brushed: '#262a30', trim: '#8b919b' },
  bronze: { mirror: '#c98f56', brushed: '#ab7644', trim: '#d6a063', warm: true },
  rosegold: { mirror: '#eab79c', brushed: '#d9a184', trim: '#e3ab8c', warm: true },
  yellowgold: { mirror: '#efd08a', brushed: '#dcbd74', trim: '#e6c67e', warm: true },
};

export type DialPattern = 'guilloche' | 'waves' | 'meteorite' | 'aventurine';

interface DialThemeSpec {
  /** Centre, middle and rim */
  colors: readonly [string, string, string];
  /** Dark print on a pale dial */
  light?: boolean;
  pattern?: DialPattern;
  /** Hands and markers when the case metal would be hard to read against the dial */
  hands?: string;
}

export const DIAL_THEMES: Record<DialTheme, DialThemeSpec> = {
  anthracite: { colors: ['#565d6a', '#3a404b', '#1b1f26'] },
  panda: { colors: ['#f4f0e8', '#e3ddd2', '#c5beb0'], light: true },
  salmon: { colors: ['#efb094', '#dc9477', '#a9634b'], light: true, hands: '#343941' },
  stealth: { colors: ['#22252b', '#15171b', '#090a0c'], hands: '#d5d9df' },
  meteorite: { colors: ['#a3a9b1', '#838a94', '#4d535d'], light: true, pattern: 'meteorite', hands: '#23314f' },
  abyss_blue: { colors: ['#275a9a', '#153864', '#091a30'] },
  emerald: { colors: ['#1c7d5e', '#0f5440', '#062a1f'] },
  bronze_fume: { colors: ['#a8713b', '#5d3719', '#1a0e06'], pattern: 'waves' },
  signal_orange: { colors: ['#ff8a2b', '#ee6510', '#ad3c04'], light: true, hands: '#1d2026' },
  polar: { colors: ['#fbfbf9', '#eceeef', '#c3c8cd'], light: true, pattern: 'waves', hands: '#262b33' },
  obsidian: { colors: ['#3d4452', '#242934', '#101319'] },
  champagne: { colors: ['#f3ebd8', '#dfd2b5', '#b9a682'], light: true },
  burgundy: { colors: ['#94283a', '#5f1220', '#25050b'], pattern: 'guilloche' },
  ice_blue: { colors: ['#d3e6f0', '#aecbdb', '#7598ac'], light: true, pattern: 'guilloche', hands: '#1f3c70' },
  night_sky: { colors: ['#1d3a78', '#0f2150', '#050b20'], pattern: 'aventurine' },
};

/** Inner and outer edge of the ceramic ring */
export const BEZEL_THEMES: Record<Exclude<BezelTheme, 'none'>, readonly [string, string]> = {
  black: ['#0b0d11', '#101318'],
  brown_gold: ['#1e140e', '#362318'],
  navy: ['#08172b', '#132e4f'],
  emerald: ['#072a1e', '#104936'],
};

/** Same picture on every visit */
function seededRandom(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

export function drawDialPattern(
  ctx: CanvasRenderingContext2D,
  size: number,
  pattern: DialPattern,
  light: boolean,
): void {
  const c = size / 2;
  const shade = (alpha: number) => `rgba(0,0,0,${alpha})`;
  const shine = (alpha: number) => `rgba(255,255,255,${alpha})`;
  ctx.save();

  if (pattern === 'guilloche') {
    // Rose-engine turning: rings of arcs that cross each other
    ctx.translate(c, c);
    const petals = 48;
    const r = size * 0.2;
    for (let i = 0; i < petals; i++) {
      const a = (i / petals) * Math.PI * 2;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = shade(light ? 0.26 : 0.62);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 1;
      ctx.strokeStyle = shine(light ? 0.7 : 0.26);
      ctx.beginPath();
      ctx.arc(x + 1.5, y + 1.5, r, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (pattern === 'waves') {
    for (let y = 0; y < size + 30; y += 26) {
      for (const [dy, style, width] of [
        [0, shade(light ? 0.13 : 0.36), 5],
        [4, shine(light ? 0.85 : 0.13), 2.5],
      ] as const) {
        ctx.beginPath();
        for (let x = 0; x <= size; x += 8) {
          ctx.lineTo(x, y + dy + Math.sin((x / size) * Math.PI * 11) * 7);
        }
        ctx.strokeStyle = style;
        ctx.lineWidth = width;
        ctx.stroke();
      }
    }
  } else if (pattern === 'meteorite') {
    // Crystal bands of etched iron run in three directions
    const random = seededRandom(41);
    ctx.translate(c, c);
    for (let i = 0; i < 420; i++) {
      ctx.save();
      ctx.rotate((((i % 3) * 60 + 17 + random() * 3) * Math.PI) / 180);
      const w = 60 + random() * 260;
      const h = 3 + random() * 12;
      const x = (random() - 0.5) * size * 1.3;
      const y = (random() - 0.5) * size * 1.3;
      ctx.fillStyle = i % 2 ? shine(0.05 + random() * 0.17) : shade(0.04 + random() * 0.16);
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = shade(0.14);
      ctx.lineWidth = 0.7;
      ctx.strokeRect(x, y, w, h);
      ctx.restore();
    }
  } else {
    // Copper flecks in blue glass
    const random = seededRandom(97);
    for (let i = 0; i < 1500; i++) {
      const big = random() > 0.93;
      ctx.beginPath();
      ctx.arc(
        random() * size,
        random() * size,
        big ? 1.5 + random() * 1.3 : 0.5 + random() * 0.7,
        0,
        Math.PI * 2,
      );
      ctx.fillStyle =
        random() > 0.35
          ? `rgba(255,222,170,${0.3 + random() * 0.7})`
          : `rgba(190,214,255,${0.3 + random() * 0.6})`;
      ctx.fill();
    }
  }
  ctx.restore();
}
