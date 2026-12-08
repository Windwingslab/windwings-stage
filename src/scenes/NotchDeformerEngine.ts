import * as THREE from 'three';
import type { EvaluatedNodeState, DeformerNodeType } from '../graph/types';
import type { LiveSignals } from '../types/signals';
import { portraitDepthEngine } from '../vision/PortraitDepthEngine';

export const MAX_DEFORMER_SLOTS = 4;

export type DeformerTransformSpace = 'local' | 'world';
export type DeformerTimeMode = 'running' | 'timecode';
export type DeformerDisplacementDirection = 'normal' | 'spherical' | 'planar';
export type DeformerFalloffShape =
  | 'sphere'
  | 'cylinder-x'
  | 'cylinder-y'
  | 'cylinder-z'
  | 'plane-x'
  | 'plane-y'
  | 'plane-z';
export type DeformerWeightmapMode =
  | 'none'
  | 'fractal-noise'
  | 'portrait-depth'
  | 'audio-fft';
export type DeformerTargetScope =
  | 'all-models'
  | 'selected-model'
  | 'performer'
  | 'global';

export interface PerformerDeformSnapshot {
  enabled: boolean;
  type: number;
  blend: number;
  spikes: [number, number, number];
  spikiness: number;
  rate: number;
  amount: number;
  maxDisp: number;
  direction: number;
  time: number;
  falloffEnabled: boolean;
  falloffShape: number;
  falloffRange: number;
  falloffInner: number;
  falloffPower: number;
  falloffInvert: boolean;
  pos: [number, number, number];
}

const FFT_BINS = 64;

/**
 * Evaluates Notch 0.9.23 Falloff Curve weight in [0, 1].
 * Matches GPU GLSL `ndEvalFalloffCurve` identically so UI SVG curves
 * and 3D vertex shader attenuation stay 100% locked.
 */
export function evaluateFalloffCurve(
  t: number,
  innerNorm: number,
  power: number,
  invert: boolean
): number {
  const tc = Math.max(0, Math.min(1, t));
  const inner = Math.max(0, Math.min(0.999, innerNorm));
  const p = Math.max(0.05, power);

  let weight: number;
  if (tc <= inner) {
    weight = 1.0;
  } else if (tc >= 1.0) {
    weight = 0.0;
  } else {
    const u = (tc - inner) / Math.max(1e-4, 1.0 - inner);
    const invU = Math.max(0, 1.0 - u);
    weight = invU <= 1e-5 ? 0.0 : Math.pow(invU, p);
  }
  return invert ? 1.0 - weight : weight;
}

function deformerTypeToId(type: string): number {
  switch (type as DeformerNodeType) {
    case 'def-3d-plasma':
      return 0;
    case 'def-turbulence':
      return 1;
    case 'def-curl':
      return 2;
    case 'def-ripple':
      return 3;
    case 'def-twist':
      return 4;
    case 'def-sine':
      return 5;
    case 'def-fft':
      return 6;
    case 'def-quantise':
      return 7;
    default:
      return 0;
  }
}

function directionToId(dir: unknown): number {
  if (dir === 'spherical') return 1;
  if (dir === 'planar') return 2;
  return 0;
}

function falloffShapeToId(shape: unknown): number {
  switch (shape as DeformerFalloffShape) {
    case 'cylinder-x':
      return 1;
    case 'cylinder-y':
      return 2;
    case 'cylinder-z':
      return 3;
    case 'plane-x':
      return 4;
    case 'plane-y':
      return 5;
    case 'plane-z':
      return 6;
    case 'sphere':
    default:
      return 0;
  }
}

function weightmapToId(mode: unknown): number {
  switch (mode as DeformerWeightmapMode) {
    case 'fractal-noise':
      return 1;
    case 'portrait-depth':
      return 2;
    case 'audio-fft':
      return 3;
    case 'none':
    default:
      return 0;
  }
}

function targetScopeToId(scope: unknown): number {
  switch (scope as DeformerTargetScope) {
    case 'selected-model':
      return 1;
    case 'performer':
      return 2;
    case 'global':
      return 3;
    case 'all-models':
    default:
      return 0;
  }
}

function axisToId(axis: unknown): number {
  if (axis === 'x') return 0;
  if (axis === 'z') return 2;
  return 1;
}

function frequencyBandToId(band: unknown): number {
  if (band === 'bass') return 1;
  if (band === 'mid') return 2;
  if (band === 'treble') return 3;
  return 0;
}

function mappingTypeToId(mapping: unknown): number {
  if (mapping === 'planar') return 0;
  if (mapping === 'uv') return 2;
  return 1;
}

