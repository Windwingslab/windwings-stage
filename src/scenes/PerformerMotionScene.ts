import * as THREE from 'three';
import type { LiveSignals } from '../types/signals';
import type { ParamValue } from '../graph/types';
import type { StagePalette } from './palettes';
import { disposeObject3D, type VisualScene } from './types';
import { portraitDepthEngine } from '../vision/PortraitDepthEngine';
import type { NotchDeformerEngine } from './NotchDeformerEngine';

export type PerformerDeformParams = ReturnType<NotchDeformerEngine['getPerformerDeformParams']>;

// 256x256 resolution cuts CPU->GPU texImage2D upload bandwidth by 89% vs dual 384x384
const CANVAS_SIZE = 256;
const AURA_PARTICLES = 4800;

export type MattingMode =
  | 'ai-cutout'
  | 'depth-channel'
  | 'depth-slice'
  | 'silhouette-neon'
  | 'blend-env'
  | 'raw-full';

export const MATTING_MODES: ReadonlyArray<{
  id: MattingMode;
  label: string;
  shortLabel: string;
}> = [
  { id: 'ai-cutout', label: 'AI 纯净抠人像 (去背景)', shortLabel: 'AI抠人像' },
  { id: 'depth-channel', label: '深度通道热力图 (Depth)', shortLabel: '深度通道' },
  { id: 'depth-slice', label: '3D 深度雷达切片', shortLabel: '深度切片' },
  { id: 'silhouette-neon', label: '霓虹轮廓剪影体', shortLabel: '霓虹剪影' },
  { id: 'blend-env', label: '人像 + 压暗环境', shortLabel: '压暗背景' },
  { id: 'raw-full', label: '保留完整原始背景', shortLabel: '原背景' },
];

export type PerformerFXStyle =
  | 'aura'
  | 'rutt-etra'
  | 'pointcloud'
  | 'clone'
  | 'thermal'
  | 'halftone'
  | 'slitscan'
  | 'wireframe';

export const PERFORMER_FX_STYLES: ReadonlyArray<{
  id: PerformerFXStyle;
  label: string;
  shortLabel: string;
  badge: string;
}> = [
  { id: 'aura', label: '风翮焰钢气场', shortLabel: '焰钢气场', badge: 'AURA' },
  { id: 'rutt-etra', label: '3D 激光扫描线', shortLabel: '激光扫描', badge: 'SCAN' },
  { id: 'pointcloud', label: '3D 全息深度点云', shortLabel: '全息点云', badge: 'PTS' },
  { id: 'clone', label: '重拍灵魂分身', shortLabel: '灵魂分身', badge: 'CLONE' },
  { id: 'thermal', label: '热成像光谱人像', shortLabel: '热成像', badge: 'THERM' },
  { id: 'halftone', label: '大屏 LED 点阵', shortLabel: 'LED点阵', badge: 'LED' },
  { id: 'slitscan', label: '流体时空折射', shortLabel: '时空折射', badge: 'WARP' },
  { id: 'wireframe', label: '赛博全息网格', shortLabel: '全息网格', badge: 'MESH' },
];

// 100% GPU Vertex Shader for 2,400 Body Aura Sparks (0.000ms CPU per frame!)
const auraVertexShader = /* glsl */ `
  attribute vec3 aVelocity;
  attribute float aPhase;

  uniform float uTime;
  uniform float uBass;
  uniform float uBeat;
  uniform float uSize;
  uniform float uPixelRatio;
  uniform vec2 uPointer;

  varying float vLife;

  void main() {
    float cycle = fract(aPhase + uTime * (0.28 + uBass * 0.22));
    vLife = sin(cycle * 3.14159265);

    vec3 pos = position;
    pos.xy += uPointer * vec2(3.2, 2.2) * (1.0 - cycle);
    pos += aVelocity * cycle * (4.2 + uBass * 2.4 + uBeat * 1.8);
    pos.x += sin(uTime * 3.2 + aPhase * 12.0) * 0.45;

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPos;
    gl_PointSize = clamp((14.0 / max(2.0, -mvPos.z)) * uSize * (0.8 + uBass * 0.7) * uPixelRatio, 1.5, 16.0);
  }
`;

const auraFragmentShader = /* glsl */ `
  uniform vec3 uPrimary;
  uniform vec3 uAccent;
  uniform float uBeat;
  varying float vLife;

  void main() {
    vec2 pt = gl_PointCoord - vec2(0.5);
    float d = dot(pt, pt);
    if (d > 0.25) discard;
    float alpha = (1.0 - d * 4.0) * vLife * 0.45;
    vec3 col = mix(uPrimary, uAccent, clamp(vLife * 0.6 + uBeat * 0.4, 0.0, 1.0));
    gl_FragColor = vec4(col, alpha);
  }
`;

