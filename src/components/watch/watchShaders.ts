import * as THREE from 'three';

/** Uniforms shared by every material of one watch, so wear and polish stay in sync. */
export interface WatchUniforms {
  uWear: { value: number };
  uWaveX: { value: number };
  uGlow: { value: number };
  uMetalWear: { value: THREE.Texture | null };
  uCrack: { value: THREE.Texture | null };
  uHair: { value: THREE.Texture | null };
  uCrystalR: { value: number };
  /** Undoes mesh quantization: xyz = offset, w = scale, from raw positions to watch units */
  uDequant: { value: THREE.Vector4 };
  uScene: { value: THREE.Texture | null };
  uSceneSize: { value: THREE.Vector2 };
}

export function createWatchUniforms(): WatchUniforms {
  return {
    uWear: { value: 0 },
    uWaveX: { value: -10 },
    uGlow: { value: 0 },
    uMetalWear: { value: null },
    uCrack: { value: null },
    uHair: { value: null },
    uCrystalR: { value: 1.2 },
    uDequant: { value: new THREE.Vector4(0, 0, 0, 1) },
    uScene: { value: null },
    uSceneSize: { value: new THREE.Vector2(1, 1) },
  };
}

/** Which way the finishing lines run; decides how highlights stretch. */
export type Finish = 'plain' | 'grain' | 'circular' | 'sunray' | 'sunray_subdials';

const VERTEX_PARS = /* glsl */ `
attribute vec2 uv1;
uniform vec4 uDequant;
varying float vBakedAo;
varying vec3 vWatchPos;
varying vec3 vWatchNormal;
`;

const VERTEX_MAIN = /* glsl */ `
#include <begin_vertex>
vBakedAo = uv1.x > 0.001 ? uv1.x : 1.0;
vWatchPos = position * uDequant.w + uDequant.xyz;
vWatchNormal = normal;
`;

const FRAGMENT_PARS = /* glsl */ `
uniform float uWear;
uniform float uWaveX;
uniform float uGlow;
uniform sampler2D uMetalWear;
uniform sampler2D uCrack;
uniform float uCrystalR;
uniform mat3 normalMatrix;
varying float vBakedAo;
varying vec3 vWatchPos;
varying vec3 vWatchNormal;
`;

const FINISH_TANGENT: Record<Finish, string> = {
  plain: '',
  // Straight graining along the bracelet: highlights stretch across it
  grain: `vec3 wT = cross(vec3(0.0, 1.0, 0.0), vWatchNormal) + vec3(1e-4, 0.0, 0.0);`,
  circular: `vec3 wT = vec3(vWatchPos.xy, 0.0) + vec3(1e-4, 0.0, 0.0);`,
  sunray: `vec3 wT = vec3(-vWatchPos.y, vWatchPos.x, 0.0) + vec3(1e-4, 0.0, 0.0);`,
  sunray_subdials: `
    vec2 wSub = vec2(abs(vWatchPos.x) - 0.456, vWatchPos.y - 0.019);
    vec3 wT = dot(wSub, wSub) < 0.0525
      ? vec3(wSub.x * sign(vWatchPos.x), wSub.y, 0.0)
      : vec3(-vWatchPos.y, vWatchPos.x, 0.0);
    wT.x += 1e-4;`,
};

/**
 * Adds baked occlusion, directional finishing, physical dents and the polish wave.
 * Damage bends the surface normal, so it reacts to light instead of being painted on.
 */
