import * as THREE from 'three';
import type { LiveSignals } from '../types/signals';
import type { ParamValue } from '../graph/types';
import type { StagePalette } from './palettes';
import { disposeObject3D, type VisualScene } from './types';

const PARTICLE_COUNT = 24000;

const vertexShader = /* glsl */ `
  attribute float aRandom;
  attribute float aRadius;
  attribute float aPhase;

  uniform float uTime;
  uniform float uBass;
  uniform float uMid;
  uniform float uTreble;
  uniform float uBeat;
  uniform float uParticleSize;
  uniform float uTurbulence;
  uniform float uForceStrength;
  uniform float uPixelRatio;
  uniform vec3 uPointer;
  uniform float uPinch;
  uniform float uPointerActive;

  varying float vMix;
  varying float vAlpha;
  varying float vSparkle;

  void main() {
    vec3 pos = position;

    float angle = uTime * (0.28 + uMid * 0.45) + aPhase * 0.35 + (1.0 / (aRadius + 1.4)) * 2.2;
    float s = sin(angle);
    float c = cos(angle);
    pos.xz = mat2(c, -s, s, c) * pos.xz;

    float wave = sin(aRadius * 1.45 - uTime * 3.8) * 0.5 + 0.5;
    float shockwave = exp(-abs(aRadius - (1.0 - uBeat) * 16.0) * 0.6) * uBeat * 2.4;
    float radialScale = 1.0 + uBass * 0.48 + shockwave * 0.16 + wave * uBass * 0.15;
    pos *= radialScale;

    pos.x += sin(uTime * 1.9 + aPhase * 6.2831 + pos.y * 0.35) * (0.25 + uMid * 0.9) * uTurbulence;
    pos.y += cos(uTime * 1.6 + aRandom * 6.2831 + pos.x * 0.35) * (0.25 + uTreble * 1.1) * uTurbulence;
    pos.z += sin(uTime * 1.4 + aPhase * 4.0 + pos.x * 0.25) * (0.25 + uMid * 0.7) * uTurbulence;

    if (uPointerActive > 0.01 && uForceStrength > 0.01) {
      vec3 toPointer = pos - uPointer;
      float dist = length(toPointer) + 0.001;
      float influence = exp(-dist * 0.16) * uPointerActive * uForceStrength;
      float forceDir = mix(4.2, -5.2, uPinch);
      vec3 dir = toPointer / dist;
      vec3 swirl = normalize(cross(dir, vec3(0.0, 1.0, 0.2)) + vec3(0.0001));
      pos += (dir * forceDir + swirl * 2.6) * influence * (0.8 + uBass * 0.6);
    }

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    float depthScale = 220.0 / max(1.5, -mvPosition.z);
    float sizeNoise = 0.55 + aRandom * 1.15;
    float energyBoost = 1.0 + uBass * 0.7 + uBeat * 0.55;
    gl_PointSize = clamp(sizeNoise * uParticleSize * energyBoost * depthScale * uPixelRatio * 0.14, 1.0, 36.0);

    vMix = clamp(aRadius / 13.0 + uMid * 0.25, 0.0, 1.0);
    vSparkle = smoothstep(0.55, 1.0, sin(uTime * 7.5 + aRandom * 40.0) * 0.5 + 0.5) * (0.4 + uTreble * 1.2);
    vAlpha = clamp(0.45 + uBass * 0.35 + shockwave * 0.35, 0.2, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uPrimary;
  uniform vec3 uSecondary;
  uniform vec3 uAccent;
  uniform float uBeat;

  varying float vMix;
  varying float vAlpha;
  varying float vSparkle;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;

    float core = smoothstep(0.5, 0.0, d);
    float glow = pow(core, 2.2);

    vec3 col = mix(uPrimary, uSecondary, vMix);
    col = mix(col, uAccent, clamp(vSparkle * 0.75 + uBeat * 0.35, 0.0, 1.0));
    col += vec3(0.35) * pow(core, 5.0);

    gl_FragColor = vec4(col, glow * vAlpha);
  }
`;

export class ParticleNebulaScene implements VisualScene {
  public readonly id = 'nebula' as const;
  private group = new THREE.Group();
  private material: THREE.ShaderMaterial | null = null;
  private sceneRef: THREE.Scene | null = null;
  private animTime = 0;