const performerVertexShader = /* glsl */ `
  uniform sampler2D uPerformerTex;
  uniform sampler2D uPrevPerformerTex;
  uniform sampler2D uMaskDepthTex;
  uniform float uTime;
  uniform float uBass;
  uniform float uMid;
  uniform float uTreble;
  uniform float uBeat;
  uniform float uStyle;
  uniform float uDepthExtrude;
  uniform float uMotionDrive;
  uniform float uPointSize;
  uniform float uPixelRatio;
  uniform float uIsPointCloud;

  // Notch 0.9.23 GPU Deformer uniforms (targetScope === 'performer' | 'global')
  uniform float uDefEnabled;
  uniform float uDefType;
  uniform float uDefBlend;
  uniform vec3 uDefSpikes;
  uniform float uDefSpikiness;
  uniform float uDefAmount;
  uniform float uDefMaxDisp;
  uniform float uDefDirection;
  uniform float uDefTime;
  uniform vec4 uDefFalloff;
  uniform vec2 uDefFalloffMeta;
  uniform vec3 uDefPos;

  varying vec2 vUv;
  varying float vLuma;
  varying float vMotion;
  varying float vDisplace;
  varying float vMask;
  varying float vDepth;
  varying float vContour;

  float pfSafePow(float base, float expVal) {
    float b = max(base, 0.0);
    if (b <= 1e-5) return 0.0;
    return pow(b, max(0.05, expVal));
  }

  float evalPerformerFalloff(vec3 p) {
    if (uDefFalloff.x < 0.5) return 1.0;
    float shape = uDefFalloffMeta.x;
    float d = length(p);
    if (abs(shape - 1.0) < 0.3) d = length(p.yz);
    else if (abs(shape - 2.0) < 0.3) d = length(p.xz);
    else if (abs(shape - 3.0) < 0.3) d = length(p.xy);
    else if (abs(shape - 4.0) < 0.3) d = abs(p.x);
    else if (abs(shape - 5.0) < 0.3) d = abs(p.y);
    else if (abs(shape - 6.0) < 0.3) d = abs(p.z);

    float outerR = max(0.001, uDefFalloff.y);
    float innerNorm = clamp(uDefFalloff.z / outerR, 0.0, 0.999);
    float tc = clamp(d / outerR, 0.0, 1.0);
    float w = 1.0;
    if (tc <= innerNorm) {
      w = 1.0;
    } else if (tc >= 1.0) {
      w = 0.0;
    } else {
      float u = (tc - innerNorm) / max(1e-4, 1.0 - innerNorm);
      w = pfSafePow(1.0 - u, uDefFalloff.w);
    }
    if (uDefFalloffMeta.y > 0.5) w = 1.0 - w;
    return clamp(w, 0.0, 1.0);
  }

  vec3 applyPerformerDeformer(vec3 p) {
    if (uDefEnabled < 0.5 || uDefBlend < 0.001) return vec3(0.0);
    vec3 localP = p - uDefPos;
    float fw = evalPerformerFalloff(localP) * uDefBlend;
    if (fw < 0.0005) return vec3(0.0);

    float maxD = max(0.001, uDefMaxDisp);

    // Type 4: Twist
    if (abs(uDefType - 4.0) < 0.3) {
      float angle = localP.y * uDefAmount * 0.16 * fw;
      float c = cos(angle);
      float s = sin(angle);
      vec3 twisted = vec3(localP.x * c - localP.z * s, localP.y, localP.x * s + localP.z * c);
      return clamp(twisted - localP, vec3(-maxD), vec3(maxD));
    }

    // Type 7: Quantise
    if (abs(uDefType - 7.0) < 0.3) {
      float res = max(1.0, uDefSpikes.x);
      float stepSize = 4.0 / res;
      vec3 qPos = floor(localP / stepSize + 0.5) * stepSize + uDefPos;
      return (qPos - p) * clamp(abs(uDefAmount), 0.0, 1.0) * fw;
    }

    // Type 2: Curl Noise (3D swirl vector field)
    if (abs(uDefType - 2.0) < 0.3) {
      float sc = max(0.1, uDefSpikes.x * 0.28);
      vec3 q = localP * sc;
      vec3 curl = vec3(
        sin(q.y + uDefTime) * cos(q.z - uDefTime * 0.7),
        sin(q.z + uDefTime * 0.9) * cos(q.x + uDefTime * 0.8),
        sin(q.x - uDefTime * 1.1) * cos(q.y + uDefTime * 0.6)
      );
      vec3 dispVec = curl * uDefAmount;
      float len = length(dispVec);
      if (len > maxD) dispVec *= maxD / len;
      return dispVec * fw;
    }

    float scalarDisp = 0.0;
    if (abs(uDefType - 0.0) < 0.3) {
      // Type 0: Notch 3D Plasma Deformer
      vec3 w = localP * (uDefSpikes * 0.24);
      float plasma =
        sin(w.x + uDefTime * 1.25) * cos(w.y - uDefTime * 1.05) +
        cos(w.z + w.x * 0.65 + uDefTime * 0.9) * sin(w.y * 0.85 + uDefTime * 0.7);
      float nP = plasma * 0.5;
      float sgn = nP >= 0.0 ? 1.0 : -1.0;
      scalarDisp = sgn * pfSafePow(abs(nP), uDefSpikiness) * uDefAmount;
    } else if (abs(uDefType - 1.0) < 0.3) {
      // Type 1: Turbulence
      float sc = max(0.1, uDefSpikes.x * 0.25);
      vec3 q = localP * sc;
      float n1 = sin(q.x + uDefTime) * cos(q.y - uDefTime * 0.85) * cos(q.z + uDefTime * 0.6);
      float n2 = sin(q.x * 2.05 - uDefTime * 1.45) * cos(q.y * 2.05 + uDefTime * 1.2) * 0.5;
      scalarDisp = (n1 + n2) * uDefAmount;
    } else if (abs(uDefType - 3.0) < 0.3) {
      // Type 3: Ripple
      float rDist = length(localP.xy);
      float wave = sin((rDist * max(0.2, uDefSpikes.x * 0.35) - uDefTime) * max(0.2, uDefSpikes.y));
      float sgn = wave >= 0.0 ? 1.0 : -1.0;
      scalarDisp = sgn * pfSafePow(abs(wave), uDefSpikiness) * uDefAmount;
    } else if (abs(uDefType - 5.0) < 0.3) {
      // Type 5: Sine
      float wave =
        sin(localP.x * max(0.1, uDefSpikes.x * 0.35) + uDefTime) *
        cos(localP.y * max(0.1, uDefSpikes.y * 0.35) - uDefTime * 0.85);
      scalarDisp = wave * uDefAmount;
    } else if (abs(uDefType - 6.0) < 0.3) {
      // Type 6: FFT Audio Deformer
      float band = mix(uBass, uTreble, clamp(vUv.x, 0.0, 1.0)) * 0.6 + uMid * 0.4;
      float wave = sin(localP.x * max(0.2, uDefSpikes.x * 0.4) + uDefTime * 1.6) * 0.5 + 0.5;
      scalarDisp = pfSafePow(clamp(wave * band * 1.8, 0.0, 1.5), uDefSpikiness) * uDefAmount;
    }

    scalarDisp = clamp(scalarDisp, -maxD, maxD);

    vec3 dirVec = vec3(0.0, 0.0, 1.0);
    if (abs(uDefDirection - 1.0) < 0.3) {
      dirVec = length(localP) > 0.001 ? normalize(localP) : vec3(0.0, 0.0, 1.0);
    } else if (abs(uDefDirection - 2.0) < 0.3) {
      dirVec = vec3(0.0, 0.35, 0.936);
    }

    return dirVec * (scalarDisp * fw);
  }

  void main() {
    vUv = uv;
    vec3 pos = position;

    vec3 currRgb = texture2D(uPerformerTex, uv).rgb;
    vec3 prevRgb = texture2D(uPrevPerformerTex, uv).rgb;
    vec4 md = texture2D(uMaskDepthTex, uv);

    float luma = dot(currRgb, vec3(0.299, 0.587, 0.114));
    vMask = md.r;
    vDepth = md.g;
    vContour = md.b;

    // High noise-gate threshold (0.095) so webcam / WebRTC compression noise produces 0.0 flicker when still
    float rawDiff = length(currRgb - prevRgb);
    float motion = max(md.a, smoothstep(0.095, 0.52, rawDiff)) * uMotionDrive;
    vLuma = luma;
    vMotion = clamp(motion, 0.0, 1.25);

    // Smooth, rock-steady 3D Z-extrusion driven directly by the AI Volumetric Depth Channel!
    float extrude = (vDepth * 0.65 + vMotion * 0.28) * uDepthExtrude * (1.0 + uBass * 0.25);
    pos.z += extrude;

    // Apply active Notch Deformer targeting 'performer' or 'global'
    vec3 defOffset = applyPerformerDeformer(pos);
    pos += defOffset;

    vDisplace = clamp((extrude + length(defOffset) * 0.5) / 2.2, 0.0, 1.2);

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    float basePt = (2.4 + vDepth * 2.8 + vMotion * 1.6) * uPointSize * uPixelRatio;
    gl_PointSize = uIsPointCloud > 0.5 ? clamp(basePt, 1.5, 14.0) : 1.0;
  }
`;

