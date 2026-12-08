import * as THREE from 'three';
import type { LiveSignals } from '../types/signals';
import type { ParamValue } from '../graph/types';
import type { StagePalette } from './palettes';
import { disposeObject3D, type VisualScene } from './types';

/**
 * ConcertStageRigScene ('gen-stage-rig'):
 * Replicates a full Notch Concert Touring Mainstage 3D Environment wrapping the live IMAG performer:
 * 1. Overhead Truss & 8 Volumetric Spotlight Cones sweeping across the stage
 * 2. Left & Right Vertical LED Totem Towers (16 segmented audio/motion-reactive light bars)
 * 3. Concert Stage Reflective Grid Floor + Concentric Stage Cyber Rings under the performer
 * 4. Overhead Vector Laser Fan Array slicing through the upper atmosphere
 * 5. Mainstage IMAG Portal Frame
 */
export class ConcertStageRigScene implements VisualScene {
  public readonly id = 'stage-rig' as const;
  private root = new THREE.Group();
  private sceneRef: THREE.Scene | null = null;

  private spotlights: THREE.Mesh[] = [];
  private spotMats: THREE.MeshBasicMaterial[] = [];

  private totemBars: THREE.Mesh[] = [];
  private totemMats: THREE.MeshBasicMaterial[] = [];

  private floorRings: THREE.Mesh[] = [];
  private floorRingMats: THREE.MeshBasicMaterial[] = [];
  private floorGridMat: THREE.LineBasicMaterial | null = null;

  private laserFanGroup = new THREE.Group();
  private laserMat: THREE.LineBasicMaterial | null = null;
  private animTime = 0;

  public init(scene: THREE.Scene): void {
    this.sceneRef = scene;

    // 1. Stage Floor Perspective Grid & Concentric Cyber Rings (y = -6.8)
    const floorY = -6.8;
    const gridGeo = new THREE.BufferGeometry();
    const gridVerts: number[] = [];
    const halfSize = 26;
    const divisions = 26;
    const step = (halfSize * 2) / divisions;
    for (let i = 0; i <= divisions; i++) {
      const v = -halfSize + i * step;
      // X lines
      gridVerts.push(-halfSize, floorY, v, halfSize, floorY, v);
      // Z lines
      gridVerts.push(v, floorY, -halfSize, v, floorY, halfSize);
    }
    gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(gridVerts, 3));
    this.floorGridMat = new THREE.LineBasicMaterial({
      color: '#A8BBD6',
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
    });
    const gridLines = new THREE.LineSegments(gridGeo, this.floorGridMat);
    this.root.add(gridLines);

    // Concentric glowing stage deck rings under the performer
    this.floorRings = [];
    this.floorRingMats = [];
    const radii = [5.5, 8.2, 11.5, 15.2];
    for (let i = 0; i < radii.length; i++) {
      const rGeo = new THREE.RingGeometry(radii[i], radii[i] + 0.09, 64);
      const rMat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? '#FF5900' : '#A8BBD6',
        transparent: true,
        opacity: 0.38,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const rMesh = new THREE.Mesh(rGeo, rMat);
      rMesh.rotation.x = -Math.PI / 2;
      rMesh.position.set(0, floorY + 0.02, -1.5);
      this.root.add(rMesh);
      this.floorRings.push(rMesh);
      this.floorRingMats.push(rMat);
    }

