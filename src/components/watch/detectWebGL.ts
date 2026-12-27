let cached: { available: boolean; software: boolean } | null = null;

/** Probed once per session: a throwaway WebGL context is slow to create. */
function probe(): { available: boolean; software: boolean } {
  if (cached !== null) return cached;
  if (typeof window === 'undefined') return { available: false, software: false };
  cached = { available: false, software: false };
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (gl) {
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
      cached = {
        available: true,
        software: /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name),
      };
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    // No WebGL: the 2D drawing is shown instead
  }
  return cached;
}

export function detectWebGL(): boolean {
  return probe().available;
}

/**
 * True when the processor draws instead of a graphics card: remote desktops,
 * virtual machines, browsers with acceleration switched off. The watch is then
 * drawn smaller and only when something changes, so the page stays responsive.
 */
export function isSoftwareWebGL(): boolean {
  return probe().software;
}

/** Share of the usual sharpness when the processor draws */
export const SOFTWARE_PIXEL_RATIO = 0.5;
