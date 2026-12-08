import * as THREE from 'three';
import type { LiveSignals } from '../types/signals';
import type { ParamValue } from '../graph/types';
import type { StagePalette } from './palettes';
import { disposeObject3D, type VisualScene } from './types';

const coreVertexShader = /* glsl */ `
  uniform float uTime;
  uniform float uBass;
  uniform float uMid;
  uniform float uTreble;
  uniform float uBeat;
  uniform float uDistortion;

  varying vec3 vNormal;
  varying vec3 vViewDir;
  varying float vDisplace;

  float gyroid(vec3 p) {
    return dot(sin(p), cos(p.yzx));
  }

  void main() {
    vec3 n = normalize(normal);
    float n1 = gyroid(position * 1.15 + vec3(uTime * 1.4, -uTime * 1.1, uTime * 0.8));
    float n2 = gyroid(position * 2.4 - vec3(uTime * 2.2)) * 0.5;
    float displacement = (n1 * (0.28 + uMid * 1.15) + n2 * (0.12 + uTreble * 0.95)) * uDistortion;
    displacement += uBass * 0.45 + uBeat * 0.42;

    vec3 displaced = position + n * displacement;
    vDisplace = displacement;

    vec4 worldPos = modelMatrix * vec4(displaced, 1.0);
    vec4 mvPos = viewMatrix * worldPos;
    vNormal = normalize(normalMatrix * n);
    vViewDir = normalize(-mvPos.xyz);

    gl_Position = projectionMatrix * mvPos;
  }
`;

const coreFragmentShader = /* glsl */ `
  uniform vec3 uPrimary;
  uniform vec3 uSecondary;
  uniform vec3 uAccent;
  uniform float uBeat;
  uniform float uStrobe;

  varying vec3 vNormal;
  varying vec3 vViewDir;
  varying float vDisplace;

  void main() {
    float fresnel = pow(1.0 - max(dot(normalize(vNormal), normalize(vViewDir)), 0.0), 2.4);
    vec3 baseCol = mix(uSecondary * 0.45, uPrimary, clamp(vDisplace * 0.65 + 0.35, 0.0, 1.0));
    vec3 rimCol = mix(uPrimary, uAccent, clamp(uBeat * 0.85, 0.0, 1.0));

    vec3 finalCol = baseCol + rimCol * fresnel * (1.5 + uBeat * 1.4);
    finalCol += vec3(1.0) * uStrobe * 0.85;

    gl_FragColor = vec4(finalCol, 0.95);
  }
`;

export class StageCoreScene implements VisualScene {
  public readonly id = 'core' as const;
  private root = new THREE.Group();
  private ringsGroup = new THREE.Group();
  private beamsGroup = new THREE.Group();
  private sceneRef: THREE.Scene | null = null;

  private coreMat: THREE.ShaderMaterial | null = null;
  private cageMat: THREE.MeshBasicMaterial | null = null;
  private ringMats: THREE.MeshBasicMaterial[] = [];
  private rings: THREE.Mesh[] = [];
  private beamMat: THREE.MeshBasicMaterial | null = null;
  private sparksMat: THREE.PointsMaterial | null = null;
  private sparks: THREE.Points | null = null;

  private animTime = 0;
  private spinBoost = 0;