const NOTCH_DEFORMER_GLSL_COMMON = /* glsl */ `
uniform int uDefCount;
uniform float uDefTime;
uniform vec4 uDefAudio;
uniform sampler2D uDefFftTex;
uniform sampler2D uDefMaskTex;
uniform float uMeshIsSelected;

uniform vec4 uDefCore[${MAX_DEFORMER_SLOTS}];
uniform vec4 uDefTimeWeight[${MAX_DEFORMER_SLOTS}];
uniform vec3 uDefPos[${MAX_DEFORMER_SLOTS}];
uniform vec3 uDefRotRad[${MAX_DEFORMER_SLOTS}];
uniform vec3 uDefScale[${MAX_DEFORMER_SLOTS}];
uniform vec4 uDefFalloff[${MAX_DEFORMER_SLOTS}];
uniform vec4 uDefFalloffCurve[${MAX_DEFORMER_SLOTS}];
uniform vec4 uDefParamA[${MAX_DEFORMER_SLOTS}];
uniform vec4 uDefParamB[${MAX_DEFORMER_SLOTS}];

vec3 ndSafeNormalize(vec3 v, vec3 fallback) {
  float len = length(v);
  return len > 1e-5 ? (v / len) : fallback;
}

float ndSafePow(float base, float expVal) {
  float b = max(base, 0.0);
  if (b <= 1e-5) return 0.0;
  return pow(b, max(0.05, expVal));
}

mat3 ndRotX(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat3(
    1.0, 0.0, 0.0,
    0.0, c,   s,
    0.0, -s,  c
  );
}

mat3 ndRotY(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat3(
    c,   0.0, -s,
    0.0, 1.0, 0.0,
    s,   0.0, c
  );
}

mat3 ndRotZ(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat3(
    c,   s,   0.0,
    -s,  c,   0.0,
    0.0, 0.0, 1.0
  );
}

// Notch HPB convention: Ry(heading) * Rx(pitch) * Rz(bank)
mat3 ndEulerToMat3(vec3 hpb) {
  return ndRotY(hpb.x) * ndRotX(hpb.y) * ndRotZ(hpb.z);
}

mat3 ndTranspose(mat3 m) {
  return mat3(
    m[0][0], m[1][0], m[2][0],
    m[0][1], m[1][1], m[2][1],
    m[0][2], m[1][2], m[2][2]
  );
}

mat3 ndInverseMat3(mat3 m) {
  float a00 = m[0][0], a01 = m[0][1], a02 = m[0][2];
  float a10 = m[1][0], a11 = m[1][1], a12 = m[1][2];
  float a20 = m[2][0], a21 = m[2][1], a22 = m[2][2];

  float b01 = a22 * a11 - a12 * a21;
  float b11 = -a22 * a10 + a12 * a20;
  float b21 = a21 * a10 - a11 * a20;

  float det = a00 * b01 + a01 * b11 + a02 * b21;
  if (abs(det) < 1e-6) {
    return mat3(1.0);
  }
  float invDet = 1.0 / det;
  return mat3(
    b01 * invDet,
    (-a22 * a01 + a02 * a21) * invDet,
    (a12 * a01 - a02 * a11) * invDet,
    b11 * invDet,
    (a22 * a00 - a02 * a20) * invDet,
    (-a12 * a00 + a02 * a10) * invDet,
    b21 * invDet,
    (-a21 * a00 + a01 * a20) * invDet,
    (a11 * a00 - a01 * a10) * invDet
  );
}

vec3 ndMod289(vec3 x) {
  return x - floor(x * (1.0 / 289.0)) * 289.0;
}

vec4 ndMod289(vec4 x) {
  return x - floor(x * (1.0 / 289.0)) * 289.0;
}

vec4 ndPermute(vec4 x) {
  return ndMod289(((x * 34.0) + 1.0) * x);
}

vec4 ndTaylorInvSqrt(vec4 r) {
  return 1.79284291400159 - 0.85373472095314 * r;
}

// 3D Simplex Noise in [-1, 1]
float ndSnoise3(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);

  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);

  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);

  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;

  i = ndMod289(i);
  vec4 p = ndPermute(
    ndPermute(
      ndPermute(i.z + vec4(0.0, i1.z, i2.z, 1.0)) + i.y + vec4(0.0, i1.y, i2.y, 1.0)
    ) + i.x + vec4(0.0, i1.x, i2.x, 1.0)
  );

  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;

  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);

  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);

  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);

  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));

  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;

  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);

  vec4 norm = ndTaylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x;
  p1 *= norm.y;
  p2 *= norm.z;
  p3 *= norm.w;

  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}

// Fast 9-tap divergence-free 3D Curl vector field
vec3 ndCurl3(vec3 p) {
  const float e = 0.08;
  const float invE = 1.0 / e;
  const vec3 offY = vec3(31.4, 17.2, 47.8);
  const vec3 offZ = vec3(-23.1, 51.7, 11.3);

  float px0 = ndSnoise3(p);
  float py0 = ndSnoise3(p + offY);
  float pz0 = ndSnoise3(p + offZ);

  float dPz_dy = (ndSnoise3(p + offZ + vec3(0.0, e, 0.0)) - pz0) * invE;
  float dPy_dz = (ndSnoise3(p + offY + vec3(0.0, 0.0, e)) - py0) * invE;

  float dPx_dz = (ndSnoise3(p + vec3(0.0, 0.0, e)) - px0) * invE;
  float dPz_dx = (ndSnoise3(p + offZ + vec3(e, 0.0, 0.0)) - pz0) * invE;

  float dPy_dx = (ndSnoise3(p + offY + vec3(e, 0.0, 0.0)) - py0) * invE;
  float dPx_dy = (ndSnoise3(p + vec3(0.0, e, 0.0)) - px0) * invE;

  return vec3(dPz_dy - dPy_dz, dPx_dz - dPz_dx, dPy_dx - dPx_dy) * 0.45;
}

float ndEvalFalloffCurve(float t, float innerNorm, float power, float invertFlag) {
  float tc = clamp(t, 0.0, 1.0);
  float inner = clamp(innerNorm, 0.0, 0.999);
  float w = 1.0;
  if (tc <= inner) {
    w = 1.0;
  } else if (tc >= 1.0) {
    w = 0.0;
  } else {
    float u = (tc - inner) / max(1e-4, 1.0 - inner);
    w = ndSafePow(1.0 - u, power);
  }
  return invertFlag > 0.5 ? (1.0 - w) : w;
}

float ndEvalFalloff(vec3 pDef, vec4 falloff, vec4 curve) {
  if (falloff.x < 0.5) return 1.0;
  float shape = falloff.y;
  float dist = 0.0;
  if (shape < 0.5) {
    dist = length(pDef);
  } else if (shape < 1.5) {
    dist = length(pDef.yz);
  } else if (shape < 2.5) {
    dist = length(pDef.xz);
  } else if (shape < 3.5) {
    dist = length(pDef.xy);
  } else if (shape < 4.5) {
    dist = abs(pDef.x);
  } else if (shape < 5.5) {
    dist = abs(pDef.y);
  } else {
    dist = abs(pDef.z);
  }
  float range = max(0.001, falloff.z);
  float innerNorm = clamp(falloff.w / range, 0.0, 0.999);
  float t = clamp(dist / range, 0.0, 1.0);
  return ndEvalFalloffCurve(t, innerNorm, curve.x, curve.y);
}

float ndEvalWeightmap(vec3 pDef, vec2 uvCoord, float mode) {
  if (mode < 0.5) {
    return 1.0;
  } else if (mode < 1.5) {
    float n1 = ndSnoise3(pDef * 0.85 + vec3(0.0, uDefTime * 0.25, 0.0));
    float n2 = ndSnoise3(pDef * 1.9 - vec3(uDefTime * 0.18, 0.0, 0.0));
    return clamp(0.5 + 0.5 * (n1 * 0.7 + n2 * 0.3), 0.0, 1.0);
  } else if (mode < 2.5) {
    vec4 md = texture2D(uDefMaskTex, clamp(uvCoord, vec2(0.0), vec2(1.0)));
    return clamp(mix(md.r, md.g, 0.65), 0.0, 1.0);
  } else {
    float uBin = clamp(abs(pDef.x) * 0.14 + abs(pDef.y) * 0.09 + 0.04, 0.01, 0.98);
    float fftVal = texture2D(uDefFftTex, vec2(uBin, 0.5)).g;
    return clamp(fftVal * 1.35 + uDefAudio.w * 0.25, 0.05, 1.0);
  }
}

vec3 ndComputeDirection(float dirMode, vec3 pWork, vec3 nWork, vec3 defPos, mat3 defRot) {
  if (dirMode < 0.5) {
    return ndSafeNormalize(nWork, vec3(0.0, 1.0, 0.0));
  } else if (dirMode < 1.5) {
    return ndSafeNormalize(pWork - defPos, ndSafeNormalize(nWork, vec3(0.0, 1.0, 0.0)));
  } else {
    return ndSafeNormalize(defRot * vec3(0.0, 1.0, 0.0), vec3(0.0, 1.0, 0.0));
  }
}

vec3 ndApplyOneDeformer(
  vec3 pLocal,
  vec3 nLocal,
  vec2 uvCoord,
  vec4 core,
  vec4 timeWeight,
  vec3 defPos,
  vec3 defRotRad,
  vec3 defScale,
  vec4 falloff,
  vec4 falloffCurve,
  vec4 paramA,
  vec4 paramB
) {
  float typeId = core.x;
  float blend = clamp(core.y, 0.0, 1.0);
  float spaceMode = core.z;
  float scopeMode = core.w;

  if (blend <= 1e-4) return pLocal;
  // Target Scope: 0=all-models, 1=selected-model, 2=performer-only, 3=global
  if (scopeMode > 0.5 && scopeMode < 1.5 && uMeshIsSelected < 0.5) return pLocal;
  if (scopeMode >= 1.5 && scopeMode < 2.5) return pLocal;

  bool isWorld = spaceMode > 0.5;
  vec3 pWork = isWorld ? (modelMatrix * vec4(pLocal, 1.0)).xyz : pLocal;
  vec3 nWork = isWorld
    ? ndSafeNormalize(mat3(modelMatrix) * nLocal, vec3(0.0, 1.0, 0.0))
    : ndSafeNormalize(nLocal, vec3(0.0, 1.0, 0.0));

  mat3 defRot = ndEulerToMat3(defRotRad);
  mat3 defRotInv = ndTranspose(defRot);
  vec3 safeScale = max(defScale, vec3(0.01));
  vec3 pDef = (defRotInv * (pWork - defPos)) / safeScale;

  float falloffW = ndEvalFalloff(pDef, falloff, falloffCurve);
  float weightW = ndEvalWeightmap(pDef, uvCoord, timeWeight.y);
  float totalW = blend * falloffW * weightW;
  if (totalW <= 1e-4) return pLocal;

  float effTime = timeWeight.x;
  float dirMode = timeWeight.z;
  float maxDisp = max(0.0, timeWeight.w);
  vec3 dispDir = ndComputeDirection(dirMode, pWork, nWork, defPos, defRot);
  vec3 deltaWork = vec3(0.0);

  if (typeId < 0.5) {
    // 0: Notch 0.9.23 3D Plasma Deformer
    vec3 spikes = paramA.xyz;
    float spikiness = paramA.w;
    float dispAmt = paramB.x;
    float animRate = paramB.y;
    float t = effTime * animRate;

    float px = sin(pDef.x * spikes.x + t * 1.15) * cos(pDef.y * spikes.y * 0.5 - t * 0.72);
    float py = sin(pDef.y * spikes.y + t * 0.93 + 1.570796) * cos(pDef.z * spikes.z * 0.5 + t * 0.81);
    float pz = sin(pDef.z * spikes.z - t * 1.07 + 3.141592) * cos(pDef.x * spikes.x * 0.5 + t * 0.64);
    float pCross = sin((pDef.x * spikes.x + pDef.y * spikes.y + pDef.z * spikes.z) * 0.57735 + t * 1.35);

    float raw = clamp((px + py + pz + pCross * 0.55) / 2.75, -1.0, 1.0);
    float sgn = raw >= 0.0 ? 1.0 : -1.0;
    float shaped = sgn * ndSafePow(abs(raw), spikiness);
    float scalar = clamp(shaped * dispAmt, -maxDisp, maxDisp);
    deltaWork = dispDir * (scalar * totalW);
  } else if (typeId < 1.5) {
    // 1: Notch Turbulence Deformer (4-octave fBm)
    float noiseScale = max(0.05, paramA.x);
    float lacunarity = max(1.0, paramA.y);
    float gain = clamp(paramA.z, 0.05, 1.0);
    float dispAmt = paramA.w;
    float animRate = paramB.x;

    float fbm = 0.0;
    float amp = 0.58;
    vec3 np = pDef * noiseScale + vec3(0.0, effTime * animRate * 0.52, effTime * animRate * 0.34);
    for (int o = 0; o < 4; o++) {
      fbm += amp * ndSnoise3(np);
      np = np * lacunarity + vec3(13.7, -7.3, 5.1);
      amp *= gain;
    }
    float scalar = clamp(fbm * dispAmt, -maxDisp, maxDisp);
    deltaWork = dispDir * (scalar * totalW);
  } else if (typeId < 2.5) {
    // 2: Notch Curl Noise Deformer
    float noiseScale = max(0.05, paramA.x);
    float simSpeed = paramA.y;
    float dispAmt = paramA.z;
    vec3 cp = pDef * noiseScale + vec3(effTime * simSpeed * 0.28, effTime * simSpeed * 0.42, -effTime * simSpeed * 0.22);
    vec3 cv = ndCurl3(cp);
    vec3 curlWork = defRot * cv;
    if (dirMode < 0.5) {
      vec3 rawVec = (curlWork * 0.85 + nWork * (cv.y * 0.35)) * dispAmt;
      float rLen = length(rawVec);
      if (rLen > maxDisp && rLen > 1e-5) {
        rawVec *= (maxDisp / rLen);
      }
      deltaWork = rawVec * totalW;
    } else {
      float scalar = clamp(dot(curlWork, dispDir) * dispAmt, -maxDisp, maxDisp);
      deltaWork = dispDir * (scalar * totalW);
    }
  } else if (typeId < 3.5) {
    // 3: Notch Ripple Deformer (radial rings visible across spheres, planes, tori & GLB meshes)
    float dispAmt = paramA.x;
    float rippleSpeed = paramA.y;
    float peakSharp = paramA.z;
    float rippleScale = paramA.w;
    float repeatRate = paramB.x;

    float distR = length(vec3(pDef.xy, pDef.z * 0.25));
    float wave = sin((distR * rippleScale - effTime * rippleSpeed) * repeatRate);
    float sgn = wave >= 0.0 ? 1.0 : -1.0;
    float shaped = sgn * ndSafePow(abs(wave), peakSharp);
    float scalar = clamp(shaped * dispAmt, -maxDisp, maxDisp);
    deltaWork = dispDir * (scalar * totalW);
  } else if (typeId < 4.5) {
    // 4: Notch Twist Deformer
    float twistAmt = paramA.x;
    float axis = paramA.y;
    float clampStart = paramA.z;
    float startDist = paramA.w;
    float clampEnd = paramB.x;
    float endDist = paramB.y;

    float coord = (axis < 0.5) ? pDef.x : ((axis < 1.5) ? pDef.y : pDef.z);
    if (clampStart > 0.5) coord = max(coord, startDist);
    if (clampEnd > 0.5) coord = min(coord, endDist);

    float angle = coord * twistAmt * 0.45 * totalW;
    mat3 twM = (axis < 0.5) ? ndRotX(angle) : ((axis < 1.5) ? ndRotY(angle) : ndRotZ(angle));
    vec3 twistedDef = twM * pDef;
    vec3 twistedWork = defPos + defRot * (twistedDef * safeScale);
    deltaWork = twistedWork - pWork;
  } else if (typeId < 5.5) {
    // 5: Notch Sine Deformer
    float major = paramA.x;
    float minor = paramA.y;
    float dispAmt = paramA.z;
    float noiseAmt = paramA.w;
    float animRate = paramB.x;
    float t = effTime * animRate;

    float wMajor = sin(pDef.x * major + t) * cos((pDef.z + pDef.y * 0.5) * major * 0.75 - t * 0.65);
    float wMinor = sin((pDef.y * minor + pDef.x * minor * 0.5) + t * 1.45);
    float nVal = noiseAmt > 0.001
      ? ndSnoise3(pDef * 1.35 + vec3(0.0, t * 0.5, 0.0)) * noiseAmt
      : 0.0;
    float scalar = clamp((wMajor * 0.65 + wMinor * 0.35 + nVal) * dispAmt, -maxDisp, maxDisp);
    deltaWork = dispDir * (scalar * totalW);
  } else if (typeId < 6.5) {
    // 6: Notch FFT Audio Spectrum Deformer
    float band = paramA.x;
    float spikiness = paramA.y;
    float mapScale = max(0.1, paramA.z);
    float smoothness = clamp(paramA.w, 0.0, 1.0);
    float mapType = paramB.x;
    float dispAmt = paramB.y;
    float noiseAmt = paramB.z;

    float uRaw = 0.0;
    if (mapType < 0.5) {
      uRaw = fract(abs(pDef.x * mapScale * 0.14 + 0.5));
    } else if (mapType < 1.5) {
      vec3 dirP = ndSafeNormalize(pDef, vec3(0.0, 1.0, 0.0));
      float polar = acos(clamp(dirP.y, -1.0, 1.0)) / 3.14159265;
      float azim = (abs(dirP.x) + abs(dirP.z) > 1e-5)
        ? (atan(dirP.z, dirP.x) / 6.2831853 + 0.5)
        : 0.5;
      uRaw = fract(abs(polar * mapScale * 0.65 + azim * 0.35));
    } else {
      uRaw = fract(uvCoord.x * mapScale * 0.5);
    }

    float bandLo = 0.02;
    float bandHi = 0.92;
    if (band > 0.5 && band < 1.5) {
      bandLo = 0.01;
      bandHi = 0.22;
    } else if (band >= 1.5 && band < 2.5) {
      bandLo = 0.22;
      bandHi = 0.58;
    } else if (band >= 2.5) {
      bandLo = 0.58;
      bandHi = 0.95;
    }

    float binU = mix(bandLo, bandHi, clamp(uRaw, 0.0, 1.0));
    vec4 sC = texture2D(uDefFftTex, vec2(binU, 0.5));
    vec4 sL = texture2D(uDefFftTex, vec2(max(0.0, binU - 0.03), 0.5));
    vec4 sR = texture2D(uDefFftTex, vec2(min(1.0, binU + 0.03), 0.5));
    float smoothBin = sC.g * 0.5 + (sL.g + sR.g) * 0.25;
    float fftVal = mix(sC.r, smoothBin, smoothness);
    float shaped = ndSafePow(fftVal, spikiness);
    float nVal = noiseAmt > 0.001
      ? ndSnoise3(pDef * mapScale + vec3(0.0, effTime * 0.7, 0.0)) * noiseAmt * 0.45
      : 0.0;
    float scalar = clamp((shaped + nVal) * dispAmt, -maxDisp, maxDisp);
    deltaWork = dispDir * (scalar * totalW);
  } else {
    // 7: Notch Quantise Deformer
    float qAmount = clamp(paramA.x, 0.0, 1.0);
    float resolution = max(1.0, paramA.y);
    float stepSize = 4.0 / resolution;
    vec3 snapped = floor(pDef / stepSize + 0.5) * stepSize;
    vec3 quantWork = defPos + defRot * (snapped * safeScale);
    deltaWork = (quantWork - pWork) * (qAmount * totalW);
  }

  vec3 deltaLocal = isWorld ? (ndInverseMat3(mat3(modelMatrix)) * deltaWork) : deltaWork;
  return pLocal + deltaLocal;
}

vec3 ndApplyAllDeformers(vec3 posIn, vec3 normIn, vec2 uvCoord) {
  vec3 p = posIn;
  for (int i = 0; i < ${MAX_DEFORMER_SLOTS}; i++) {
    if (i >= uDefCount) break;
    p = ndApplyOneDeformer(
      p,
      normIn,
      uvCoord,
      uDefCore[i],
      uDefTimeWeight[i],
      uDefPos[i],
      uDefRotRad[i],
      uDefScale[i],
      uDefFalloff[i],
      uDefFalloffCurve[i],
      uDefParamA[i],
      uDefParamB[i]
    );
  }
  return p;
}
`;

