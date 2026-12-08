import * as THREE from 'three';
import type { LiveSignals } from '../types/signals';
import type { ParamValue } from '../graph/types';
import type { StagePalette } from './palettes';
import type { VisualScene } from './types';
import { portraitDepthEngine } from '../vision/PortraitDepthEngine';

export type BodyEmitterPreset =
  | 'ember-stream'
  | 'soul-trail'
  | 'feather-wings'
  | 'stardust-burst'
  | 'cyber-rain'
  | 'corona-vortex';

export const BODY_EMITTER_PRESETS: ReadonlyArray<{
  id: BodyEmitterPreset;
  label: string;
  shortLabel: string;
}> = [
  { id: 'ember-stream', label: '烈焰升腾流', shortLabel: '烈焰流' },
  { id: 'soul-trail', label: '灵魂流体残影', shortLabel: '灵魂流体' },
  { id: 'feather-wings', label: '风翮流光羽翼', shortLabel: '风翮羽翼' },
  { id: 'stardust-burst', label: '星尘脉冲喷射', shortLabel: '星尘喷射' },
  { id: 'cyber-rain', label: '数字矩阵坠流', shortLabel: '矩阵雨' },
  { id: 'corona-vortex', label: '日冕磁力环流', shortLabel: '日冕环' },
];

const MAX_PARTICLES = 24000;

const emitterVertexShader = /* glsl */ `
  attribute vec2 aSpawnUv;
  attribute vec3 aRandom;

  uniform sampler2D uMaskDepthTex;
  uniform sampler2D uPerformerTex;
  uniform float uHasPerformerTex;
  uniform float uTime;
  uniform float uPreset;
  uniform float uEmissionRate;
  uniform float uVelocity;
  uniform float uTurbulence;
  uniform float uParticleSize;
  uniform float uBuoyancy;
  uniform float uBass;
  uniform float uBeat;
  uniform float uPixelRatio;
  uniform vec2 uPointer;

  varying float vLife;
  varying float vAlpha;
  varying float vDepth;
  varying float vRand;
  varying vec3 vBodyColor;

  // Compact GPU 3D trigonometric curl-like turbulence field
  vec3 curlField(vec3 p, float t) {
    float nx = sin(p.y * 1.45 + t * 2.1) * cos(p.z * 1.2 - t * 1.4);
    float ny = sin(p.z * 1.35 + t * 1.8) * cos(p.x * 1.1 + t * 1.6);
    float nz = cos(p.x * 1.4 - t * 1.9) * sin(p.y * 1.3 + t * 1.5);
    return vec3(nx, ny, nz);
  }

  void main() {
    // Staggered continuous particle lifecycle [0..1]
    float speedJitter = 0.45 + aRandom.y * 0.65;
    float life = fract(aRandom.x + uTime * uEmissionRate * 0.42 * speedJitter);
    vLife = life;
    vRand = aRandom.z;

    // Sample AI Portrait Segmentation Mask (R), 3D Depth (G), Contour Ring (B), Motion (A)
    vec4 md = texture2D(uMaskDepthTex, aSpawnUv);
    float mask = md.r;
    float depth = md.g;
    float contour = md.b;
    float motion = md.a;

    // Prioritize spawning on the body contour & active human silhouette
    float spawnStrength = max(contour * 1.45, mask * (0.45 + motion * 1.2));
    if (spawnStrength < 0.16) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 0.0;
      vAlpha = 0.0;
      vDepth = 0.0;
      vBodyColor = vec3(1.0);
      return;
    }

    // Map UV [0..1] to Performer 3D Stage Plane coordinates (17.6 x 13.6)
    vec3 pos = vec3(
      (aSpawnUv.x - 0.5) * 17.6,
      (aSpawnUv.y - 0.5) * 13.6,
      depth * 1.65 + 0.12
    );

    vec2 fromCenter = normalize(pos.xy + vec2(0.0001));
    float sideSign = pos.x >= 0.0 ? 1.0 : -1.0;
    float age = life * (1.2 + uVelocity * 1.8);
    float motionBoost = 1.0 + motion * 1.4 + uBass * 0.55 + uBeat * 0.45;
    vec3 turb = curlField(pos * 0.35 + aRandom * 4.0, uTime) * uTurbulence * life * 2.2;

    // 6 Continuous Body Particle Emission Physics Presets
    if (abs(uPreset - 0.0) < 0.3) {
      // 0: Ember Stream (烈焰升腾流) — continuous upward flame particles from head & shoulders
      pos.x += (aRandom.z - 0.5) * 1.4 * life + turb.x * 0.85;
      pos.y += age * (1.8 + uBuoyancy * 1.9) * motionBoost + turb.y * 0.5;
      pos.z += (aRandom.y - 0.35) * 2.0 * life + turb.z * 0.7;
    } else if (abs(uPreset - 1.0) < 0.3) {
      // 1: Soul Trail (灵魂流体残影) — smooth curl-noise ribbons trailing off body
      pos.x += (sideSign * 1.6 + uPointer.x * 2.2) * age + turb.x * 1.4;
      pos.y += uBuoyancy * 0.85 * age + turb.y * 1.25;
      pos.z -= age * 1.4 - turb.z * 0.9;
    } else if (abs(uPreset - 2.0) < 0.3) {
      // 2: Windwings Feather Stream (风翮流光羽翼) — kinetic wing plumes sweeping left & right
      float wingSpread = (2.8 + abs(aSpawnUv.y - 0.55) * 2.4) * age * motionBoost;
      float wingArch = sin(life * 3.14159) * 2.2 + uBuoyancy * 0.8 * age;
      pos.x += sideSign * wingSpread + turb.x * 0.55;
      pos.y += wingArch + turb.y * 0.45;
      pos.z -= life * 1.8 + abs(pos.x) * 0.08;
    } else if (abs(uPreset - 3.0) < 0.3) {
      // 3: Stardust Burst (星尘脉冲喷射) — radial kinetic burst outward in 3D
      pos.xy += fromCenter * age * 2.6 * motionBoost + turb.xy * 0.75;
      pos.z += (depth - 0.35 + (aRandom.z - 0.5) * 1.5) * age * 2.2 + turb.z * 0.6;
    } else if (abs(uPreset - 4.0) < 0.3) {
      // 4: Cyber Matrix Rain (数字矩阵坠流) — vertical downward cascade dripping off silhouette
      float grav = -abs(1.8 + (1.0 - uBuoyancy * 0.4));
      pos.x += sin(uTime * 2.5 + aRandom.x * 20.0) * 0.18 * uTurbulence;
      pos.y += grav * age * 1.45 * motionBoost;
      pos.z += sin(life * 6.283 + aRandom.z * 6.0) * 0.35;
    } else {
      // 5: Corona Vortex (日冕磁力环流) — spiral orbital particles hugging the depth volume
      float theta = life * 5.2 * (0.7 + uVelocity * 0.45) + aRandom.x * 6.28318;
      float r = length(pos.xy) * (0.95 + life * 0.45);
      pos.x = cos(theta) * r * 0.55 + pos.x * 0.45 + turb.x * 0.65;
      pos.y = pos.y + uBuoyancy * 0.9 * age + sin(theta) * 1.1 * life + turb.y * 0.55;
      pos.z += cos(theta) * 1.8 * life;
    }

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    float envelope = sin(life * 3.14159265);
    vAlpha = envelope * clamp(spawnStrength, 0.0, 1.0);
    vDepth = depth;
    vBodyColor = uHasPerformerTex > 0.5 ? texture2D(uPerformerTex, aSpawnUv).rgb : vec3(1.0);

    float perspective = 16.0 / max(3.0, -mvPosition.z);
    float sizeFactor = (0.75 + aRandom.z * 0.9 + contour * 0.65 + motion * 0.75) * uParticleSize;
    gl_PointSize = clamp(perspective * sizeFactor * envelope * uPixelRatio, 1.2, 16.0);
  }
`;