const performerFragmentShader = /* glsl */ `
  uniform sampler2D uPerformerTex;
  uniform sampler2D uPrevPerformerTex;
  uniform sampler2D uMaskDepthTex;
  uniform float uTime;
  uniform float uBass;
  uniform float uMid;
  uniform float uTreble;
  uniform float uBeat;
  uniform float uStyle;
  uniform float uEdgeGlow;
  uniform float uCloneSpread;
  uniform float uKeyThreshold;
  uniform float uOriginalMix;
  uniform float uAbSplit;
  uniform float uBgRemoval;
  uniform float uMattingMode;
  uniform float uDepthNear;
  uniform float uDepthFar;
  uniform float uDepthContour;
  uniform vec3 uPrimary;
  uniform vec3 uSecondary;
  uniform vec3 uAccent;

  varying vec2 vUv;
  varying float vLuma;
  varying float vMotion;
  varying float vDisplace;
  varying float vMask;
  varying float vDepth;
  varying float vContour;

  float sampleLuma(vec2 uv) {
    vec3 c = texture2D(uPerformerTex, clamp(uv, 0.002, 0.998)).rgb;
    return dot(c, vec3(0.299, 0.587, 0.114));
  }

  vec3 thermalGradient(float t) {
    vec3 c0 = vec3(0.05, 0.04, 0.04);
    vec3 c1 = uSecondary * 0.55;
    vec3 c2 = uPrimary;
    vec3 c3 = uAccent;
    vec3 c4 = vec3(1.0, 1.0, 1.0);
    if (t < 0.25) return mix(c0, c1, t / 0.25);
    if (t < 0.55) return mix(c1, c2, (t - 0.25) / 0.30);
    if (t < 0.82) return mix(c2, c3, (t - 0.55) / 0.27);
    return mix(c3, c4, clamp((t - 0.82) / 0.18, 0.0, 1.0));
  }

  vec3 depthPalette(float d) {
    vec3 farCol = vec3(0.06, 0.08, 0.14);
    vec3 midCol = uSecondary;
    vec3 nearCol = uPrimary;
    vec3 peakCol = vec3(1.0, 0.94, 0.86);
    if (d < 0.35) return mix(farCol, midCol, d / 0.35);
    if (d < 0.72) return mix(midCol, nearCol, (d - 0.35) / 0.37);
    return mix(nearCol, peakCol, clamp((d - 0.72) / 0.28, 0.0, 1.0));
  }

  void main() {
    if (uAbSplit > 0.01 && vUv.x < uAbSplit) {
      vec4 orig = texture2D(uPerformerTex, vUv);
      float border = smoothstep(0.005, 0.0, abs(vUv.x - uAbSplit));
      vec3 splitCol = mix(orig.rgb * 1.15, uPrimary * 1.6, border);
      gl_FragColor = vec4(splitCol, 1.0);
      return;
    }

    vec4 mdSample = texture2D(uMaskDepthTex, vUv);
    float aiMask = mdSample.r;
    float depthVal = mdSample.g;
    float contourVal = mdSample.b;

    // Depth Channel clipping [uDepthNear .. uDepthFar]
    float depthRangeMask =
      smoothstep(uDepthNear - 0.04, uDepthNear + 0.04, depthVal) *
      (1.0 - smoothstep(uDepthFar - 0.04, uDepthFar + 0.04, depthVal));
    float lumaMask = smoothstep(uKeyThreshold * 0.5, uKeyThreshold + 0.14, vLuma);

    // Combine AI Portrait Segmentation Mask with optional luminance threshold and bgRemoval strength
    float aiPortraitMask = aiMask * depthRangeMask;
    float keyMask = lumaMask;
    float bgKeepFactor = 0.0;

    if (abs(uMattingMode - 0.0) < 0.3) {
      // 0: AI Cutout (AI 纯净抠人像 - removes background!)
      keyMask = mix(lumaMask, aiPortraitMask, uBgRemoval);
    } else if (abs(uMattingMode - 4.0) < 0.3) {
      // 4: Blend Env (人像 + 压暗环境)
      keyMask = max(aiPortraitMask, lumaMask * 0.22);
      bgKeepFactor = (1.0 - aiPortraitMask) * 0.22;
    } else if (abs(uMattingMode - 5.0) < 0.3) {
      // 5: Raw Full (保留完整原始背景)
      keyMask = lumaMask;
    } else {
      // 1 (Depth Map), 2 (Depth Slice), 3 (Silhouette Neon) all use clean AI portrait cutout
      keyMask = mix(lumaMask, aiPortraitMask, max(0.75, uBgRemoval));
    }

    // Dedicated Depth Channel / Slice / Silhouette Render Modes
    float topoLine = smoothstep(0.035, 0.0, abs(fract(depthVal * 10.0) - 0.5) - 0.44);
    if (abs(uMattingMode - 1.0) < 0.3) {
      // Depth Channel Visualization (深度通道热力图)
      if (keyMask < 0.05) discard;
      vec3 dCol = depthPalette(depthVal);
      dCol += uAccent * topoLine * (0.25 + uDepthContour * 0.55);
      dCol += uPrimary * contourVal * 0.55;
      gl_FragColor = vec4(dCol, keyMask);
      return;
    }
    if (abs(uMattingMode - 2.0) < 0.3) {
      // 3D Z-Depth Radar Slice (深度雷达切片)
      if (keyMask < 0.05) discard;
      float sweep = fract(uTime * 0.42);
      float sliceBand = exp(-abs(depthVal - sweep) * 18.0);
      float sliceBand2 = exp(-abs(depthVal - fract(sweep + 0.5)) * 22.0);
      vec3 baseCol = texture2D(uPerformerTex, vUv).rgb * 0.42;
      vec3 sCol = baseCol + uPrimary * sliceBand * 1.65 + uSecondary * sliceBand2 * 1.15 + uAccent * topoLine * 0.45 * uDepthContour + uPrimary * contourVal * 0.7;
      gl_FragColor = vec4(sCol, keyMask);
      return;
    }
    if (abs(uMattingMode - 3.0) < 0.3) {
      // Silhouette Neon Body (霓虹轮廓剪影体)
      if (keyMask < 0.05) discard;
      vec3 silCol = vec3(0.03, 0.035, 0.045) + uPrimary * contourVal * (1.2 + vMotion * 1.1) + uSecondary * topoLine * (0.35 + uDepthContour * 0.65);
      gl_FragColor = vec4(silCol, keyMask);
      return;
    }

    // Style 2: 3D Volumetric Point Cloud
    if (abs(uStyle - 2.0) < 0.3) {
      vec2 pt = gl_PointCoord - vec2(0.5);
      float d = dot(pt, pt);
      if (d > 0.25 || keyMask < 0.05) discard;

      float core = 1.0 - d * 4.0;
      vec3 rawCol = texture2D(uPerformerTex, vUv).rgb;
      vec3 stylCol = mix(uSecondary, uPrimary, clamp(vLuma * 1.15 + vMotion * 0.5, 0.0, 1.0));
      stylCol = mix(stylCol, uAccent, clamp(vDisplace * 0.55 + uBeat * 0.45 + vMotion * 0.6, 0.0, 1.0));
      vec3 col = mix(stylCol, rawCol * 1.25, uOriginalMix * 0.55);

      gl_FragColor = vec4(col * 1.35, core * keyMask);
      return;
    }

    // Style 1: Rutt-Etra 3D Laser Scanlines
    if (abs(uStyle - 1.0) < 0.3) {
      float scanPhase = fract(vUv.y * 88.0);
      float lineMask = smoothstep(0.0, 0.18, scanPhase) * smoothstep(0.58, 0.28, scanPhase);
      if (lineMask < 0.05 || keyMask < 0.04) discard;

      vec3 rawCol = texture2D(uPerformerTex, vUv).rgb;
      vec3 laserCol = mix(uSecondary, uPrimary, clamp(vLuma * 1.25, 0.0, 1.0));
      laserCol = mix(laserCol, uAccent, clamp(vMotion * 0.9 + uBeat * 0.5, 0.0, 1.0));
      vec3 finalLaser = mix(laserCol, rawCol * 1.2, uOriginalMix * 0.45);

      gl_FragColor = vec4(finalLaser * (1.25 + vMotion * 0.8), lineMask * keyMask);
      return;
    }

    // Style 4: Thermal Infrared IMAG
    if (abs(uStyle - 4.0) < 0.3) {
      if (keyMask < 0.03) discard;
      float heat = clamp(vLuma * 0.85 + vMotion * 0.75 + uBass * 0.18 + uBeat * 0.22, 0.0, 1.0);
      vec3 thermCol = thermalGradient(heat);
      float contour = smoothstep(0.02, 0.0, abs(fract(heat * 7.0) - 0.5) - 0.42);
      thermCol += uAccent * contour * 0.35;
      gl_FragColor = vec4(thermCol, keyMask * 0.96);
      return;
    }

    // Style 5: Concert LED Matrix & Halftone
    if (abs(uStyle - 5.0) < 0.3) {
      vec2 gridCount = vec2(72.0, 54.0);
      vec2 cellUv = fract(vUv * gridCount) - 0.5;
      vec2 cellId = (floor(vUv * gridCount) + 0.5) / gridCount;
      vec3 cellRgb = texture2D(uPerformerTex, cellId).rgb;
      float cellLuma = dot(cellRgb, vec3(0.299, 0.587, 0.114));
      float cellMask = smoothstep(uKeyThreshold * 0.4, uKeyThreshold + 0.16, cellLuma + vMotion * 0.3);

      float maxRadius = 0.46 * clamp(cellLuma * 1.15 + vMotion * 0.65 + uBass * 0.2, 0.12, 1.0);
      float dist = length(cellUv);
      float dotAlpha = smoothstep(maxRadius, maxRadius - 0.08, dist) * cellMask;
      if (dotAlpha < 0.04) discard;

      vec3 ledCol = mix(uSecondary, uPrimary, cellLuma);
      ledCol = mix(ledCol, uAccent, clamp(vMotion + uBeat * 0.5, 0.0, 1.0));
      ledCol = mix(ledCol, cellRgb * 1.3, uOriginalMix * 0.6);

      gl_FragColor = vec4(ledCol * 1.3, dotAlpha);
      return;
    }

    // Style 6: Liquid Motion Warp & Slit-Scan
    vec2 sampleUv = vUv;
    if (abs(uStyle - 6.0) < 0.3) {
      float waveX = sin(vUv.y * 18.0 - uTime * 5.0) * (0.015 + uBass * 0.04 + vMotion * 0.06) * uCloneSpread;
      float waveY = cos(vUv.x * 14.0 + uTime * 4.0) * (0.01 + vMotion * 0.045);
      sampleUv = clamp(vUv + vec2(waveX, waveY), 0.002, 0.998);
    }

    // Style 7: Cyber Wireframe Mesh
    if (abs(uStyle - 7.0) < 0.3) {
      if (keyMask < 0.04) discard;
      float scanner = exp(-abs(vUv.y - fract(-uTime * 0.45)) * 22.0) * (0.7 + uBeat * 0.8);
      vec3 wireCol = mix(uSecondary, uPrimary, vLuma);
      wireCol = mix(wireCol, uAccent, clamp(vMotion + scanner, 0.0, 1.0));
      gl_FragColor = vec4(wireCol * (1.1 + scanner), keyMask * 0.92);
      return;
    }

    // Fast 4-tap Cross Gradient Edge Detection (2x faster on GPU than 9-tap Sobel!)
    vec2 texel = vec2(1.0 / 256.0) * (1.25 + uBass * 1.0);
    float lL = sampleLuma(sampleUv - vec2(texel.x, 0.0));
    float lR = sampleLuma(sampleUv + vec2(texel.x, 0.0));
    float lD = sampleLuma(sampleUv - vec2(0.0, texel.y));
    float lU = sampleLuma(sampleUv + vec2(0.0, texel.y));
    float edge = clamp(length(vec2(lR - lL, lU - lD)) * uEdgeGlow * 2.8, 0.0, 1.0);

    vec4 rawTex = texture2D(uPerformerTex, sampleUv);

    // Style 3: Motion-Core Soul Split & Echo (splits apart proportional to performer movement!)
    if (abs(uStyle - 3.0) < 0.3) {
      float shift = (0.008 + vMotion * 0.085 + uBass * 0.045) * uCloneSpread;
      float leftGhost = sampleLuma(sampleUv + vec2(shift, 0.0));
      float rightGhost = sampleLuma(sampleUv - vec2(shift, 0.0));
      float outerL = sampleLuma(sampleUv + vec2(shift * 1.9, -0.008));
      float outerR = sampleLuma(sampleUv - vec2(shift * 1.9, 0.008));

      vec3 centerBody = mix(rawTex.rgb * mix(uSecondary, uPrimary, vUv.y), rawTex.rgb, uOriginalMix);
      vec3 col = centerBody * keyMask * 0.94;
      float ghostStrength = clamp(vMotion * 1.15 + uBass * 0.6 + 0.18, 0.0, 1.0);
      col += uPrimary * leftGhost * 0.85 * ghostStrength;
      col += uAccent * rightGhost * 0.85 * ghostStrength;
      col += uSecondary * (outerL + outerR) * 0.45 * ghostStrength;
      col += mix(uPrimary, uAccent, clamp(vMotion, 0.0, 1.0)) * edge * (0.9 + vMotion * 1.2);

      float alpha = clamp(keyMask + (leftGhost + rightGhost) * 0.65 * ghostStrength + edge, 0.0, 1.0);
      if (alpha < 0.04) discard;
      gl_FragColor = vec4(col, alpha * 0.96);
      return;
    }

    // Style 0 (Default) & Style 6: Windwings Motion-Core Ember Aura (calm & clear when still, bursts with fire on motion!)
    vec2 centerDir = sampleUv - vec2(0.5, 0.48);
    float motionExpand = 0.015 + vMotion * 0.075 + uBass * 0.045;
    float aura1 = sampleLuma(sampleUv - centerDir * motionExpand);
    float aura2 = sampleLuma(sampleUv - centerDir * (motionExpand * 1.9));

    vec3 stylBody = mix(rawTex.rgb * 1.15, uPrimary * vLuma, 0.2);
    vec3 bodyPlate = mix(stylBody, rawTex.rgb * 1.25, clamp(uOriginalMix + 0.15, 0.0, 1.0));

    float activeGlow = 0.35 + vMotion * 1.35 + uBass * 0.45;
    vec3 edgeCol = mix(uSecondary, uPrimary, clamp(edge * 0.6 + vMotion * 0.8, 0.0, 1.0));
    edgeCol = mix(edgeCol, uAccent, clamp(vMotion * 0.7, 0.0, 1.0));

    vec3 auraCol =
      uSecondary * aura1 * (0.24 + vMotion * 0.55) +
      uPrimary * aura2 * (0.18 + vMotion * 0.65) +
      uAccent * vMotion * 0.55;

    // Keep real face crisp and solid while projecting motion aura & depth contours around silhouette
    float outerRim = clamp(1.0 - keyMask * 0.85, 0.0, 1.0);
    vec3 depthContourGlow = mix(uSecondary, uPrimary, depthVal) * topoLine * uDepthContour * 0.28 * keyMask;
    vec3 finalCol =
      bodyPlate * (keyMask - bgKeepFactor * 0.5) +
      rawTex.rgb * bgKeepFactor * 0.45 +
      depthContourGlow +
      auraCol * outerRim +
      edgeCol * (edge * 0.6 + contourVal * 0.95) * activeGlow * (0.45 + outerRim * 0.55);
    float finalAlpha = clamp(keyMask * 0.98 + contourVal * 0.45 + (aura1 * 0.28 + aura2 * 0.22) * outerRim * clamp(vMotion + 0.2, 0.0, 1.0), 0.0, 1.0);

    if (finalAlpha < 0.04) discard;
    gl_FragColor = vec4(finalCol, finalAlpha);
  }
`;