  public init(scene: THREE.Scene): void {
    this.sceneRef = scene;

    const coreGeo = new THREE.IcosahedronGeometry(2.7, 5);
    this.coreMat = new THREE.ShaderMaterial({
      vertexShader: coreVertexShader,
      fragmentShader: coreFragmentShader,
      transparent: true,
      uniforms: {
        uTime: { value: 0 },
        uBass: { value: 0 },
        uMid: { value: 0 },
        uTreble: { value: 0 },
        uBeat: { value: 0 },
        uDistortion: { value: 1.0 },
        uStrobe: { value: 0 },
        uPrimary: { value: new THREE.Color('#00f5ff') },
        uSecondary: { value: new THREE.Color('#a855f7') },
        uAccent: { value: new THREE.Color('#ff2a85') },
      },
    });
    const coreMesh = new THREE.Mesh(coreGeo, this.coreMat);
    this.root.add(coreMesh);

    const cageGeo = new THREE.IcosahedronGeometry(3.55, 1);
    this.cageMat = new THREE.MeshBasicMaterial({
      color: '#00f5ff',
      wireframe: true,
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const cageMesh = new THREE.Mesh(cageGeo, this.cageMat);
    this.root.add(cageMesh);

    const ringConfigs = [
      { radius: 4.8, tube: 0.055, tiltX: 0.6, tiltY: 0.2 },
      { radius: 5.9, tube: 0.045, tiltX: -0.9, tiltY: 0.7 },
      { radius: 7.1, tube: 0.04, tiltX: 1.25, tiltY: -0.5 },
      { radius: 8.4, tube: 0.032, tiltX: 0.25, tiltY: 1.1 },
    ];
    this.ringMats = [];
    this.rings = [];

    for (const cfg of ringConfigs) {
      const geo = new THREE.TorusGeometry(cfg.radius, cfg.tube, 12, 96);
      const mat = new THREE.MeshBasicMaterial({
        color: '#00f5ff',
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.rotation.set(cfg.tiltX, cfg.tiltY, 0);
      this.ringsGroup.add(mesh);
      this.rings.push(mesh);
      this.ringMats.push(mat);
    }
    this.root.add(this.ringsGroup);

    const beamGeo = new THREE.CylinderGeometry(0.018, 0.06, 9.5, 6, 1, true);
    this.beamMat = new THREE.MeshBasicMaterial({
      color: '#ff2a85',
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const beamCount = 12;
    for (let i = 0; i < beamCount; i++) {
      const angle = (i / beamCount) * Math.PI * 2;
      const beam = new THREE.Mesh(beamGeo, this.beamMat);
      beam.position.set(Math.cos(angle) * 5.6, Math.sin(angle) * 5.6, 0);
      beam.rotation.z = angle - Math.PI / 2;
      this.beamsGroup.add(beam);
    }
    this.root.add(this.beamsGroup);

    const sparkCount = 1800;
    const sparkGeo = new THREE.BufferGeometry();
    const sparkPos = new Float32Array(sparkCount * 3);
    for (let i = 0; i < sparkCount; i++) {
      const r = 4.5 + Math.random() * 11.5;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      sparkPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      sparkPos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      sparkPos[i * 3 + 2] = r * Math.cos(phi);
    }
    sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
    this.sparksMat = new THREE.PointsMaterial({
      color: '#ffffff',
      size: 0.085,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sparks = new THREE.Points(sparkGeo, this.sparksMat);
    this.root.add(this.sparks);

    scene.add(this.root);
  }

  public update(
    signals: LiveSignals,
    params: Record<string, ParamValue>,
    palette: StagePalette
  ): void {
    if (!this.coreMat) return;

    const speed = Number(params.speed ?? 1.0);
    const distortion = Number(params.distortion ?? 1.0);
    const ringSpread = Number(params.ringSpread ?? 1.0);
    const particleSize = Number(params.particleSize ?? 1.0);

    const dt = signals.deltaTime;
    this.animTime += dt * speed;

    if (signals.beat || signals.manualPulse > 0.85) {
      this.spinBoost = Math.min(3.5, this.spinBoost + 1.4);
    }
    this.spinBoost *= Math.exp(-dt * 4.5);

    const strobe = Math.max(
      signals.manualPulse,
      signals.beatIntensity > 0.72 ? (signals.beatIntensity - 0.72) * 3.2 : 0
    );

    const u = this.coreMat.uniforms;
    u.uTime.value = this.animTime;
    u.uBass.value = signals.bass;
    u.uMid.value = signals.mid;
    u.uTreble.value = signals.treble;
    u.uBeat.value = signals.beatIntensity;
    u.uDistortion.value = distortion;
    u.uStrobe.value = strobe;
    u.uPrimary.value.copy(palette.primary);
    u.uSecondary.value.copy(palette.secondary);
    u.uAccent.value.copy(palette.accent);

    if (this.cageMat) {
      this.cageMat.color.copy(strobe > 0.35 ? palette.accent : palette.primary);
      this.cageMat.opacity = 0.28 + signals.mid * 0.45 + strobe * 0.35;
    }

    const speedMult = (0.45 + this.spinBoost) * speed;
    this.rings.forEach((ring, idx) => {
      const dir = idx % 2 === 0 ? 1 : -1;
      ring.rotation.x += dt * (0.35 + idx * 0.14) * speedMult * dir;
      ring.rotation.y += dt * (0.48 - idx * 0.08) * speedMult * -dir;
      ring.rotation.z += dt * 0.22 * speedMult;

      const band = idx === 0 ? signals.bass : idx === 1 ? signals.mid : signals.treble;
      const scale = ringSpread * (1.0 + band * 0.24 + signals.beatIntensity * 0.12);
      ring.scale.setScalar(scale);

      const mat = this.ringMats[idx];
      if (mat) {
        mat.color.copy(idx % 2 === 0 ? palette.primary : palette.secondary);
        if (strobe > 0.4) {
          mat.color.lerp(palette.accent, strobe);
        }
        mat.opacity = 0.45 + band * 0.4 + strobe * 0.25;
      }
    });

    this.beamsGroup.rotation.z += dt * (0.3 + this.spinBoost * 0.8) * speed;
    const beamScale = 0.85 + signals.bass * 0.4 + signals.beatIntensity * 0.55;
    this.beamsGroup.scale.setScalar(beamScale);
    if (this.beamMat) {
      this.beamMat.color.copy(palette.accent);
      this.beamMat.opacity = 0.08 + signals.treble * 0.28 + strobe * 0.55;
    }

    if (this.sparks && this.sparksMat) {
      this.sparks.rotation.y -= dt * 0.16 * speed;
      this.sparks.rotation.x += dt * 0.08 * speed;
      this.sparksMat.size = (0.065 + signals.treble * 0.05) * particleSize;
      this.sparksMat.color.copy(palette.primary).lerp(palette.accent, signals.beatIntensity * 0.5);
    }

    const targetRotY = signals.pointer.x * 0.65;
    const targetRotX = -signals.pointer.y * 0.45;
    this.root.rotation.y += (targetRotY - this.root.rotation.y) * 0.08;
    this.root.rotation.x += (targetRotX - this.root.rotation.x) * 0.08;
    this.root.scale.setScalar(1.0 + signals.pointer.pinch * 0.18);
  }

  public dispose(): void {
    if (this.sceneRef) {
      this.sceneRef.remove(this.root);
    }
    disposeObject3D(this.root);
    this.root.clear();
    this.ringsGroup.clear();
    this.beamsGroup.clear();
    this.ringMats = [];
    this.rings = [];
    this.coreMat = null;
    this.cageMat = null;
    this.beamMat = null;
    this.sparksMat = null;
    this.sparks = null;
    this.sceneRef = null;
  }
}