const NOTCH_DEFORMER_GLSL_NORMAL = /* glsl */ `
vec3 ndDeformedPos = position;
if (uDefCount > 0) {
  vec3 ndN = ndSafeNormalize(objectNormal, vec3(0.0, 1.0, 0.0));
  ndDeformedPos = ndApplyAllDeformers(position, ndN, uv);
  vec3 ndUp = abs(ndN.y) < 0.92 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 ndT1 = ndSafeNormalize(cross(ndUp, ndN), vec3(1.0, 0.0, 0.0));
  vec3 ndT2 = cross(ndN, ndT1);
  float ndEps = 0.035;
  vec3 ndPos1 = ndApplyAllDeformers(position + ndT1 * ndEps, ndN, uv);
  vec3 ndPos2 = ndApplyAllDeformers(position + ndT2 * ndEps, ndN, uv);
  vec3 ndCross = cross(ndPos1 - ndDeformedPos, ndPos2 - ndDeformedPos);
  float ndLen = length(ndCross);
  if (ndLen > 1e-6) {
    objectNormal = ndCross / ndLen;
  }
}
`;

const NOTCH_DEFORMER_GLSL_VERTEX = /* glsl */ `
if (uDefCount > 0) {
  transformed = ndDeformedPos;
}
`;

interface PatchedMaterialEntry {
  mat: THREE.MeshStandardMaterial;
  getActorId: () => string;
  isSelectedUniform: { value: number };
  onDispose: () => void;
}