  public init(scene: THREE.Scene): void {
    this.sceneRef = scene;

    const geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(PARTICLE_COUNT * 3);
    const randoms = new Float32Array(PARTICLE_COUNT);
    const radii = new Float32Array(PARTICLE_COUNT);
    const phases = new Float32Array(PARTICLE_COUNT);

    const arms = 5;
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const i3 = i * 3;
      const isHalo = i > PARTICLE_COUNT * 0.76;

      if (isHalo) {
        const r = 6.5 + Math.random() * 8.5;
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        positions[i3] = r * Math.sin(phi) * Math.cos(theta);
        positions[i3 + 1] = r * Math.sin(phi) * Math.sin(theta) * 0.65;
        positions[i3 + 2] = r * Math.cos(phi);
        radii[i] = r;
      } else {
        const r = Math.pow(Math.random(), 0.72) * 12.5;
        const armAngle = ((i % arms) / arms) * Math.PI * 2;
        const spinAngle = r * 0.42;
        const scatter = (Math.random() - 0.5) * (0.6 + r * 0.16);
        const angle = armAngle + spinAngle + scatter;

        positions[i3] = Math.cos(angle) * r + (Math.random() - 0.5) * 0.8;
        positions[i3 + 1] = (Math.random() - 0.5) * (2.6 - r * 0.12);
        positions[i3 + 2] = Math.sin(angle) * r + (Math.random() - 0.5) * 0.8;
        radii[i] = r;
      }

      randoms[i] = Math.random();
      phases[i] = Math.random() * Math.PI * 2;
    }

    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aRandom', new THREE.BufferAttribute(randoms, 1));
    geometry.setAttribute('aRadius', new THREE.BufferAttribute(radii, 1));
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

    this.material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uBass: { value: 0 },
        uMid: { value: 0 },
        uTreble: { value: 0 },
        uBeat: { value: 0 },
        uParticleSize: { value: 1.0 },
        uTurbulence: { value: 1.0 },
        uForceStrength: { value: 1.0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
        uPointer: { value: new THREE.Vector3(0, 0, 0) },
        uPinch: { value: 0 },
        uPointerActive: { value: 0 },
        uPrimary: { value: new THREE.Color('#00f5ff') },
        uSecondary: { value: new THREE.Color('#a855f7') },
        uAccent: { value: new THREE.Color('#ff2a85') },
      },
    });

    const points = new THREE.Points(geometry, this.material);
    this.group.add(points);
    scene.add(this.group);
  }

  public update(
    signals: LiveSignals,
    params: Record<string, ParamValue>,
    palette: StagePalette
  ): void {
    if (!this.material) return;

    const speed = Number(params.speed ?? 1.0);
    const particleSize = Number(params.particleSize ?? 1.0);
    const turbulence = Number(params.turbulence ?? 1.0);
    const forceStrength = Number(params.forceStrength ?? 1.0);

    this.animTime += signals.deltaTime * speed;
    const u = this.material.uniforms;
    u.uTime.value = this.animTime;
    u.uBass.value = signals.bass;
    u.uMid.value = signals.mid;
    u.uTreble.value = signals.treble;
    u.uBeat.value = signals.beatIntensity;
    u.uParticleSize.value = particleSize;
    u.uTurbulence.value = turbulence;
    u.uForceStrength.value = forceStrength;

    u.uPointer.value.set(
      signals.pointer.x * 11.0,
      signals.pointer.y * 7.0,
      signals.pointer.z * 5.0
    );
    u.uPinch.value = signals.pointer.pinch;
    u.uPointerActive.value = signals.pointer.active ? 1.0 : 0.0;

    u.uPrimary.value.copy(palette.primary);
    u.uSecondary.value.copy(palette.secondary);
    u.uAccent.value.copy(palette.accent);

    this.group.rotation.x += (signals.pointer.y * 0.25 - this.group.rotation.x) * 0.06;
    this.group.rotation.y += signals.deltaTime * 0.08 * speed;
  }

  public resize(): void {
    if (this.material) {
      this.material.uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio || 1, 2);
    }
  }

  public dispose(): void {
    if (this.sceneRef) {
      this.sceneRef.remove(this.group);
    }
    disposeObject3D(this.group);
    this.group.clear();
    this.material = null;
    this.sceneRef = null;
  }
}
