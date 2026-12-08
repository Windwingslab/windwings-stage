import * as THREE from 'three';
import type { LiveSignals } from '../types/signals';
import type { ParamValue } from '../graph/types';
import type { StagePalette } from './palettes';
import { disposeObject3D, type VisualScene } from './types';

const INSTANCE_COUNT = 216; // 6 x 6 x 6 grid or 216 spiral/radial clones

/**
 * Notch-inspired 3D Cloner Generator using InstancedMesh (single draw call at 60 FPS).
 * Supports Box / Octahedron / Torus geometry & Spiral / Radial / Grid layouts
 * with real-time FFT wave displacement, twist, and hand/mouse magnetic repulsion.
 */
export class ClonerScene implements VisualScene {
  public readonly id = 'cloner' as const;
  private group = new THREE.Group();
  private sceneRef: THREE.Scene | null = null;

  private mesh: THREE.InstancedMesh | null = null;
  private wireMesh: THREE.InstancedMesh | null = null;
  private currentShape = 'octahedron';

  private dummy = new THREE.Object3D();
  private tempColor = new THREE.Color();
  private animTime = 0;

  public init(scene: THREE.Scene): void {
    this.sceneRef = scene;
    this.buildInstancedMeshes(this.currentShape);
    scene.add(this.group);
  }

  private createGeometry(shape: string): THREE.BufferGeometry {
    if (shape === 'box') {
      return new THREE.BoxGeometry(0.68, 0.68, 0.68);
    }
    if (shape === 'torus') {
      return new THREE.TorusGeometry(0.46, 0.14, 10, 20);
    }
    return new THREE.OctahedronGeometry(0.55, 0);
  }

  private buildInstancedMeshes(shape: string): void {
    disposeObject3D(this.group);
    this.group.clear();

    const geo = this.createGeometry(shape);

    const solidMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const wireMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      wireframe: true,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this.mesh = new THREE.InstancedMesh(geo, solidMat, INSTANCE_COUNT);
    this.wireMesh = new THREE.InstancedMesh(geo, wireMat, INSTANCE_COUNT);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.wireMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    this.group.add(this.mesh);
    this.group.add(this.wireMesh);
    this.currentShape = shape;
  }

  public update(
    signals: LiveSignals,
    params: Record<string, ParamValue>,
    palette: StagePalette
  ): void {
    const shape = String(params.shape ?? 'octahedron');
    if (shape !== this.currentShape) {
      this.buildInstancedMeshes(shape);
    }
    if (!this.mesh || !this.wireMesh) return;

    const layout = String(params.layout ?? 'spiral');
    const spread = Number(params.spread ?? 1.0);
    const twist = Number(params.twist ?? 0.85);
    const baseScale = Number(params.scale ?? 1.0);
    const speed = Number(params.speed ?? 1.0);

    this.animTime += signals.deltaTime * speed;

    const ptrX = signals.pointer.x * 9.0;
    const ptrY = signals.pointer.y * 6.0;
    const ptrActive = signals.pointer.active ? 1.0 : 0.0;
    const pinchDir = signals.pointer.pinch > 0.35 ? -1.0 : 1.0;

    const freq = signals.frequencyData;
    const maxBin = Math.max(1, Math.floor(freq.length * 0.45));

    for (let i = 0; i < INSTANCE_COUNT; i++) {
      const t = i / INSTANCE_COUNT;
      const binIdx = Math.min(maxBin - 1, Math.floor(t * maxBin));
      const spec = (freq[binIdx] ?? 0) / 255;

      let x = 0;
      let y = 0;
      let z = 0;

      if (layout === 'grid') {
        const ix = (i % 6) - 2.5;
        const iy = (Math.floor(i / 6) % 6) - 2.5;
        const iz = Math.floor(i / 36) - 2.5;
        const gap = 2.05 * spread;
        const wave = Math.sin(ix * 0.7 + iy * 0.7 + this.animTime * 2.2) * (0.4 + signals.bass * 1.4);
        x = ix * gap;
        y = iy * gap + wave;
        z = iz * gap + spec * 2.4;
      } else if (layout === 'radial') {
        const ring = Math.floor(i / 24);
        const idxInRing = i % 24;
        const radius = (2.1 + ring * 1.15) * spread * (1 + signals.bass * 0.25);
        const angle =
          (idxInRing / 24) * Math.PI * 2 +
          ring * twist * 0.45 +
          this.animTime * (0.35 + ring * 0.04) * (ring % 2 === 0 ? 1 : -1);
        x = Math.cos(angle) * radius;
        y = Math.sin(angle) * radius;
        z = (ring - 4) * 1.15 + Math.sin(angle * 3 + this.animTime * 2.5) * (0.6 + spec * 2.2);
      } else {
        // 3D Fibonacci / Cyber Helix Spiral
        const angle = i * 0.42 + this.animTime * 0.75 + t * twist * 6.0;
        const radius = (1.2 + Math.sqrt(t) * 8.6) * spread * (1 + signals.bass * 0.28);
        x = Math.cos(angle) * radius;
        y = Math.sin(angle) * radius;
        z = (t - 0.5) * 15.0 * spread + Math.sin(i * 0.25 - this.animTime * 2.6) * (0.7 + spec * 2.8);
      }

      // Apply twist rotation around Z
      const tw = z * 0.09 * twist;
      const cosT = Math.cos(tw);
      const sinT = Math.sin(tw);
      const rx = x * cosT - y * sinT;
      const ry = x * sinT + y * cosT;
      x = rx;
      y = ry;

      // Interactive Hand / Mouse magnetic field
      if (ptrActive > 0.01) {
        const dx = x - ptrX;
        const dy = y - ptrY;
        const dist = Math.hypot(dx, dy) + 0.01;
        const force = Math.exp(-dist * 0.22) * 3.2 * pinchDir * ptrActive;
        x += (dx / dist) * force;
        y += (dy / dist) * force;
      }

      const instScale =
        baseScale * (0.55 + spec * 1.1 + signals.beatIntensity * 0.45);
      this.dummy.position.set(x, y, z);
      this.dummy.rotation.set(
        this.animTime * 0.8 + i * 0.12,
        this.animTime * 1.1 + i * 0.07,
        angleSafe(x, y)
      );
      this.dummy.scale.setScalar(instScale);
      this.dummy.updateMatrix();

      this.mesh.setMatrixAt(i, this.dummy.matrix);
      this.wireMesh.setMatrixAt(i, this.dummy.matrix);

      // Per-instance gradient + beat flash
      this.tempColor
        .copy(palette.primary)
        .lerp(palette.secondary, t)
        .lerp(palette.accent, Math.min(1, spec * 0.75 + signals.beatIntensity * 0.45));

      this.mesh.setColorAt(i, this.tempColor);
      this.wireMesh.setColorAt(i, this.tempColor);
    }

    this.mesh.instanceMatrix.needsUpdate = true;
    this.wireMesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    if (this.wireMesh.instanceColor) this.wireMesh.instanceColor.needsUpdate = true;

    this.group.rotation.y += signals.deltaTime * 0.14 * speed;
    this.group.rotation.x += (signals.pointer.y * 0.35 - this.group.rotation.x) * 0.06;
  }

  public dispose(): void {
    if (this.sceneRef) {
      this.sceneRef.remove(this.group);
    }
    disposeObject3D(this.group);
    this.group.clear();
    this.mesh = null;
    this.wireMesh = null;
    this.sceneRef = null;
  }
}

function angleSafe(x: number, y: number): number {
  return Math.atan2(y, x);
}