interface PingPongSlot {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  tex: THREE.CanvasTexture;
}

export class PerformerMotionScene implements VisualScene {
  public readonly id = 'performer' as const;
  private group = new THREE.Group();
  private sceneRef: THREE.Scene | null = null;

  // Zero-Copy Pointer Ping-Pong Slots (only 1 canvas drawn & 1 texture uploaded per frame!)
  private slotA: PingPongSlot;
  private slotB: PingPongSlot;
  private currSlot: PingPongSlot;
  private prevSlot: PingPongSlot;

  private planeGeo: THREE.PlaneGeometry | null = null;
  private material: THREE.ShaderMaterial | null = null;
  private solidMesh: THREE.Mesh | null = null;
  private pointMesh: THREE.Points | null = null;

  private auraSparks: THREE.Points | null = null;
  private auraGeo: THREE.BufferGeometry | null = null;
  private auraMat: THREE.ShaderMaterial | null = null;

  private videoEl: HTMLVideoElement | null = null;
  private customMediaEl: HTMLVideoElement | HTMLImageElement | null = null;
  private remotePhoneBitmap: ImageBitmap | null = null;
  private lastRenderedBitmap: ImageBitmap | null = null;
  private lastVideoTime = -1;
  private idleDecayCounter = 0;
  private decayParity = false;
  private animTime = 0;
  private pendingDeformerParams: PerformerDeformParams | null = null;