/**
 * Helper geometry builders for the #FF5900 3D Falloff Wireframe Visualizer.
 */
function buildSphereWireframeGeometry(segments = 48): THREE.BufferGeometry {
  const positions: number[] = [];
  const step = (Math.PI * 2) / segments;
  for (let i = 0; i < segments; i++) {
    const a0 = i * step;
    const a1 = (i + 1) * step;
    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);
    // XY circle
    positions.push(c0, s0, 0, c1, s1, 0);
    // XZ circle
    positions.push(c0, 0, s0, c1, 0, s1);
    // YZ circle
    positions.push(0, c0, s0, 0, c1, s1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return geo;
}

function buildCylinderWireframeGeometry(segments = 40, struts = 8): THREE.BufferGeometry {
  const positions: number[] = [];
  const halfH = 1.0;
  const step = (Math.PI * 2) / segments;
  for (let i = 0; i < segments; i++) {
    const a0 = i * step;
    const a1 = (i + 1) * step;
    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);
    // Top ring, middle ring, bottom ring (axis along Y, unit radius in XZ)
    positions.push(c0, halfH, s0, c1, halfH, s1);
    positions.push(c0, 0, s0, c1, 0, s1);
    positions.push(c0, -halfH, s0, c1, -halfH, s1);
  }
  for (let i = 0; i < struts; i++) {
    const a = (i / struts) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    positions.push(c, -halfH, s, c, halfH, s);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return geo;
}

function buildPlanePairWireframeGeometry(gridDivs = 4): THREE.BufferGeometry {
  const positions: number[] = [];
  const halfExtent = 1.0;
  const offsets = [-1.0, 1.0];
  for (const y of offsets) {
    for (let i = 0; i <= gridDivs; i++) {
      const t = -halfExtent + (2 * halfExtent * i) / gridDivs;
      // Lines along X
      positions.push(-halfExtent, y, t, halfExtent, y, t);
      // Lines along Z
      positions.push(t, y, -halfExtent, t, y, halfExtent);
    }
  }
  // 4 vertical corner connectors between -1 and +1 slabs
  positions.push(-halfExtent, -1, -halfExtent, -halfExtent, 1, -halfExtent);
  positions.push(halfExtent, -1, -halfExtent, halfExtent, 1, -halfExtent);
  positions.push(-halfExtent, -1, halfExtent, -halfExtent, 1, halfExtent);
  positions.push(halfExtent, -1, halfExtent, halfExtent, 1, halfExtent);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return geo;
}

function buildCrosshairGeometry(size = 0.35): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [
        -size, 0, 0, size, 0, 0,
        0, -size, 0, 0, size, 0,
        0, 0, -size, 0, 0, size,
      ],
      3
    )
  );
  return geo;
}