const emitterFragmentShader = /* glsl */ `
  uniform vec3 uPrimary;
  uniform vec3 uSecondary;
  uniform vec3 uAccent;
  uniform float uColorInherit;
  uniform float uBeat;

  varying float vLife;
  varying float vAlpha;
  varying float vDepth;
  varying float vRand;
  varying vec3 vBodyColor;

  void main() {
    if (vAlpha < 0.02) discard;

    vec2 pt = gl_PointCoord - vec2(0.5);
    float d = dot(pt, pt);
    if (d > 0.25) discard;

    float radial = pow(1.0 - d * 4.0, 1.45);
    vec3 palCol = mix(uAccent, uPrimary, smoothstep(0.0, 0.55, vLife));
    palCol = mix(palCol, uSecondary, smoothstep(0.52, 1.0, vLife) * (0.5 + 0.5 * vRand));
    vec3 col = mix(palCol, vBodyColor * 1.35 + uPrimary * 0.2, uColorInherit);
    col *= 1.0 + uBeat * 0.25 + vDepth * 0.2;

    gl_FragColor = vec4(col, radial * vAlpha * 0.82);
  }
`;

/**
 * BodyParticleEmitterScene — Dedicated Modular 3D GPU Continuous Body Particle Emitter Node.
 * Samples PortraitDepthEngine's shared AI segmentation mask & depth channel on the GPU
 * so up to 30,000 particles continuously stream from the performer's live body silhouette.
 */
export class BodyParticleEmitterScene implements VisualScene {
  public readonly id = 'body-emitter' as const;
  private sceneRef: THREE.Scene | null = null;
  private points: THREE.Points | null = null;
  private geometry: THREE.BufferGeometry | null = null;
  private material: THREE.ShaderMaterial | null = null;
  private animTime = 0;

