import * as THREE from 'three';
import type { LiveSignals } from '../types/signals';
import type { ParamValue } from '../graph/types';
import type { StagePalette } from './palettes';
import { disposeObject3D, type VisualScene } from './types';

const SPEC_BINS = 64;
const SPEC_ROWS = 64;

const terrainVertexShader = /* glsl */ `
  uniform sampler2D uSpectrumTex;
  uniform float uTime;
  uniform float uBass;
  uniform float uMid;
  uniform float uBeat;
  uniform float uAmplitude;
  uniform float uParticleSize;
  uniform float uPixelRatio;
  uniform vec2 uPointer;
  uniform float uPinch;
  uniform float uPointerActive;

  varying float vElevation;
  varying float vDepth;
  varying vec2 vUv;

  void main() {
    vUv = uv;
    vec3 pos = position;

    float symX = abs(uv.x - 0.5) * 2.0;
    float specSample = texture2D(uSpectrumTex, vec2(symX * 0.85, uv.y)).r;

    float synthWave =
      sin(pos.x * 0.35 + uTime * 2.0) * cos(pos.y * 0.28 - uTime * 2.6) * (0.55 + uBass * 1.4);
    float elevation = (specSample * (6.2 + uBass * 3.8) + synthWave) * uAmplitude;

    if (uPointerActive > 0.01) {
      vec2 worldPtr = vec2(uPointer.x * 16.0, uPointer.y * 14.0);
      float dist = length(pos.xy - worldPtr);
      float hump = exp(-dist * dist * 0.045) * mix(3.8, -3.5, uPinch);
      elevation += hump * uPointerActive;
    }

    float edgeX = smoothstep(0.0, 0.14, uv.x) * smoothstep(1.0, 0.86, uv.x);
    float edgeY = smoothstep(0.0, 0.16, uv.y) * smoothstep(1.0, 0.82, uv.y);
    elevation *= edgeX * edgeY;

    pos.z += elevation;

    vElevation = clamp(elevation / 6.5, 0.0, 1.4);
    vDepth = uv.y;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    gl_PointSize = clamp((1.6 + vElevation * 3.8 + uBeat * 2.2) * uParticleSize * uPixelRatio, 1.0, 14.0);
  }
`;

const wireframeFragmentShader = /* glsl */ `
  uniform vec3 uPrimary;
  uniform vec3 uSecondary;
  uniform vec3 uAccent;
  uniform float uBeat;
  uniform float uTime;

  varying float vElevation;
  varying float vDepth;
  varying vec2 vUv;

  void main() {
    vec3 col = mix(uSecondary * 0.55, uPrimary, clamp(vElevation * 1.15, 0.0, 1.0));
    float pulseBand = exp(-abs(vDepth - fract(uTime * 0.65)) * 14.0) * uBeat;
    col = mix(col, uAccent, clamp(pulseBand * 1.2 + smoothstep(0.75, 1.2, vElevation), 0.0, 1.0));

    float fade = smoothstep(0.0, 0.12, vDepth) * smoothstep(1.0, 0.72, vDepth);
    float alpha = (0.32 + vElevation * 0.65 + pulseBand * 0.45) * fade;
    gl_FragColor = vec4(col, alpha);
  }
`;

const pointsFragmentShader = /* glsl */ `
  uniform vec3 uPrimary;
  uniform vec3 uAccent;
  uniform float uBeat;

  varying float vElevation;
  varying float vDepth;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;

    float glow = pow(1.0 - d * 2.0, 2.0);
    vec3 col = mix(uPrimary, uAccent, clamp(vElevation * 0.9 + uBeat * 0.4, 0.0, 1.0));
    float fade = smoothstep(0.0, 0.15, vDepth) * smoothstep(1.0, 0.75, vDepth);
    float alpha = glow * smoothstep(0.18, 0.85, vElevation + uBeat * 0.25) * fade;
    gl_FragColor = vec4(col * 1.3, alpha);
  }
`;

export class AudioTerrainScene implements VisualScene {
  public readonly id = 'terrain' as const;
  private group = new THREE.Group();
  private sceneRef: THREE.Scene | null = null;
  private spectrumData = new Uint8Array(SPEC_BINS * SPEC_ROWS);
  private spectrumTexture: THREE.DataTexture | null = null;
  private wireMat: THREE.ShaderMaterial | null = null;
  private pointsMat: THREE.ShaderMaterial | null = null;
  private animTime = 0;