/**
 * GPU Vertex-Shader Notch 0.9.23 Deformer Engine.
 * - Injects all 8 Notch 0.9.23 deformers directly into Three.js MeshStandardMaterial
 *   vertex shaders (with 2-tangent finite-difference normal recomputation for PBR specular reflections).
 * - Supports stacking up to 4 concurrent deformers, Transform Space (Local/World),
 *   HPB 3D rotation, all 7 Falloff shapes + Curve Power + Invert, Weightmaps,
 *   Target Scopes, live 64-bin FFT DataTexture, and a #FF5900 3D Falloff Wireframe Gizmo.
 */
export class NotchDeformerEngine {
  private patchedEntries = new Set<PatchedMaterialEntry>();
  private patchedMatSet = new WeakSet<THREE.MeshStandardMaterial>();

  private fftData = new Uint8Array(FFT_BINS * 4);
  private fftSmooth = new Float32Array(FFT_BINS);
  private fftTexture: THREE.DataTexture;

  private sharedUniforms: {
    uDefCount: { value: number };
    uDefTime: { value: number };
    uDefAudio: { value: THREE.Vector4 };
    uDefFftTex: { value: THREE.DataTexture };
    uDefMaskTex: { value: THREE.Texture };
    uDefCore: { value: THREE.Vector4[] };
    uDefTimeWeight: { value: THREE.Vector4[] };
    uDefPos: { value: THREE.Vector3[] };
    uDefRotRad: { value: THREE.Vector3[] };
    uDefScale: { value: THREE.Vector3[] };
    uDefFalloff: { value: THREE.Vector4[] };
    uDefFalloffCurve: { value: THREE.Vector4[] };
    uDefParamA: { value: THREE.Vector4[] };
    uDefParamB: { value: THREE.Vector4[] };
  };

  private performerSnapshot: PerformerDeformSnapshot = {
    enabled: false,
    type: 0,
    blend: 1,
    spikes: [4, 4, 4],
    spikiness: 1.6,
    rate: 1.0,
    amount: 0.72,
    maxDisp: 2.0,
    direction: 0,
    time: 0,
    falloffEnabled: false,
    falloffShape: 0,
    falloffRange: 4.5,
    falloffInner: 1.2,
    falloffPower: 1.5,
    falloffInvert: false,
    pos: [0, 0, 0],
  };

  // 3D Falloff Wireframe Visualizer (#FF5900 outer + #FFB085 inner)
  private falloffRoot: THREE.Group;
  private falloffOrientGroup: THREE.Group;
  private falloffOuterMat: THREE.LineBasicMaterial;
  private falloffInnerMat: THREE.LineBasicMaterial;
  private sphereOuter: THREE.LineSegments;
  private sphereInner: THREE.LineSegments;
  private cylOuter: THREE.LineSegments;
  private cylInner: THREE.LineSegments;
  private planeOuter: THREE.LineSegments;
  private planeInner: THREE.LineSegments;
  private crosshairLines: THREE.LineSegments;
  private attachedScene: THREE.Scene | null = null;