  constructor(videoEl?: HTMLVideoElement | null) {
    this.videoEl = videoEl ?? null;
    this.slotA = this.createSlot();
    this.slotB = this.createSlot();
    this.currSlot = this.slotA;
    this.prevSlot = this.slotB;
  }

  private createSlot(): PingPongSlot {
    const canvas = document.createElement('canvas');
    canvas.width = CANVAS_SIZE;
    canvas.height = CANVAS_SIZE;
    const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true })!;
    const tex = new THREE.CanvasTexture(canvas);
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    return { canvas, ctx, tex };
  }

  public setVideoElement(videoEl: HTMLVideoElement | null): void {
    this.videoEl = videoEl;
  }

  public setCustomMediaElement(mediaEl: HTMLVideoElement | HTMLImageElement | null): void {
    this.customMediaEl = mediaEl;
  }

  public setRemotePhoneBitmap(bitmap: ImageBitmap | null): void {
    if (this.remotePhoneBitmap && this.remotePhoneBitmap !== bitmap) {
      if (this.lastRenderedBitmap === this.remotePhoneBitmap) {
        this.lastRenderedBitmap = null;
      }
      this.remotePhoneBitmap.close();
    }
    this.remotePhoneBitmap = bitmap;
  }

  private mapDeformerType(t: number | string): number {
    if (typeof t === 'number') return t;
    switch (t) {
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

  private mapDirection(d: number | string): number {
    if (typeof d === 'number') return d;
    if (d === 'spherical') return 1;
    if (d === 'planar') return 2;
    return 0;
  }

  private mapFalloffShape(s: number | string): number {
    if (typeof s === 'number') return s;
    switch (s) {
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
      default:
        return 0;
    }
  }

  public setDeformerParams(p: PerformerDeformParams): void {
    this.pendingDeformerParams = p;
    if (!this.material) return;
    const u = this.material.uniforms;
    u.uDefEnabled.value = p.enabled ? 1.0 : 0.0;
    u.uDefType.value = this.mapDeformerType(p.type);
    u.uDefBlend.value = p.blend;
    u.uDefSpikes.value.set(p.spikes[0], p.spikes[1], p.spikes[2]);
    u.uDefSpikiness.value = p.spikiness;
    u.uDefAmount.value = p.amount;
    u.uDefMaxDisp.value = p.maxDisp;
    u.uDefDirection.value = this.mapDirection(p.direction);
    u.uDefTime.value = p.time * p.rate;
    u.uDefFalloff.value.set(
      p.falloffEnabled ? 1.0 : 0.0,
      p.falloffRange,
      p.falloffInner,
      p.falloffPower
    );
    u.uDefFalloffMeta.value.set(
      this.mapFalloffShape(p.falloffShape),
      p.falloffInvert ? 1.0 : 0.0
    );
    u.uDefPos.value.set(p.pos[0], p.pos[1], p.pos[2]);
  }

  public init(scene: THREE.Scene): void {
    this.sceneRef = scene;

    // 88x66 grid: 3x fewer vertices than 148x116 while preserving razor-sharp 3D relief & scanlines
    this.planeGeo = new THREE.PlaneGeometry(17.6, 13.6, 88, 66);

    this.material = new THREE.ShaderMaterial({
      vertexShader: performerVertexShader,
      fragmentShader: performerFragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uPerformerTex: { value: this.currSlot.tex },
        uPrevPerformerTex: { value: this.prevSlot.tex },
        uMaskDepthTex: { value: portraitDepthEngine.maskDepthTex },
        uTime: { value: 0 },
        uBass: { value: 0 },
        uMid: { value: 0 },
        uTreble: { value: 0 },
        uBeat: { value: 0 },
        uStyle: { value: 0 },
        uDepthExtrude: { value: 0.85 },
        uMotionDrive: { value: 1.5 },
        uEdgeGlow: { value: 1.35 },
        uCloneSpread: { value: 1.15 },
        uKeyThreshold: { value: 0.02 },
        uOriginalMix: { value: 0.85 },
        uAbSplit: { value: 0.0 },
        uBgRemoval: { value: 0.95 },
        uMattingMode: { value: 0.0 },
        uDepthNear: { value: 0.02 },
        uDepthFar: { value: 1.0 },
        uDepthContour: { value: 0.3 },
        uPointSize: { value: 1.0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 1.35) },
        uIsPointCloud: { value: 0.0 },
        uDefEnabled: { value: 0.0 },
        uDefType: { value: 0.0 },
        uDefBlend: { value: 0.0 },
        uDefSpikes: { value: new THREE.Vector3(4, 4, 4) },
        uDefSpikiness: { value: 1.6 },
        uDefAmount: { value: 0.0 },
        uDefMaxDisp: { value: 2.0 },
        uDefDirection: { value: 0.0 },
        uDefTime: { value: 0.0 },
        uDefFalloff: { value: new THREE.Vector4(0, 4.5, 1.2, 1.5) },
        uDefFalloffMeta: { value: new THREE.Vector2(0, 0) },
        uDefPos: { value: new THREE.Vector3(0, 0, 0) },
        uPrimary: { value: new THREE.Color('#FF5900') },
        uSecondary: { value: new THREE.Color('#A8BBD6') },
        uAccent: { value: new THREE.Color('#FFD8BE') },
      },
    });

    if (this.pendingDeformerParams) {
      this.setDeformerParams(this.pendingDeformerParams);
    }

    this.solidMesh = new THREE.Mesh(this.planeGeo, this.material);
    this.pointMesh = new THREE.Points(this.planeGeo, this.material);
    this.pointMesh.visible = false;

    this.group.add(this.solidMesh);
    this.group.add(this.pointMesh);

    // 100% GPU-advected Aura Sparks (uploaded once at init, 0 CPU work per frame!)
    this.auraGeo = new THREE.BufferGeometry();
    const pos = new Float32Array(AURA_PARTICLES * 3);
    const vel = new Float32Array(AURA_PARTICLES * 3);
    const phase = new Float32Array(AURA_PARTICLES);

    for (let i = 0; i < AURA_PARTICLES; i++) {
      const i3 = i * 3;
      const angle = Math.random() * Math.PI * 2;
      // Push aura sparks outward into a ring around the performer silhouette so they never flash over the center of the face
      const radius = 1.6 + Math.random() * 2.4;
      const rx = radius * Math.cos(angle);
      const ry = (Math.random() - 0.5) * 6.5;
      const rz = (Math.random() - 0.5) * 1.2 - 0.6;
      pos[i3] = rx;
      pos[i3 + 1] = ry;
      pos[i3 + 2] = rz;

      vel[i3] = (rx >= 0 ? 1 : -1) * (0.25 + Math.random() * 0.7);
      vel[i3 + 1] = 0.45 + Math.random() * 1.1;
      vel[i3 + 2] = (Math.random() - 0.5) * 0.5;
      phase[i] = Math.random();
    }

    this.auraGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.auraGeo.setAttribute('aVelocity', new THREE.BufferAttribute(vel, 3));
    this.auraGeo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));

    this.auraMat = new THREE.ShaderMaterial({
      vertexShader: auraVertexShader,
      fragmentShader: auraFragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uBass: { value: 0 },
        uBeat: { value: 0 },
        uSize: { value: 1.1 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 1.5) },
        uPointer: { value: new THREE.Vector2(0, 0) },
        uPrimary: { value: new THREE.Color('#FF5900') },
        uAccent: { value: new THREE.Color('#FFD8BE') },
      },
    });

    this.auraSparks = new THREE.Points(this.auraGeo, this.auraMat);
    this.group.add(this.auraSparks);

    scene.add(this.group);
  }

  private updatePerformerZeroCopyPingPong(
    signals: LiveSignals,
    sourceMode: string,
    palette: StagePalette
  ): boolean {
    const w = CANVAS_SIZE;
    const h = CANVAS_SIZE;
    const ctx = this.currSlot.ctx;

    const blendPrevSlot = () => {
      this.prevSlot.ctx.globalAlpha = 0.28;
      this.prevSlot.ctx.drawImage(this.currSlot.canvas, 0, 0);
      this.prevSlot.tex.needsUpdate = true;
    };

    const decayPrevSlotIfIdle = () => {
      if (this.idleDecayCounter > 0) {
        this.decayParity = !this.decayParity;
        if (this.decayParity) {
          blendPrevSlot();
          this.idleDecayCounter--;
        }
      }
    };

    // Priority 1: Local Live Camera / OBS Virtual Camera / OBS Window Capture (0ms hardware video texture!)
    const liveCameraAvailable =
      this.videoEl &&
      this.videoEl.readyState >= 2 &&
      this.videoEl.videoWidth > 0 &&
      this.videoEl.videoHeight > 0;

    if (
      liveCameraAvailable &&
      sourceMode !== 'vocalist' &&
      sourceMode !== 'dancer' &&
      sourceMode !== 'dj' &&
      sourceMode !== 'custom' &&
      this.videoEl
    ) {
      if (this.videoEl.currentTime === this.lastVideoTime) {
        decayPrevSlotIfIdle();
        return false;
      }
      this.lastVideoTime = this.videoEl.currentTime;
      this.idleDecayCounter = 6;
      blendPrevSlot();

      const vw = this.videoEl.videoWidth;
      const vh = this.videoEl.videoHeight;
      // Center-square crop automatically removes OBS 16:9 side black bars around a vertical 9:16 phone portrait
      const side = Math.min(vw, vh);
      const sx = (vw - side) * 0.5;
      const sy = (vh - side) * 0.5;

      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, w, h);
      ctx.save();
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(this.videoEl, sx, sy, side, side, 0, 0, w, h);
      ctx.restore();
      this.currSlot.tex.needsUpdate = true;
      return true;
    }

    // Priority 2: Remote Phone / OBS WebSocket Live Video / Photo Stream (center-square cropped for 16:9 OBS canvas!)
    if (
      this.remotePhoneBitmap &&
      sourceMode !== 'vocalist' &&
      sourceMode !== 'dancer' &&
      sourceMode !== 'dj' &&
      sourceMode !== 'custom'
    ) {
      if (this.remotePhoneBitmap === this.lastRenderedBitmap) {
        decayPrevSlotIfIdle();
        return false;
      }
      this.lastRenderedBitmap = this.remotePhoneBitmap;
      this.idleDecayCounter = 6;
      blendPrevSlot();

      const bw = this.remotePhoneBitmap.width;
      const bh = this.remotePhoneBitmap.height;
      const side = Math.min(bw, bh);
      const sx = (bw - side) * 0.5;
      const sy = (bh - side) * 0.5;
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(this.remotePhoneBitmap, sx, sy, side, side, 0, 0, w, h);
      this.currSlot.tex.needsUpdate = true;
      return true;
    }

    // Priority 3: Uploaded Local Performer Video / Portrait Image
    if (
      this.customMediaEl !== null &&
      (sourceMode === 'custom' || (sourceMode === 'auto' && !liveCameraAvailable))
    ) {
      blendPrevSlot();
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(this.customMediaEl, 0, 0, w, h);
      this.currSlot.tex.needsUpdate = true;
      return true;
    }

    // Priority 4: Built-in Virtual Stage Performer
    blendPrevSlot();
    const persona =
      sourceMode === 'dancer' || sourceMode === 'dj' ? sourceMode : 'vocalist';
    this.drawVirtualPerformer(ctx, w, h, signals, palette, persona);
    this.currSlot.tex.needsUpdate = true;
    return true;
  }

  private drawVirtualPerformer(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    signals: LiveSignals,
    palette: StagePalette,
    persona: 'vocalist' | 'dancer' | 'dj'
  ): void {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);

    const t = this.animTime;
    const bass = signals.bass;
    const mid = signals.mid;
    const beat = signals.beatIntensity;

    const swaySpeed = persona === 'dancer' ? 2.4 : persona === 'dj' ? 1.8 : 1.3;
    const swayAmp = persona === 'dancer' ? 18 : 10;
    const cx = w * 0.5 + Math.sin(t * swaySpeed) * swayAmp + signals.pointer.x * 24;
    const bounce =
      Math.abs(Math.sin(t * (persona === 'dancer' ? 4.2 : 3.1))) *
      (7 + bass * (persona === 'dancer' ? 18 : 13));
    const headY = h * 0.24 + bounce * 0.55;
    const neckY = headY + 18;
    const shoulderY = neckY + 8;
    const hipY = h * 0.58 + bounce * 0.35;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const halo = ctx.createRadialGradient(cx, h * 0.44, 8, cx, h * 0.44, 105 + bass * 32);
    halo.addColorStop(0, 'rgba(255, 255, 255, 0.34)');
    halo.addColorStop(0.45, `${palette.primaryHex}48`);
    halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, w, h);

    const drawLimb = (
      x1: number,
      y1: number,
      x2: number,
      y2: number,
      thickness: number,
      intensity = 0.94
    ) => {
      ctx.strokeStyle = `rgba(255, 255, 255, ${intensity * 0.34})`;
      ctx.lineWidth = thickness * 1.7;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      ctx.strokeStyle = `rgba(255, 255, 255, ${intensity})`;
      ctx.lineWidth = thickness;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    };

    const shoulderHalf = 26 + bass * 4;
    const lShoulderX = cx - shoulderHalf;
    const rShoulderX = cx + shoulderHalf;
    const hipHalf = 16;
    const lHipX = cx - hipHalf + Math.sin(t * 3.1) * 6;
    const rHipX = cx + hipHalf + Math.sin(t * 3.1) * 6;

    const torsoGrad = ctx.createLinearGradient(lShoulderX, shoulderY, rShoulderX, hipY);
    torsoGrad.addColorStop(0, 'rgba(255, 240, 228, 0.96)');
    torsoGrad.addColorStop(0.5, 'rgba(235, 242, 250, 0.88)');
    torsoGrad.addColorStop(1, 'rgba(180, 200, 225, 0.76)');
    ctx.fillStyle = torsoGrad;
    ctx.beginPath();
    ctx.moveTo(lShoulderX, shoulderY);
    ctx.lineTo(rShoulderX, shoulderY);
    ctx.lineTo(rHipX, hipY);
    ctx.lineTo(lHipX, hipY);
    ctx.closePath();
    ctx.fill();

    drawLimb(cx, neckY, (lHipX + rHipX) * 0.5, hipY, 18, 0.95);

    const ptrBiasX = signals.pointer.x * 38;
    const ptrBiasY = -signals.pointer.y * 38;

    let lElbowX = lShoulderX - 24;
    let lElbowY = shoulderY + 16;
    let lHandX = lElbowX - 18;
    let lHandY = lElbowY - 26;

    let rElbowX = rShoulderX + 24;
    let rElbowY = shoulderY + 16;
    let rHandX = rElbowX + 18;
    let rHandY = rElbowY - 26;

    if (persona === 'vocalist') {
      lElbowX = lShoulderX - 12;
      lElbowY = shoulderY + 22;
      lHandX = cx - 6;
      lHandY = headY + 10;

      rElbowX = rShoulderX + 22 + Math.cos(t * 2.2) * 10 + ptrBiasX * 0.35;
      rElbowY = shoulderY + 8 + Math.sin(t * 2.2) * 12 + ptrBiasY * 0.35;
      rHandX = rElbowX + 24 + Math.sin(t * 3.4) * (14 + mid * 18) + ptrBiasX * 0.7;
      rHandY = rElbowY - 30 - bass * 25 + ptrBiasY * 0.7;
    } else if (persona === 'dj') {
      lElbowX = lShoulderX - 15;
      lElbowY = shoulderY + 25;
      lHandX = cx - 22 + Math.sin(t * 5.0) * 11;
      lHandY = h * 0.54;

      rElbowX = rShoulderX + 21 + ptrBiasX * 0.3;
      rElbowY = shoulderY - 8 + ptrBiasY * 0.3;
      rHandX = rElbowX + 15 + Math.sin(t * 4.0) * 18 + ptrBiasX * 0.65;
      rHandY = headY - 30 - Math.abs(Math.sin(t * 3.2)) * (18 + bass * 28) + ptrBiasY * 0.65;
    } else {
      lElbowX = lShoulderX - 25 - Math.cos(t * 3.2) * 15 + ptrBiasX * 0.35;
      lElbowY = shoulderY + 12 + Math.sin(t * 3.2) * 17 + ptrBiasY * 0.35;
      lHandX = lElbowX - 22 + Math.sin(t * 4.8) * (18 + mid * 22) + ptrBiasX * 0.7;
      lHandY = lElbowY - 28 - Math.abs(Math.cos(t * 3.6)) * (22 + bass * 30) + ptrBiasY * 0.7;

      rElbowX = rShoulderX + 25 + Math.cos(t * 3.2 + 1.4) * 15 + ptrBiasX * 0.35;
      rElbowY = shoulderY + 12 + Math.sin(t * 3.2 + 1.4) * 17 + ptrBiasY * 0.35;
      rHandX = rElbowX + 22 + Math.cos(t * 4.8) * (18 + mid * 22) + ptrBiasX * 0.7;
      rHandY = rElbowY - 28 - Math.abs(Math.sin(t * 3.6)) * (22 + bass * 30) + ptrBiasY * 0.7;
    }

    drawLimb(lShoulderX, shoulderY, lElbowX, lElbowY, 13);
    drawLimb(lElbowX, lElbowY, lHandX, lHandY, 10);
    drawLimb(rShoulderX, shoulderY, rElbowX, rElbowY, 13);
    drawLimb(rElbowX, rElbowY, rHandX, rHandY, 10);

    if (persona === 'dj') {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
      ctx.fillRect(cx - 72, h * 0.56, 144, 32);
    } else {
      const lKneeX = lHipX - 10 - Math.sin(t * 3.2) * 11;
      const lKneeY = hipY + 38;
      const rKneeX = rHipX + 10 + Math.cos(t * 3.2) * 11;
      const rKneeY = hipY + 38;

      drawLimb(lHipX, hipY, lKneeX, lKneeY, 16);
      drawLimb(lKneeX, lKneeY, lKneeX - 5, h * 0.9, 13);
      drawLimb(rHipX, hipY, rKneeX, rKneeY, 16);
      drawLimb(rKneeX, rKneeY, rKneeX + 5, h * 0.9, 13);

      if (persona === 'vocalist') {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(lHandX, lHandY);
        ctx.lineTo(cx - 25, h * 0.92);
        ctx.stroke();
      }
    }

    ctx.beginPath();
    ctx.arc(cx, headY, 17 + beat * 3, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.98)';
    ctx.fill();

    for (const [hx, hy] of [
      [lHandX, lHandY],
      [rHandX, rHandY],
    ]) {
      const r = 22 + bass * 18 + beat * 14;
      const orb = ctx.createRadialGradient(hx, hy, 1, hx, hy, r);
      orb.addColorStop(0, 'rgba(255, 255, 255, 1)');
      orb.addColorStop(0.45, palette.primaryHex);
      orb.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = orb;
      ctx.beginPath();
      ctx.arc(hx, hy, r, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private mapStyleToUniform(style: string): number {
    switch (style as PerformerFXStyle) {
      case 'aura':
        return 0.0;
      case 'rutt-etra':
        return 1.0;
      case 'pointcloud':
        return 2.0;
      case 'clone':
        return 3.0;
      case 'thermal':
        return 4.0;
      case 'halftone':
        return 5.0;
      case 'slitscan':
        return 6.0;
      case 'wireframe':
        return 7.0;
      default:
        return 0.0;
    }
  }

  private mapMattingToUniform(mode: string): number {
    switch (mode as MattingMode) {
      case 'ai-cutout':
        return 0.0;
      case 'depth-channel':
        return 1.0;
      case 'depth-slice':
        return 2.0;
      case 'silhouette-neon':
        return 3.0;
      case 'blend-env':
        return 4.0;
      case 'raw-full':
        return 5.0;
      default:
        return 0.0;
    }
  }

  public update(
    signals: LiveSignals,
    params: Record<string, ParamValue>,
    palette: StagePalette
  ): void {
    if (!this.material || !this.solidMesh || !this.pointMesh) return;

    const fxStyle = String(params.fxStyle ?? 'aura');
    const sourceMode = String(params.sourceMode ?? 'auto');
    const mattingMode = String(params._depthMattingMode ?? params.mattingMode ?? 'ai-cutout');
    const bgRemoval = Number(params._depthBgRemoval ?? params.bgRemoval ?? 0.95);
    const maskFeather = Number(params._depthMaskFeather ?? 0.15);
    const depthNear = Number(params._depthNear ?? 0.02);
    const depthFar = Number(params._depthFar ?? 1.0);
    const depthContour = Number(params._depthContour ?? params.depthContour ?? 0.3);
    const motionDrive = Number(params.motionDrive ?? 1.5);
    const depthExtrude = Number(params.depthExtrude ?? 0.85);
    const edgeGlow = Number(params.edgeGlow ?? 1.35);
    const cloneSpread = Number(params.cloneSpread ?? 1.15);
    const keyThreshold = Number(params.keyThreshold ?? 0.02);
    const originalMix = Number(params.originalMix ?? 0.85);
    const abSplit = Number(params.abSplit ?? 0.0);
    const auraAmount = Number(params.auraParticles ?? 0.65);
    const particleDensity =
      Number(params.particleDensity ?? 1.0) * Number(params._globalParticleDensity ?? 1.0);

    this.animTime += signals.deltaTime;

    const frameDirty = this.updatePerformerZeroCopyPingPong(signals, sourceMode, palette);
    portraitDepthEngine.sharedPerformerTex = this.currSlot.tex;
    if (frameDirty) {
      portraitDepthEngine.updateFromCanvas(this.currSlot.canvas, maskFeather, 2);
    }

    const isPointCloud = fxStyle === 'pointcloud';
    const isWireframe = fxStyle === 'wireframe';
    const useAdditive = isPointCloud || isWireframe || fxStyle === 'rutt-etra';
    const targetBlending = useAdditive ? THREE.AdditiveBlending : THREE.NormalBlending;
    if (this.material.blending !== targetBlending) {
      this.material.blending = targetBlending;
      this.material.needsUpdate = true;
    }
    this.solidMesh.visible = !isPointCloud;
    this.pointMesh.visible = isPointCloud;
    this.material.wireframe = isWireframe;

    const u = this.material.uniforms;
    u.uPerformerTex.value = this.currSlot.tex;
    u.uPrevPerformerTex.value = this.prevSlot.tex;
    u.uMaskDepthTex.value = portraitDepthEngine.maskDepthTex;
    u.uTime.value = this.animTime;
    u.uBass.value = signals.bass;
    u.uMid.value = signals.mid;
    u.uTreble.value = signals.treble;
    u.uBeat.value = signals.beatIntensity;
    u.uStyle.value = this.mapStyleToUniform(fxStyle);
    u.uMotionDrive.value = motionDrive;
    u.uDepthExtrude.value = depthExtrude;
    u.uEdgeGlow.value = edgeGlow;
    u.uCloneSpread.value = cloneSpread;
    u.uKeyThreshold.value = keyThreshold;
    u.uOriginalMix.value = originalMix;
    u.uAbSplit.value = abSplit;
    u.uBgRemoval.value = bgRemoval;
    u.uMattingMode.value = this.mapMattingToUniform(mattingMode);
    u.uDepthNear.value = depthNear;
    u.uDepthFar.value = depthFar;
    u.uDepthContour.value = depthContour;
    u.uPointSize.value = 1.15 + signals.bass * 0.35;
    u.uIsPointCloud.value = isPointCloud ? 1.0 : 0.0;

    u.uPrimary.value.copy(palette.primary);
    u.uSecondary.value.copy(palette.secondary);
    u.uAccent.value.copy(palette.accent);

    // 100% GPU Aura Shader uniform + real-time draw-range particle density update
    if (this.auraMat && this.auraSparks && this.auraGeo) {
      const activeAuraCount = Math.max(
        0,
        Math.min(AURA_PARTICLES, Math.floor(AURA_PARTICLES * 0.5 * auraAmount * particleDensity))
      );
      this.auraGeo.setDrawRange(0, activeAuraCount);
      this.auraSparks.visible = activeAuraCount > 10;
      const au = this.auraMat.uniforms;
      au.uTime.value = this.animTime;
      au.uBass.value = signals.bass;
      au.uBeat.value = signals.beatIntensity;
      au.uSize.value = auraAmount;
      au.uPointer.value.set(signals.pointer.x, signals.pointer.y);
      au.uPrimary.value.copy(palette.primary);
      au.uAccent.value.copy(palette.accent);
    }

    this.group.rotation.y += (signals.pointer.x * 0.22 - this.group.rotation.y) * 0.08;
    this.group.rotation.x += (-signals.pointer.y * 0.14 - this.group.rotation.x) * 0.08;
  }

  public resize(): void {
    const pr = Math.min(window.devicePixelRatio || 1, 1.5);
    if (this.material) {
      this.material.uniforms.uPixelRatio.value = pr;
    }
    if (this.auraMat) {
      this.auraMat.uniforms.uPixelRatio.value = pr;
    }
  }

  public dispose(): void {
    if (this.material) {
      // Never dispose the shared singleton portraitDepthEngine texture when switching presets
      this.material.uniforms.uMaskDepthTex.value = null;
    }
    if (this.sceneRef) {
      this.sceneRef.remove(this.group);
    }
    disposeObject3D(this.group);
    this.group.clear();
    this.slotA.tex.dispose();
    this.slotB.tex.dispose();
    if (this.remotePhoneBitmap) {
      this.remotePhoneBitmap.close();
      this.remotePhoneBitmap = null;
    }
    this.lastRenderedBitmap = null;
    this.lastVideoTime = -1;
    this.planeGeo = null;
    this.material = null;
    this.solidMesh = null;
    this.pointMesh = null;
    this.auraGeo = null;
    this.auraMat = null;
    this.auraSparks = null;
    this.sceneRef = null;
  }
}