    // 2. Mainstage IMAG Portal Frame around the Performer (z = -0.6)
    const portalGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(18.4, 14.2, 0.4));
    const portalLines = new THREE.LineSegments(
      portalGeo,
      new THREE.LineBasicMaterial({
        color: '#FF5900',
        transparent: true,
        opacity: 0.45,
        blending: THREE.AdditiveBlending,
      })
    );
    portalLines.position.set(0, 0, -0.5);
    this.root.add(portalLines);

    // 3. Left & Right Vertical Concert LED Totem Columns (16 segmented light bars)
    this.totemBars = [];
    this.totemMats = [];
    const barGeo = new THREE.BoxGeometry(0.55, 1.05, 0.35);
    const rows = 8;
    for (const side of [-1, 1]) {
      const colX = side * 11.4;
      for (let r = 0; r < rows; r++) {
        const barY = -5.2 + r * 1.5;
        const mat = new THREE.MeshBasicMaterial({
          color: '#FF5900',
          transparent: true,
          opacity: 0.65,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const bar = new THREE.Mesh(barGeo, mat);
        bar.position.set(colX, barY, -1.2);
        this.root.add(bar);
        this.totemBars.push(bar);
        this.totemMats.push(mat);
      }
    }

    // 4. Overhead Truss & 6 Volumetric Spotlight Cones (y = 8.5 pointing down)
    this.spotlights = [];
    this.spotMats = [];
    const coneGeo = new THREE.ConeGeometry(3.2, 16.5, 24, 1, true);
    // Shift cone pivot to its apex at the top truss
    coneGeo.translate(0, -8.25, 0);

    const spotCount = 6;
    for (let i = 0; i < spotCount; i++) {
      const t = (i / (spotCount - 1)) * 2 - 1; // [-1, 1]
      const mat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? '#FF5900' : '#A8BBD6',
        transparent: true,
        opacity: 0.09,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const cone = new THREE.Mesh(coneGeo, mat);
      cone.position.set(t * 10.5, 8.2, -2.2);
      this.root.add(cone);
      this.spotlights.push(cone);
      this.spotMats.push(mat);
    }

    // 5. Overhead Vector Laser Fan Array
    const laserGeo = new THREE.BufferGeometry();
    const laserVerts: number[] = [];
    const rayCount = 18;
    for (let i = 0; i < rayCount; i++) {
      const angle = ((i / (rayCount - 1)) - 0.5) * 1.85;
      const endX = Math.sin(angle) * 22.0;
      const endY = -4.0 + Math.cos(angle) * -4.0;
      const endZ = 6.0;
      laserVerts.push(0, 7.6, -3.5, endX, endY, endZ);
    }
    laserGeo.setAttribute('position', new THREE.Float32BufferAttribute(laserVerts, 3));
    this.laserMat = new THREE.LineBasicMaterial({
      color: '#FFD8BE',
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
    });
    const laserLines = new THREE.LineSegments(laserGeo, this.laserMat);
    this.laserFanGroup.add(laserLines);
    this.root.add(this.laserFanGroup);

    scene.add(this.root);
  }

  public update(
    signals: LiveSignals,
    params: Record<string, ParamValue>,
    palette: StagePalette
  ): void {
    const beamIntensity = Number(params.beamIntensity ?? 1.0);
    const totemGain = Number(params.totemGain ?? 1.1);
    const laserSpread = Number(params.laserSpread ?? 1.0);
    const floorGlow = Number(params.floorGlow ?? 1.0);

    this.animTime += signals.deltaTime;
    const t = this.animTime;

    // 1. Animate Volumetric Spotlights sweeping toward performer & pointer
    this.spotlights.forEach((cone, idx) => {
      const phase = idx * 1.05;
      const sweepZ = Math.sin(t * 0.85 + phase) * 0.32 + signals.pointer.x * 0.25;
      const sweepX = Math.cos(t * 0.65 + phase) * 0.18;
      cone.rotation.z = sweepZ;
      cone.rotation.x = 0.12 + sweepX;

      const mat = this.spotMats[idx];
      if (mat) {
        mat.color.copy(idx % 2 === 0 ? palette.primary : palette.secondary);
        mat.opacity =
          (0.065 + signals.bass * 0.06 + Math.sin(t * 1.8 + phase) * 0.025) *
          beamIntensity;
      }
    });

    // 2. Animate Left & Right LED Totem Columns (VU meter + wave motion)
    const rows = 8;
    const motionEnergy =
      Math.hypot(signals.pointer.x, signals.pointer.y) * 0.45 +
      signals.energy * 0.85 +
      0.28;

    this.totemBars.forEach((bar, i) => {
      const rowIdx = i % rows;
      const normRow = rowIdx / rows;
      const wave = 0.5 + 0.5 * Math.sin(t * 3.2 - rowIdx * 0.55);
      const activeLevel = motionEnergy * totemGain * (0.65 + wave * 0.5);
      const lit = activeLevel >= normRow;

      const scaleX = lit ? 1.0 + wave * 0.35 : 0.65;
      bar.scale.set(scaleX, 1.0, 1.0);

      const mat = this.totemMats[i];
      if (mat) {
        mat.color.copy(normRow > 0.7 ? palette.accent : normRow > 0.35 ? palette.primary : palette.secondary);
        mat.opacity = lit ? 0.55 + wave * 0.35 : 0.12;
      }
    });

    // 3. Floor Rings & Grid
    if (this.floorGridMat) {
      this.floorGridMat.color.copy(palette.secondary);
      this.floorGridMat.opacity = 0.14 * floorGlow;
    }
    this.floorRings.forEach((ring, idx) => {
      const s = 1.0 + Math.sin(t * 1.6 - idx * 0.8) * 0.04 + signals.bass * 0.08;
      ring.scale.setScalar(s);
      const mat = this.floorRingMats[idx];
      if (mat) {
        mat.color.copy(idx % 2 === 0 ? palette.primary : palette.secondary);
        mat.opacity = (0.25 + signals.bass * 0.25) * floorGlow;
      }
    });

    // 4. Overhead Laser Fan sweep
    this.laserFanGroup.rotation.z = Math.sin(t * 0.75) * 0.22 * laserSpread;
    this.laserFanGroup.rotation.x = Math.cos(t * 0.9) * 0.15 * laserSpread;
    this.laserFanGroup.scale.set(laserSpread, 1.0, 1.0);
    if (this.laserMat) {
      this.laserMat.color.copy(palette.accent);
      this.laserMat.opacity = (0.18 + signals.treble * 0.35) * beamIntensity;
    }
  }

  public dispose(): void {
    if (this.sceneRef) {
      this.sceneRef.remove(this.root);
    }
    disposeObject3D(this.root);
    this.root.clear();
    this.laserFanGroup.clear();
    this.spotlights = [];
    this.spotMats = [];
    this.totemBars = [];
    this.totemMats = [];
    this.floorRings = [];
    this.floorRingMats = [];
    this.floorGridMat = null;
    this.laserMat = null;
    this.sceneRef = null;
  }
}