  constructor() {
    for (let i = 0; i < FFT_BINS; i++) {
      this.fftData[i * 4 + 3] = 255;
    }

    this.fftTexture = new THREE.DataTexture(
      this.fftData,
      FFT_BINS,
      1,
      THREE.RGBAFormat,
      THREE.UnsignedByteType
    );
    this.fftTexture.minFilter = THREE.LinearFilter;
    this.fftTexture.magFilter = THREE.LinearFilter;
    this.fftTexture.wrapS = THREE.ClampToEdgeWrapping;
    this.fftTexture.wrapT = THREE.ClampToEdgeWrapping;
    this.fftTexture.generateMipmaps = false;
    this.fftTexture.needsUpdate = true;

    const makeVec4Arr = () =>
      Array.from({ length: MAX_DEFORMER_SLOTS }, () => new THREE.Vector4(0, 0, 0, 0));
    const makeVec3Arr = (v = 0) =>
      Array.from({ length: MAX_DEFORMER_SLOTS }, () => new THREE.Vector3(v, v, v));

    this.sharedUniforms = {
      uDefCount: { value: 0 },
      uDefTime: { value: 0 },
      uDefAudio: { value: new THREE.Vector4(0, 0, 0, 0) },
      uDefFftTex: { value: this.fftTexture },
      uDefMaskTex: { value: portraitDepthEngine.maskDepthTex },
      uDefCore: { value: makeVec4Arr() },
      uDefTimeWeight: { value: makeVec4Arr() },
      uDefPos: { value: makeVec3Arr(0) },
      uDefRotRad: { value: makeVec3Arr(0) },
      uDefScale: { value: makeVec3Arr(1) },
      uDefFalloff: { value: makeVec4Arr() },
      uDefFalloffCurve: { value: makeVec4Arr() },
      uDefParamA: { value: makeVec4Arr() },
      uDefParamB: { value: makeVec4Arr() },
    };

    // Build reusable 3D Falloff Wireframe Visualizer
    this.falloffRoot = new THREE.Group();
    this.falloffRoot.name = 'notch-falloff-gizmo';
    this.falloffRoot.visible = false;
    this.falloffRoot.rotation.order = 'YXZ';

    this.falloffOrientGroup = new THREE.Group();
    this.falloffRoot.add(this.falloffOrientGroup);

    this.falloffOuterMat = new THREE.LineBasicMaterial({
      color: '#FF5900',
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    this.falloffInnerMat = new THREE.LineBasicMaterial({
      color: '#FFB085',
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });

    const sphereGeo = buildSphereWireframeGeometry(48);
    this.sphereOuter = new THREE.LineSegments(sphereGeo, this.falloffOuterMat);
    this.sphereInner = new THREE.LineSegments(sphereGeo, this.falloffInnerMat);
    this.sphereOuter.renderOrder = 998;
    this.sphereInner.renderOrder = 998;

    const cylGeo = buildCylinderWireframeGeometry(40, 8);
    this.cylOuter = new THREE.LineSegments(cylGeo, this.falloffOuterMat);
    this.cylInner = new THREE.LineSegments(cylGeo, this.falloffInnerMat);
    this.cylOuter.renderOrder = 998;
    this.cylInner.renderOrder = 998;

    const planeGeo = buildPlanePairWireframeGeometry(4);
    this.planeOuter = new THREE.LineSegments(planeGeo, this.falloffOuterMat);
    this.planeInner = new THREE.LineSegments(planeGeo, this.falloffInnerMat);
    this.planeOuter.renderOrder = 998;
    this.planeInner.renderOrder = 998;

    const crossGeo = buildCrosshairGeometry(0.35);
    this.crosshairLines = new THREE.LineSegments(crossGeo, this.falloffOuterMat);
    this.crosshairLines.renderOrder = 999;

    this.falloffOrientGroup.add(
      this.sphereOuter,
      this.sphereInner,
      this.cylOuter,
      this.cylInner,
      this.planeOuter,
      this.planeInner
    );
    this.falloffRoot.add(this.crosshairLines);
  }

  /**
   * Patches any Three.js MeshStandardMaterial (built-in primitives & imported .glb/.gltf)
   * with the GPU Notch 0.9.23 vertex deformer pipeline and finite-difference PBR normals.
   */
  public patchMaterial(mat: THREE.MeshStandardMaterial, getActorId: () => string): void {
    if (this.patchedMatSet.has(mat)) return;
    this.patchedMatSet.add(mat);

    const isSelectedUniform = { value: 0.0 };
    const prevOnBeforeCompile = mat.onBeforeCompile;

    mat.customProgramCacheKey = () => 'windwings-notch-deformer-v1';

    mat.onBeforeCompile = (shader, renderer) => {
      if (prevOnBeforeCompile) {
        prevOnBeforeCompile.call(mat, shader, renderer);
      }

      shader.uniforms.uDefCount = this.sharedUniforms.uDefCount;
      shader.uniforms.uDefTime = this.sharedUniforms.uDefTime;
      shader.uniforms.uDefAudio = this.sharedUniforms.uDefAudio;
      shader.uniforms.uDefFftTex = this.sharedUniforms.uDefFftTex;
      shader.uniforms.uDefMaskTex = this.sharedUniforms.uDefMaskTex;
      shader.uniforms.uMeshIsSelected = isSelectedUniform;
      shader.uniforms.uDefCore = this.sharedUniforms.uDefCore;
      shader.uniforms.uDefTimeWeight = this.sharedUniforms.uDefTimeWeight;
      shader.uniforms.uDefPos = this.sharedUniforms.uDefPos;
      shader.uniforms.uDefRotRad = this.sharedUniforms.uDefRotRad;
      shader.uniforms.uDefScale = this.sharedUniforms.uDefScale;
      shader.uniforms.uDefFalloff = this.sharedUniforms.uDefFalloff;
      shader.uniforms.uDefFalloffCurve = this.sharedUniforms.uDefFalloffCurve;
      shader.uniforms.uDefParamA = this.sharedUniforms.uDefParamA;
      shader.uniforms.uDefParamB = this.sharedUniforms.uDefParamB;

      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${NOTCH_DEFORMER_GLSL_COMMON}`)
        .replace(
          '#include <beginnormal_vertex>',
          `#include <beginnormal_vertex>\n${NOTCH_DEFORMER_GLSL_NORMAL}`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>\n${NOTCH_DEFORMER_GLSL_VERTEX}`
        );
    };

    const entry: PatchedMaterialEntry = {
      mat,
      getActorId,
      isSelectedUniform,
      onDispose: () => {
        mat.removeEventListener('dispose', entry.onDispose);
        this.patchedEntries.delete(entry);
      },
    };
    mat.addEventListener('dispose', entry.onDispose);
    this.patchedEntries.add(entry);
    mat.needsUpdate = true;
  }

  /**
   * Synchronizes up to 4 active Notch deformers into GPU shared uniforms,
   * updates per-material selection state, refreshes live FFT texture when needed,
   * populates performer snapshot, and updates the #FF5900 3D Falloff wireframe gizmo.
   */
  public update(
    deformers: EvaluatedNodeState[],
    signals: LiveSignals,
    selectedActorId: string | null,
    scene: THREE.Scene
  ): void {
    this.sharedUniforms.uDefTime.value = signals.time;
    this.sharedUniforms.uDefAudio.value.set(
      signals.bass,
      signals.mid,
      signals.treble,
      signals.energy
    );
    this.sharedUniforms.uDefMaskTex.value = portraitDepthEngine.maskDepthTex;

    // Update per-material selection flags so `selected-model` scope targets cleanly
    for (const entry of this.patchedEntries) {
      entry.isSelectedUniform.value =
        selectedActorId !== null && entry.getActorId() === selectedActorId ? 1.0 : 0.0;
    }

    let needsFftUpload = false;
    let slotCount = 0;
    let foundPerformer = false;
    let gizmoDeformer: EvaluatedNodeState | null = null;

    for (let idx = 0; idx < deformers.length; idx++) {
      const defState = deformers[idx];
      const v = defState.values;
      const typeId = deformerTypeToId(defState.node.type);
      const scopeId = targetScopeToId(v.targetScope);
      const weightId = weightmapToId(v.weightmapMode);
      const timeMode = String(v.timeMode ?? 'running');
      const effTime =
        timeMode === 'timecode' ? Math.floor(signals.time * 30) / 30 : signals.time;

      if (typeId === 6 || weightId === 3) {
        needsFftUpload = true;
      }

      if (!gizmoDeformer && Boolean(v.falloffEnabled) && Boolean(v.showFalloffGizmo ?? true)) {
        gizmoDeformer = defState;
      }

      // First deformer targeting performer or global feeds PerformerMotionScene
      if (!foundPerformer && (scopeId === 2 || scopeId === 3)) {
        foundPerformer = true;
        const ps = this.performerSnapshot;
        ps.enabled = true;
        ps.type = typeId;
        ps.blend = Number(v.blendAmount ?? 1.0);
        if (typeId === 0) {
          ps.spikes[0] = Number(v.numSpikesX ?? 4);
          ps.spikes[1] = Number(v.numSpikesY ?? 4);
          ps.spikes[2] = Number(v.numSpikesZ ?? 4);
        } else if (typeId === 5) {
          ps.spikes[0] = Number(v.sineScaleMajor ?? 2.0);
          ps.spikes[1] = Number(v.sineScaleMinor ?? 1.2);
          ps.spikes[2] = 1.0;
        } else if (typeId === 3) {
          ps.spikes[0] = Number(v.rippleScale ?? 2.4);
          ps.spikes[1] = Number(v.rippleRepeatRate ?? 1.5);
          ps.spikes[2] = 1.0;
        } else if (typeId === 7) {
          const res = Number(v.resolution ?? 6);
          ps.spikes[0] = res;
          ps.spikes[1] = res;
          ps.spikes[2] = res;
        } else {
          ps.spikes[0] = Number(v.noiseScale ?? v.scale ?? 1.2);
          ps.spikes[1] = Number(v.lacunarity ?? v.smoothness ?? 2.0);
          ps.spikes[2] = Number(v.gain ?? 0.5);
        }
        ps.spikiness = Number(v.spikiness ?? v.ripplePeakSharpness ?? 1.6);
        ps.rate = Number(v.animationRate ?? v.simulationSpeed ?? v.rippleSpeed ?? 1.0);
        ps.amount = Number(v.displacementAmount ?? v.amount ?? 0.72);
        ps.maxDisp = Number(v.maxDisplacement ?? 2.0);
        ps.direction = directionToId(v.displacementDirection);
        ps.time = effTime;
        ps.falloffEnabled = Boolean(v.falloffEnabled ?? false);
        ps.falloffShape = falloffShapeToId(v.falloffShape);
        ps.falloffRange = Number(v.falloffRange ?? 4.5);
        ps.falloffInner = Number(v.falloffInnerRange ?? 1.2);
        ps.falloffPower = Number(v.falloffCurvePower ?? 1.5);
        ps.falloffInvert = Boolean(v.invertFalloff ?? false);
        ps.pos[0] = Number(v.posX ?? 0);
        ps.pos[1] = Number(v.posY ?? 0);
        ps.pos[2] = Number(v.posZ ?? 0);
      }

      // Skip performer-only deformers for 3D PBR model slots
      if (scopeId === 2) continue;
      if (slotCount >= MAX_DEFORMER_SLOTS) continue;

      const s = slotCount++;
      const spaceId = v.transformSpace === 'world' ? 1 : 0;

      this.sharedUniforms.uDefCore.value[s].set(
        typeId,
        Number(v.blendAmount ?? 1.0),
        spaceId,
        scopeId
      );
      this.sharedUniforms.uDefTimeWeight.value[s].set(
        effTime,
        weightId,
        directionToId(v.displacementDirection),
        Number(v.maxDisplacement ?? 2.0)
      );
      this.sharedUniforms.uDefPos.value[s].set(
        Number(v.posX ?? 0),
        Number(v.posY ?? 0),
        Number(v.posZ ?? 0)
      );
      this.sharedUniforms.uDefRotRad.value[s].set(
        THREE.MathUtils.degToRad(Number(v.rotHeading ?? 0)),
        THREE.MathUtils.degToRad(Number(v.rotPitch ?? 0)),
        THREE.MathUtils.degToRad(Number(v.rotBank ?? 0))
      );
      this.sharedUniforms.uDefScale.value[s].set(
        Math.max(0.05, Number(v.scaleX ?? 1)),
        Math.max(0.05, Number(v.scaleY ?? 1)),
        Math.max(0.05, Number(v.scaleZ ?? 1))
      );
      this.sharedUniforms.uDefFalloff.value[s].set(
        v.falloffEnabled ? 1 : 0,
        falloffShapeToId(v.falloffShape),
        Math.max(0.05, Number(v.falloffRange ?? 4.5)),
        Math.max(0, Number(v.falloffInnerRange ?? 1.2))
      );
      this.sharedUniforms.uDefFalloffCurve.value[s].set(
        Math.max(0.05, Number(v.falloffCurvePower ?? 1.5)),
        v.invertFalloff ? 1 : 0,
        0,
        0
      );

      const pA = this.sharedUniforms.uDefParamA.value[s];
      const pB = this.sharedUniforms.uDefParamB.value[s];

      switch (typeId) {
        case 0: // def-3d-plasma
          pA.set(
            Number(v.numSpikesX ?? 4),
            Number(v.numSpikesY ?? 4),
            Number(v.numSpikesZ ?? 4),
            Number(v.spikiness ?? 1.6)
          );
          pB.set(
            Number(v.displacementAmount ?? 0.72),
            Number(v.animationRate ?? 1.0),
            0,
            0
          );
          break;
        case 1: // def-turbulence
          pA.set(
            Number(v.noiseScale ?? 1.2),
            Number(v.lacunarity ?? 2.0),
            Number(v.gain ?? 0.5),
            Number(v.displacementAmount ?? 0.65)
          );
          pB.set(Number(v.animationRate ?? 0.85), 0, 0, 0);
          break;
        case 2: // def-curl
          pA.set(
            Number(v.noiseScale ?? 1.0),
            Number(v.simulationSpeed ?? 0.8),
            Number(v.displacementAmount ?? 0.6),
            0
          );
          pB.set(0, 0, 0, 0);
          break;
        case 3: // def-ripple
          pA.set(
            Number(v.displacementAmount ?? 0.55),
            Number(v.rippleSpeed ?? 2.2),
            Number(v.ripplePeakSharpness ?? 1.4),
            Number(v.rippleScale ?? 2.4)
          );
          pB.set(Number(v.rippleRepeatRate ?? 1.5), 0, 0, 0);
          break;
        case 4: // def-twist
          pA.set(
            Number(v.displacementAmount ?? 1.4),
            axisToId(v.axis),
            v.clampStart ? 1 : 0,
            Number(v.startDistance ?? -2.5)
          );
          pB.set(v.clampEnd ? 1 : 0, Number(v.endDistance ?? 2.5), 0, 0);
          break;
        case 5: // def-sine
          pA.set(
            Number(v.sineScaleMajor ?? 2.0),
            Number(v.sineScaleMinor ?? 1.2),
            Number(v.displacementAmount ?? 0.6),
            Number(v.noiseAmount ?? 0.15)
          );
          pB.set(Number(v.animationRate ?? 1.2), 0, 0, 0);
          break;
        case 6: // def-fft
          pA.set(
            frequencyBandToId(v.frequencyBand),
            Number(v.spikiness ?? 1.4),
            Number(v.scale ?? 1.8),
            Number(v.smoothness ?? 0.35)
          );
          pB.set(
            mappingTypeToId(v.mappingType),
            Number(v.displacementAmount ?? 0.85),
            Number(v.noiseAmount ?? 0.1),
            0
          );
          break;
        case 7: // def-quantise
        default:
          pA.set(Number(v.amount ?? 0.85), Number(v.resolution ?? 6), 0, 0);
          pB.set(0, 0, 0, 0);
          break;
      }
    }

    this.sharedUniforms.uDefCount.value = slotCount;
    if (!foundPerformer) {
      this.performerSnapshot.enabled = false;
    }

    if (needsFftUpload) {
      this.uploadFftSpectrum(signals);
    }

    this.updateFalloffGizmo(gizmoDeformer, scene);
  }

  private uploadFftSpectrum(signals: LiveSignals): void {
    const src = signals.frequencyData;
    const srcLen = src.length;
    if (srcLen === 0) return;

    const stride = srcLen / FFT_BINS;
    for (let i = 0; i < FFT_BINS; i++) {
      const start = Math.floor(i * stride);
      const end = Math.max(start + 1, Math.floor((i + 1) * stride));
      let sum = 0;
      for (let j = start; j < end && j < srcLen; j++) {
        sum += src[j];
      }
      const raw = sum / (end - start) / 255;
      const prev = this.fftSmooth[i];
      const next = prev * 0.72 + raw * 0.28;
      this.fftSmooth[i] = next;

      const o = i * 4;
      this.fftData[o] = Math.min(255, Math.round(raw * 255));
      this.fftData[o + 1] = Math.min(255, Math.round(next * 255));
      this.fftData[o + 2] = Math.min(255, Math.round(Math.max(raw, next) * 255));
      this.fftData[o + 3] = 255;
    }
    this.fftTexture.needsUpdate = true;
  }

  private updateFalloffGizmo(deformer: EvaluatedNodeState | null, scene: THREE.Scene): void {
    if (!deformer) {
      this.falloffRoot.visible = false;
      return;
    }

    if (this.attachedScene !== scene) {
      if (this.attachedScene) {
        this.attachedScene.remove(this.falloffRoot);
      }
      scene.add(this.falloffRoot);
      this.attachedScene = scene;
    }

    const v = deformer.values;
    const shape = String(v.falloffShape ?? 'sphere') as DeformerFalloffShape;
    const range = Math.max(0.05, Number(v.falloffRange ?? 4.5));
    const inner = Math.max(0, Math.min(range * 0.99, Number(v.falloffInnerRange ?? 1.2)));
    const showInner = inner > 0.02;

    this.falloffRoot.visible = true;
    this.falloffRoot.position.set(
      Number(v.posX ?? 0),
      Number(v.posY ?? 0),
      Number(v.posZ ?? 0)
    );
    this.falloffRoot.rotation.set(
      THREE.MathUtils.degToRad(Number(v.rotPitch ?? 0)),
      THREE.MathUtils.degToRad(Number(v.rotHeading ?? 0)),
      THREE.MathUtils.degToRad(Number(v.rotBank ?? 0))
    );
    this.falloffRoot.scale.set(
      Math.max(0.05, Number(v.scaleX ?? 1)),
      Math.max(0.05, Number(v.scaleY ?? 1)),
      Math.max(0.05, Number(v.scaleZ ?? 1))
    );

    // Reset shape visibility & sub-orientation
    this.sphereOuter.visible = false;
    this.sphereInner.visible = false;
    this.cylOuter.visible = false;
    this.cylInner.visible = false;
    this.planeOuter.visible = false;
    this.planeInner.visible = false;
    this.falloffOrientGroup.rotation.set(0, 0, 0);

    if (shape === 'sphere') {
      this.sphereOuter.visible = true;
      this.sphereOuter.scale.setScalar(range);
      this.sphereInner.visible = showInner;
      if (showInner) this.sphereInner.scale.setScalar(inner);
    } else if (shape === 'cylinder-x' || shape === 'cylinder-y' || shape === 'cylinder-z') {
      const halfLength = Math.max(3.5, range * 1.15);
      if (shape === 'cylinder-x') {
        this.falloffOrientGroup.rotation.z = Math.PI * 0.5;
      } else if (shape === 'cylinder-z') {
        this.falloffOrientGroup.rotation.x = Math.PI * 0.5;
      }
      this.cylOuter.visible = true;
      this.cylOuter.scale.set(range, halfLength, range);
      this.cylInner.visible = showInner;
      if (showInner) this.cylInner.scale.set(inner, halfLength, inner);
    } else {
      // plane-x / plane-y / plane-z
      const slabExtent = Math.max(4.0, range * 1.2);
      if (shape === 'plane-x') {
        this.falloffOrientGroup.rotation.z = Math.PI * 0.5;
      } else if (shape === 'plane-z') {
        this.falloffOrientGroup.rotation.x = Math.PI * 0.5;
      }
      this.planeOuter.visible = true;
      this.planeOuter.scale.set(slabExtent, range, slabExtent);
      this.planeInner.visible = showInner;
      if (showInner) this.planeInner.scale.set(slabExtent, inner, slabExtent);
    }
  }

  public getPerformerDeformParams(): PerformerDeformSnapshot {
    return this.performerSnapshot;
  }

  public dispose(scene?: THREE.Scene): void {
    const targetScene = scene ?? this.attachedScene;
    if (targetScene && this.falloffRoot.parent === targetScene) {
      targetScene.remove(this.falloffRoot);
    }
    this.attachedScene = null;

    this.sphereOuter.geometry.dispose();
    this.cylOuter.geometry.dispose();
    this.planeOuter.geometry.dispose();
    this.crosshairLines.geometry.dispose();
    this.falloffOuterMat.dispose();
    this.falloffInnerMat.dispose();
    this.fftTexture.dispose();

    for (const entry of this.patchedEntries) {
      entry.mat.removeEventListener('dispose', entry.onDispose);
    }
    this.patchedEntries.clear();
  }
}