export function finishMaterial<T extends THREE.MeshPhysicalMaterial>(
  mat: T,
  uniforms: WatchUniforms,
  finish: Finish,
  options: { wear?: number; underCrystal?: boolean } = {},
): T {
  const wear = options.wear ?? 0;
  const underCrystal = options.underCrystal ?? false;

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader =
      VERTEX_PARS +
      shader.vertexShader.replace('#include <begin_vertex>', VERTEX_MAIN);

    shader.fragmentShader =
      FRAGMENT_PARS +
      shader.fragmentShader
        .replace(
          '#include <roughnessmap_fragment>',
          /* glsl */ `#include <roughnessmap_fragment>
          float wWorn = uWear * smoothstep(uWaveX - 0.12, uWaveX + 0.12, vWatchPos.x);
          vec3 wSlope = vec3(0.0);
          ${
            wear > 0
              ? /* glsl */ `
          {
            vec3 wA = abs(vWatchNormal);
            vec3 wDx = dFdx(vWatchPos), wDy = dFdy(vWatchPos);
            vec3 wX = vec3(1.0, 0.0, 0.0), wY = vec3(0.0, 1.0, 0.0);
            if (wA.x > wA.z && wA.x > wA.y) { wX = vec3(0.0, 1.0, 0.0); wY = vec3(0.0, 0.0, 1.0); }
            else if (wA.y > wA.z) { wY = vec3(0.0, 0.0, 1.0); }
            const float wScale = 0.58;
            vec2 wUv = vec2(dot(vWatchPos, wX), dot(vWatchPos, wY)) * wScale;
            vec3 wTex = textureGrad(uMetalWear, wUv,
              vec2(dot(wDx, wX), dot(wDx, wY)) * wScale,
              vec2(dot(wDy, wX), dot(wDy, wY)) * wScale).rgb;
            wSlope = (wX * (wTex.r - 0.5) + wY * (wTex.g - 0.5)) * 2.0;
            wSlope *= wWorn * float(${wear.toFixed(2)});
            roughnessFactor = clamp(roughnessFactor + wWorn * wTex.b * float(${(wear * 0.34).toFixed(3)}), 0.04, 1.0);
            // Dried oil and dust settle where the case is occluded
            float wGrime = wWorn * (1.0 - smoothstep(0.25, 0.92, vBakedAo));
            diffuseColor.rgb *= mix(vec3(1.0), vec3(0.42, 0.36, 0.29), wGrime);
          }`
              : ''
          }`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          /* glsl */ `#include <normal_fragment_maps>
          normal = normalize(normal + normalMatrix * wSlope);`,
        )
        .replace(
          '#include <lights_physical_fragment>',
          /* glsl */ `#include <lights_physical_fragment>
          ${
            finish === 'plain'
              ? ''
              : /* glsl */ `
          {
            ${FINISH_TANGENT[finish]}
            vec3 wTv = normalMatrix * wT;
            wTv = normalize(wTv - normal * dot(normal, wTv));
            material.anisotropyT = wTv;
            material.anisotropyB = normalize(cross(normal, wTv));
          }`
          }`,
        )
        .replace(
          '#include <aomap_fragment>',
          /* glsl */ `#include <aomap_fragment>
          // The dial is a few long triangles, too coarse for per-vertex occlusion
          float wAo = ${
            finish.startsWith('sunray')
              ? '1.0 - 0.55 * smoothstep(0.80, 0.99, length(vWatchPos.xy) / uCrystalR)'
              : 'vBakedAo'
          };
          reflectedLight.indirectDiffuse *= wAo;
          reflectedLight.indirectSpecular *= mix(0.12, 1.0, smoothstep(0.05, 0.94, wAo));`,
        )
        .replace(
          '#include <opaque_fragment>',
          /* glsl */ `
          ${
            underCrystal
              ? /* glsl */ `
          // The crack above blocks a little of the bench light
          vec2 wCuv = (vWatchPos.xy + vec2(0.018, 0.026)) / (2.0 * uCrystalR) + 0.5;
          outgoingLight *= 1.0 - 0.42 * wWorn * texture2D(uCrack, wCuv).b;`
              : ''
          }
          float wBand = (vWatchPos.x - uWaveX) / 0.13;
          outgoingLight += vec3(1.0, 0.74, 0.36) * exp(-wBand * wBand) * uGlow * 0.55;
          #include <opaque_fragment>`,
        );
  };
  mat.customProgramCacheKey = () =>
    `watch-${finish}-${wear.toFixed(2)}-${underCrystal ? 1 : 0}`;
  return mat;
}

/**
 * Sapphire. What lies behind is read back from the frame already drawn, so chips and
 * fracture planes really bend the hands and dial, without a second scene pass.
 */