  public init(scene: THREE.Scene): void {
    this.sceneRef = scene;

    const positions = new Float32Array(MAX_PARTICLES * 3);
    const spawnUvs = new Float32Array(MAX_PARTICLES * 2);
    const randoms = new Float32Array(MAX_PARTICLES * 3);

    for (let i = 0; i < MAX_PARTICLES; i++) {
      // Slightly center-biased stratified UV distribution to maximize hit rate on human portrait
      const u = 0.06 + Math.random() * 0.88;
      const v = 0.04 + Math.random() * 0.92;
      spawnUvs[i * 2] = u;
      spawnUvs[i * 2 + 1] = v;

      positions[i * 3] = (u - 0.5) * 17.6;
      positions[i * 3 + 1] = (v - 0.5) * 13.6;
      positions[i * 3 + 2] = 0;

      randoms[i * 3] = Math.random();
      randoms[i * 3 + 1] = Math.random();
      randoms[i * 3 + 2] = Math.random();
    }

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.geometry.setAttribute('aSpawnUv', new THREE.BufferAttribute(spawnUvs, 2));
    this.geometry.setAttribute('aRandom', new THREE.BufferAttribute(randoms, 3));
    this.geometry.setDrawRange(0, 8000);

    this.material = new THREE.ShaderMaterial({
      vertexShader: emitterVertexShader,
      fragmentShader: emitterFragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uMaskDepthTex: { value: portraitDepthEngine.maskDepthTex },
        uPerformerTex: { value: portraitDepthEngine.sharedPerformerTex ?? portraitDepthEngine.maskDepthTex },
        uHasPerformerTex: { value: portraitDepthEngine.sharedPerformerTex ? 1.0 : 0.0 },
        uTime: { value: 0 },
        uPreset: { value: 0 },
        uEmissionRate: { value: 1.15 },
        uVelocity: { value: 1.2 },
        uTurbulence: { value: 1.1 },
        uParticleSize: { value: 1.2 },
        uBuoyancy: { value: 0.85 },
        uColorInherit: { value: 0.45 },
        uBass: { value: 0 },
        uBeat: { value: 0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 1.35) },
        uPointer: { value: new THREE.Vector2(0, 0) },
        uPrimary: { value: new THREE.Color('#FF5900') },
        uSecondary: { value: new THREE.Color('#A8BBD6') },
        uAccent: { value: new THREE.Color('#FFD8BE') },
      },
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  private mapPresetToUniform(preset: string): number {
    switch (preset as BodyEmitterPreset) {
      case 'ember-stream':
        return 0.0;
      case 'soul-trail':
        return 1.0;
      case 'feather-wings':
        return 2.0;
      case 'stardust-burst':
        return 3.0;
      case 'cyber-rain':
        return 4.0;
      case 'corona-vortex':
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
    if (!this.material || !this.geometry) return;

    this.animTime += signals.deltaTime;
    const preset = String(params.emitterPreset ?? 'ember-stream');
    const density = Number(params.density ?? 1.0);
    const globalDensity = Number(params._globalParticleDensity ?? 1.0);
    const emissionRate = Number(params.emissionRate ?? 1.15);
    const velocity = Number(params.velocity ?? 1.2);
    const turbulence = Number(params.turbulence ?? 1.1);
    const particleSize = Number(params.particleSize ?? 1.2);
    const buoyancy = Number(params.buoyancy ?? 0.85);
    const colorInherit = Number(params.colorInherit ?? 0.45);

    // Real-time 0ms GPU draw-range density scaling (0 .. 24,000 particles)
    const activeCount = Math.max(
      0,
      Math.min(MAX_PARTICLES, Math.floor(8000 * density * globalDensity))
    );
    this.geometry.setDrawRange(0, activeCount);

    const u = this.material.uniforms;
    u.uMaskDepthTex.value = portraitDepthEngine.maskDepthTex;
    if (portraitDepthEngine.sharedPerformerTex) {
      u.uPerformerTex.value = portraitDepthEngine.sharedPerformerTex;
      u.uHasPerformerTex.value = 1.0;
    }
    u.uTime.value = this.animTime;
    u.uPreset.value = this.mapPresetToUniform(preset);
    u.uEmissionRate.value = emissionRate;
    u.uVelocity.value = velocity;
    u.uTurbulence.value = turbulence;
    u.uParticleSize.value = particleSize;
    u.uBuoyancy.value = buoyancy;
    u.uColorInherit.value = colorInherit;
    u.uBass.value = signals.bass;
    u.uBeat.value = signals.beatIntensity;
    u.uPointer.value.set(signals.pointer.x, signals.pointer.y);
    u.uPrimary.value.copy(palette.primary);
    u.uSecondary.value.copy(palette.secondary);
    u.uAccent.value.copy(palette.accent);
  }

  public resize(): void {
    if (this.material) {
      this.material.uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio || 1, 1.35);
    }
  }

  public dispose(): void {
    if (this.sceneRef && this.points) {
      this.sceneRef.remove(this.points);
    }
    this.geometry?.dispose();
    this.material?.dispose();
    this.geometry = null;
    this.material = null;
    this.points = null;
    this.sceneRef = null;
  }
}