  public init(scene: THREE.Scene): void {
    this.sceneRef = scene;

    this.spectrumData.fill(0);
    this.spectrumTexture = new THREE.DataTexture(
      this.spectrumData,
      SPEC_BINS,
      SPEC_ROWS,
      THREE.RedFormat,
      THREE.UnsignedByteType
    );
    this.spectrumTexture.magFilter = THREE.LinearFilter;
    this.spectrumTexture.minFilter = THREE.LinearFilter;
    this.spectrumTexture.needsUpdate = true;

    const geometry = new THREE.PlaneGeometry(36, 32, 88, 72);

    const sharedUniforms = {
      uSpectrumTex: { value: this.spectrumTexture },
      uTime: { value: 0 },
      uBass: { value: 0 },
      uMid: { value: 0 },
      uBeat: { value: 0 },
      uAmplitude: { value: 1.0 },
      uParticleSize: { value: 1.0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      uPointer: { value: new THREE.Vector2(0, 0) },
      uPinch: { value: 0 },
      uPointerActive: { value: 0 },
      uPrimary: { value: new THREE.Color('#00f5ff') },
      uSecondary: { value: new THREE.Color('#a855f7') },
      uAccent: { value: new THREE.Color('#ff2a85') },
    };

    this.wireMat = new THREE.ShaderMaterial({
      vertexShader: terrainVertexShader,
      fragmentShader: wireframeFragmentShader,
      wireframe: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: sharedUniforms,
    });

    this.pointsMat = new THREE.ShaderMaterial({
      vertexShader: terrainVertexShader,
      fragmentShader: pointsFragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: sharedUniforms,
    });

    const wireMesh = new THREE.Mesh(geometry, this.wireMat);
    wireMesh.rotation.x = -Math.PI * 0.44;
    wireMesh.position.y = -4.2;

    const summitPoints = new THREE.Points(geometry, this.pointsMat);
    summitPoints.rotation.x = -Math.PI * 0.44;
    summitPoints.position.y = -4.18;

    this.group.add(wireMesh);
    this.group.add(summitPoints);
    scene.add(this.group);
  }

  public update(
    signals: LiveSignals,
    params: Record<string, ParamValue>,
    palette: StagePalette
  ): void {
    if (!this.wireMat || !this.spectrumTexture) return;

    const speed = Number(params.speed ?? 1.0);
    const amplitude = Number(params.amplitude ?? 1.0);
    const particleSize = Number(params.particleSize ?? 1.0);

    this.animTime += signals.deltaTime * speed;

    this.spectrumData.copyWithin(SPEC_BINS, 0, SPEC_BINS * (SPEC_ROWS - 1));
    const freq = signals.frequencyData;
    const step = Math.max(1, Math.floor((freq.length * 0.55) / SPEC_BINS));
    for (let x = 0; x < SPEC_BINS; x++) {
      const sample = freq[Math.min(freq.length - 1, x * step)] ?? 0;
      this.spectrumData[x] = sample;
    }
    this.spectrumTexture.needsUpdate = true;

    const u = this.wireMat.uniforms;
    u.uTime.value = this.animTime;
    u.uBass.value = signals.bass;
    u.uMid.value = signals.mid;
    u.uBeat.value = signals.beatIntensity;
    u.uAmplitude.value = amplitude;
    u.uParticleSize.value = particleSize;
    u.uPointer.value.set(signals.pointer.x, signals.pointer.y);
    u.uPinch.value = signals.pointer.pinch;
    u.uPointerActive.value = signals.pointer.active ? 1.0 : 0.0;

    u.uPrimary.value.copy(palette.primary);
    u.uSecondary.value.copy(palette.secondary);
    u.uAccent.value.copy(palette.accent);

    this.group.rotation.y += (signals.pointer.x * 0.14 - this.group.rotation.y) * 0.05;
  }

  public resize(): void {
    if (this.wireMat) {
      this.wireMat.uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio || 1, 2);
    }
  }

  public dispose(): void {
    if (this.sceneRef) {
      this.sceneRef.remove(this.group);
    }
    disposeObject3D(this.group);
    this.group.clear();
    if (this.spectrumTexture) {
      this.spectrumTexture.dispose();
      this.spectrumTexture = null;
    }
    this.wireMat = null;
    this.pointsMat = null;
    this.sceneRef = null;
  }
}