export function createSapphireMaterial(
  uniforms: WatchUniforms,
): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({
    color: '#000000',
    metalness: 0,
    roughness: 0.035,
    ior: 1.77,
    envMapIntensity: 0.62,
    transparent: true,
    blending: THREE.NoBlending,
    depthWrite: false,
  });

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader =
      `uniform vec4 uDequant;\nvarying vec3 vWatchPos;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vWatchPos = position * uDequant.w + uDequant.xyz;`,
      );

    shader.fragmentShader =
      /* glsl */ `
      uniform float uWear;
      uniform float uWaveX;
      uniform float uGlow;
      uniform sampler2D uCrack;
      uniform sampler2D uHair;
      uniform sampler2D uScene;
      uniform vec2 uSceneSize;
      uniform float uCrystalR;
      uniform mat3 normalMatrix;
      varying vec3 vWatchPos;
      ` +
      shader.fragmentShader
        .replace(
          '#include <normal_fragment_maps>',
          /* glsl */ `#include <normal_fragment_maps>
          float cWorn = uWear * smoothstep(uWaveX - 0.12, uWaveX + 0.12, vWatchPos.x);
          vec2 cUv = vWatchPos.xy / (2.0 * uCrystalR) + 0.5;
          vec3 cCrack = texture2D(uCrack, cUv).rgb;
          vec3 cHair = texture2D(uHair, cUv).rgb;
          vec2 cSlope = (cCrack.rg - 0.5) * 2.0;
          cSlope *= step(0.012, dot(cSlope, cSlope)) * cWorn;
          float cPlane = cCrack.b * cWorn;
          vec3 cSmooth = normal;
          vec3 cTilt = normalMatrix * vec3(cSlope, 0.0);
          normal = normalize(normal + cTilt * 0.55);`,
        )
        .replace(
          '#include <opaque_fragment>',
          /* glsl */ `
          vec3 cView = normalize(vViewPosition);
          float cFres = pow(1.0 - clamp(dot(cSmooth, cView), 0.0, 1.0), 3.0);
          // Fresh coating leaves only a faint blue-violet reflection; a worn one is neutral
          outgoingLight *= mix(mix(vec3(0.085, 0.095, 0.135), vec3(0.42, 0.45, 0.52), cFres), vec3(0.6), cWorn * 0.7);
          #ifdef USE_ENVMAP
          if (cPlane > 0.004) {
            // Fracture planes are tiny internal mirrors, bright or dark by viewing angle
            vec3 cN1 = normalize(cSmooth + cTilt * 1.5);
            vec3 cN2 = normalize(cSmooth - cTilt * 0.9);
            outgoingLight += cPlane * (getIBLRadiance(cView, cN1, 0.16) * 0.62
              + getIBLRadiance(cView, cN2, 0.3) * 0.28 + vec3(0.03));
          }
          #endif
          {
            // Hairlines flash only when they lie across the light
            vec2 cD = cHair.rg * 2.0 - 1.0;
            float cA = 0.5 * atan(cD.y, cD.x);
            vec3 cT = normalize(normalMatrix * vec3(cos(cA), sin(cA), 0.0));
            vec3 cH1 = normalize(normalize(vec3(0.46, 0.62, 0.64)) + cView);
            vec3 cH2 = normalize(normalize(vec3(-0.66, 0.36, 0.66)) + cView);
            float cG = pow(1.0 - abs(dot(cT, cH1)), 26.0) + 0.6 * pow(1.0 - abs(dot(cT, cH2)), 26.0);
            outgoingLight += vec3(0.95, 0.97, 1.0) * cHair.b * cWorn * (0.035 + 0.42 * cG);
            outgoingLight += vec3(0.011, 0.010, 0.009) * cWorn;
          }
          float cBand = (vWatchPos.x - uWaveX) / 0.10;
          outgoingLight += vec3(1.0, 0.76, 0.40) * exp(-cBand * cBand) * uGlow * 0.4;
          #include <opaque_fragment>`,
        )
        .replace(
          '#include <dithering_fragment>',
          /* glsl */ `#include <dithering_fragment>
          vec2 cAt = gl_FragCoord.xy / uSceneSize;
          vec2 cBend = cTilt.xy * vec2(uSceneSize.y / uSceneSize.x, 1.0) * 0.030;
          vec4 cBehind = texture2D(uScene, cAt + cBend);
          if (cPlane > 0.004) {
            cBehind.r = texture2D(uScene, cAt + cBend * 1.12).r;
            cBehind.b = texture2D(uScene, cAt + cBend * 0.88).b;
          }
          cBehind.rgb *= 1.0 - 0.62 * cPlane;
          gl_FragColor = vec4(1.0 - (1.0 - cBehind.rgb) * (1.0 - clamp(gl_FragColor.rgb, 0.0, 1.0)),
            max(cBehind.a, max(gl_FragColor.r, max(gl_FragColor.g, gl_FragColor.b))));`,
        );
  };
  mat.customProgramCacheKey = () => 'watch-sapphire';
  return mat;
}

const frameCopies = new WeakMap<THREE.WebGLRenderer, THREE.FramebufferTexture>();
const bufferSize = new THREE.Vector2();

/** Copies the frame drawn so far; called right before the crystal is drawn. */
export function captureSceneBehind(
  renderer: THREE.WebGLRenderer,
  uniforms: WatchUniforms,
): void {
  renderer.getDrawingBufferSize(bufferSize);
  let copy = frameCopies.get(renderer);
  if (
    !copy ||
    copy.image.width !== bufferSize.x ||
    copy.image.height !== bufferSize.y
  ) {
    copy?.dispose();
    copy = new THREE.FramebufferTexture(bufferSize.x, bufferSize.y);
    copy.minFilter = THREE.LinearFilter;
    copy.magFilter = THREE.LinearFilter;
    frameCopies.set(renderer, copy);
  }
  renderer.copyFramebufferToTexture(copy);
  uniforms.uScene.value = copy;
  uniforms.uSceneSize.value.copy(bufferSize);
}
