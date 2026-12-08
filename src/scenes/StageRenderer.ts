import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { AfterimagePass } from 'three/examples/jsm/postprocessing/AfterimagePass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { HalftonePass } from 'three/examples/jsm/postprocessing/HalftonePass.js';
import { FilmPass } from 'three/examples/jsm/postprocessing/FilmPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { MirrorShader } from 'three/examples/jsm/shaders/MirrorShader.js';
import { SobelOperatorShader } from 'three/examples/jsm/shaders/SobelOperatorShader.js';
import type { LiveSignals, PaletteId } from '../types/signals';
import type { EvaluatedStageFrame, NodeType } from '../graph/types';
import { STAGE_PALETTES } from './palettes';
import type { VisualScene } from './types';
import { ParticleNebulaScene } from './ParticleNebulaScene';
import { AudioTerrainScene } from './AudioTerrainScene';
import { StageCoreScene } from './StageCoreScene';
import { ClonerScene } from './ClonerScene';
import { PerformerMotionScene } from './PerformerMotionScene';
import { BodyParticleEmitterScene } from './BodyParticleEmitterScene';
import { ConcertStageRigScene } from './ConcertStageRigScene';
import { Stage3DManager } from './Stage3DManager';
import { NotchDeformerEngine } from './NotchDeformerEngine';
import { createStagePostFXPass } from './StagePostFXPass';

export type StageCameraPreset = 'front' | 'perspective' | 'top' | 'side' | 'reset';

/**
 * Notch-aligned Multi-Layer Three.js StageRenderer.
 * - Composes 3D Studio PBR Models + Notch GPU Vertex Deformers + Performer IMAG + 3D Generators
 * - Directly integrates official Three.js jsm Post-Processing Passes & Shaders with a
 *   zero-overhead direct-render fast path when no post-FX passes are enabled.
 */
export class StageRenderer {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private composer: EffectComposer;
  private afterimagePass: AfterimagePass;
  private bloomPass: UnrealBloomPass;
  private halftonePass: HalftonePass;
  private filmPass: FilmPass;
  private mirrorPass: ShaderPass;
  private sobelPass: ShaderPass;
  private postFXPass: ShaderPass;

  private activeGenerators = new Map<string, VisualScene>();
  public readonly deformerEngine: NotchDeformerEngine;
  public readonly stage3D: Stage3DManager;
  private videoEl: HTMLVideoElement | null = null;
  private customMediaEl: HTMLVideoElement | HTMLImageElement | null = null;
  private remotePhoneBitmap: ImageBitmap | null = null;
  private bgColor = new THREE.Color('#060608');
  private studioBgColor = new THREE.Color('#060608');
  private lastStudioBgHex = '#060608';
  private flashColor = new THREE.Color('#ffffff');

  private orbitYaw = 0.32;
  private orbitPitch = 0.22;
  private orbitDistance = 16.0;
  private isOrbiting = false;
  private lastOrbitX = 0;
  private lastOrbitY = 0;

  private currentRenderScale = 0.85;
  private lastRenderWidth = 0;
  private lastRenderHeight = 0;

  private readonly onContextMenu: (e: MouseEvent) => void;
  private readonly onPointerDown: (e: PointerEvent) => void;
  private readonly onPointerMove: (e: PointerEvent) => void;
  private readonly onPointerUp: () => void;
  private readonly onWheel: (e: WheelEvent) => void;

  constructor(container: HTMLElement, onStage3DChange?: () => void) {
    this.container = container;
    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    this.lastRenderWidth = width;
    this.lastRenderHeight = height;

    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
      depth: true,
    });
    // Start at efficient 0.85x scale so even 4K/5K displays immediately lock 45-60 FPS (user-adjustable up to 1.5x)
    this.renderer.setPixelRatio(this.currentRenderScale);
    this.renderer.setSize(width, height);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = this.bgColor;

    this.camera = new THREE.PerspectiveCamera(60, width / height, 0.1, 220);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));

    // 1. Official Three.js AfterimagePass (Motion Trail)
    this.afterimagePass = new AfterimagePass(0.7);
    this.afterimagePass.enabled = false;
    this.composer.addPass(this.afterimagePass);

    // 2. Official Three.js SobelOperatorShader Pass
    this.sobelPass = new ShaderPass(SobelOperatorShader);
    this.sobelPass.uniforms['resolution'].value.set(width, height);
    this.sobelPass.enabled = false;
    this.composer.addPass(this.sobelPass);

    // 3. Official Three.js HalftonePass
    this.halftonePass = new HalftonePass({
      shape: 1,
      radius: 6,
      rotateR: Math.PI / 12,
      rotateB: (Math.PI / 12) * 2,
      rotateG: (Math.PI / 12) * 3,
      scatter: 0.2,
      blending: 0.85,
      blendingMode: 1,
      greyscale: false,
    });
    this.halftonePass.enabled = false;
    this.composer.addPass(this.halftonePass);

    // 4. Official Three.js MirrorShader Pass
    this.mirrorPass = new ShaderPass(MirrorShader);
    this.mirrorPass.enabled = false;
    this.composer.addPass(this.mirrorPass);

    // 5. Official Three.js UnrealBloomPass (Half-Res for 4x lower GPU fill-rate & locked 45-60 FPS!)
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(64, Math.floor(width * 0.5)), Math.max(64, Math.floor(height * 0.5))),
      0.1,
      0.35,
      0.45
    );
    this.composer.addPass(this.bloomPass);

    // 6. Official Three.js FilmPass
    this.filmPass = new FilmPass(0.45, false);
    this.filmPass.enabled = false;
    this.composer.addPass(this.filmPass);

    // 7. Combined Kaleidoscope / Chromatic / Glitch Pass
    this.postFXPass = createStagePostFXPass();
    this.composer.addPass(this.postFXPass);

    this.composer.addPass(new OutputPass());

    // Initialize Notch GPU Vertex Deformer Engine BEFORE Stage3DManager so every PBR material gets patched
    this.deformerEngine = new NotchDeformerEngine();

    // Initialize Empty Obsidian 3D Studio Scene Builder & PBR Model Manager
    this.stage3D = new Stage3DManager(
      this.renderer,
      this.scene,
      this.camera,
      this.deformerEngine,
      onStage3DChange
    );

    const dom = this.renderer.domElement;
    this.onContextMenu = (e: MouseEvent) => e.preventDefault();
    this.onPointerDown = (e: PointerEvent) => {
      if (this.stage3D.isGizmoDragging()) return;
      if (e.button === 2 || (e.button === 0 && e.altKey)) {
        this.isOrbiting = true;
        this.lastOrbitX = e.clientX;
        this.lastOrbitY = e.clientY;
      }
    };
    this.onPointerMove = (e: PointerEvent) => {
      if (!this.isOrbiting) return;
      const dx = e.clientX - this.lastOrbitX;
      const dy = e.clientY - this.lastOrbitY;
      this.lastOrbitX = e.clientX;
      this.lastOrbitY = e.clientY;
      this.orbitYaw -= dx * 0.006;
      this.orbitPitch = Math.max(-1.1, Math.min(1.1, this.orbitPitch + dy * 0.006));
    };
    this.onPointerUp = () => {
      this.isOrbiting = false;
    };
    this.onWheel = (e: WheelEvent) => {
      if (e.target !== dom) return;
      this.orbitDistance = Math.max(8, Math.min(36, this.orbitDistance + e.deltaY * 0.012));
    };

    dom.addEventListener('contextmenu', this.onContextMenu);
    dom.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    dom.addEventListener('wheel', this.onWheel, { passive: true });
  }

  public setCameraPreset(preset: StageCameraPreset): void {
    switch (preset) {
      case 'front':
        this.orbitYaw = 0;
        this.orbitPitch = 0.06;
        this.orbitDistance = 15.5;
        break;
      case 'perspective':
        this.orbitYaw = 0.58;
        this.orbitPitch = 0.34;
        this.orbitDistance = 16.5;
        break;
      case 'top':
        this.orbitYaw = 0;
        this.orbitPitch = 1.08;
        this.orbitDistance = 18.5;
        break;
      case 'side':
        this.orbitYaw = 1.57;
        this.orbitPitch = 0.1;
        this.orbitDistance = 16.0;
        break;
      case 'reset':
      default:
        this.orbitYaw = 0.32;
        this.orbitPitch = 0.22;
        this.orbitDistance = 16.0;
        break;
    }
  }

  public resetCamera(): void {
    this.setCameraPreset('reset');
  }

  public setRenderScale(scale: number): void {
    const nextScale = Math.max(0.45, Math.min(1.5, +scale.toFixed(2)));
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    if (
      Math.abs(this.currentRenderScale - nextScale) < 0.005 &&
      width === this.lastRenderWidth &&
      height === this.lastRenderHeight
    ) {
      return;
    }
    this.currentRenderScale = nextScale;
    this.lastRenderWidth = width;
    this.lastRenderHeight = height;
    this.renderer.setPixelRatio(nextScale);
    this.renderer.setSize(width, height);
    this.composer.setSize(width, height);
    this.bloomPass.setSize(
      Math.max(64, Math.floor(width * 0.5)),
      Math.max(64, Math.floor(height * 0.5))
    );
  }

  public setVideoElement(videoEl: HTMLVideoElement | null): void {
    this.videoEl = videoEl;
    for (const sceneObj of this.activeGenerators.values()) {
      if (sceneObj instanceof PerformerMotionScene) {
        sceneObj.setVideoElement(videoEl);
      }
    }
  }

  public setCustomMediaElement(mediaEl: HTMLVideoElement | HTMLImageElement | null): void {
    this.customMediaEl = mediaEl;
    for (const sceneObj of this.activeGenerators.values()) {
      if (sceneObj instanceof PerformerMotionScene) {
        sceneObj.setCustomMediaElement(mediaEl);
      }
    }
  }

  public setRemotePhoneBitmap(bitmap: ImageBitmap | null): void {
    this.remotePhoneBitmap = bitmap;
    for (const sceneObj of this.activeGenerators.values()) {
      if (sceneObj instanceof PerformerMotionScene) {
        sceneObj.setRemotePhoneBitmap(bitmap);
      }
    }
  }

  private instantiateGenerator(type: NodeType): VisualScene | null {
    switch (type) {
      case 'gen-nebula':
        return new ParticleNebulaScene();
      case 'gen-terrain':
        return new AudioTerrainScene();
      case 'gen-core':
        return new StageCoreScene();
      case 'gen-cloner':
        return new ClonerScene();
      case 'gen-stage-rig':
        return new ConcertStageRigScene();
      case 'gen-performer': {
        const p = new PerformerMotionScene(this.videoEl);
        p.setCustomMediaElement(this.customMediaEl);
        p.setRemotePhoneBitmap(this.remotePhoneBitmap);
        return p;
      }
      case 'gen-body-emitter':
        return new BodyParticleEmitterScene();
      default:
        return null;
    }
  }

  public render(
    signals: LiveSignals,
    frame: EvaluatedStageFrame,
    paletteId: PaletteId
  ): void {
    const palette = STAGE_PALETTES[paletteId];

    // Update GPU Notch Deformers (3D PBR meshes, Falloff Gizmo, and Performer snapshot)
    this.deformerEngine.update(
      frame.deformers ?? [],
      signals,
      this.stage3D.getSelectedId(),
      this.scene
    );

    const wantedIds = new Set<string>();
    for (const gen of frame.generators) {
      wantedIds.add(gen.node.id);
      if (!this.activeGenerators.has(gen.node.id)) {
        const instance = this.instantiateGenerator(gen.node.type);
        if (instance) {
          instance.init(this.scene);
          this.activeGenerators.set(gen.node.id, instance);
        }
      }
    }

    for (const [id, sceneObj] of this.activeGenerators.entries()) {
      if (!wantedIds.has(id)) {
        sceneObj.dispose();
        this.activeGenerators.delete(id);
      }
    }

    const depthFxVals = frame.postfx['fx-depth-channel']?.values;
    const globalParticleDensity = Number(frame.root?.values.globalParticleDensity ?? 1.0);
    const performerDeform = this.deformerEngine.getPerformerDeformParams();

    // Ensure PerformerMotionScene updates BEFORE BodyParticleEmitterScene so the shared AI mask/depth texture is fresh
    for (const gen of frame.generators) {
      if (gen.node.type !== 'gen-performer') continue;
      const sceneObj = this.activeGenerators.get(gen.node.id);
      if (sceneObj) {
        if (sceneObj instanceof PerformerMotionScene) {
          sceneObj.setDeformerParams?.(performerDeform);
        }
        const merged = {
          ...gen.values,
          _globalParticleDensity: globalParticleDensity,
          ...(depthFxVals
            ? {
                _depthMattingMode: depthFxVals.mattingMode,
                _depthBgRemoval: depthFxVals.bgRemoval,
                _depthMaskFeather: depthFxVals.maskFeather,
                _depthNear: depthFxVals.depthNear,
                _depthFar: depthFxVals.depthFar,
                _depthContour: depthFxVals.depthContour,
              }
            : {}),
        };
        sceneObj.update(signals, merged, palette);
      }
    }

    for (const gen of frame.generators) {
      if (gen.node.type === 'gen-performer') continue;
      const sceneObj = this.activeGenerators.get(gen.node.id);
      if (sceneObj) {
        sceneObj.update(
          signals,
          { ...gen.values, _globalParticleDensity: globalParticleDensity },
          palette
        );
      }
    }

    // Update interactive 3D PBR stage models & lights
    this.stage3D.update(signals);

    const rootVals = frame.root?.values;
    const fov = Number(rootVals?.cameraFov ?? 60);
    if (Math.abs(this.camera.fov - fov) > 0.1) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    const autoOrbit = Number(rootVals?.autoOrbit ?? 0.0);
    if (!this.isOrbiting && Math.abs(autoOrbit) > 0.001) {
      this.orbitYaw += signals.deltaTime * autoOrbit;
    }

    const strobeAmount = Number(rootVals?.strobeFlash ?? 0.0);
    const flash =
      strobeAmount > 0.01
        ? Math.min(0.35, (signals.manualPulse * 0.3 + (signals.beat ? 0.08 : 0)) * strobeAmount)
        : signals.manualPulse * 0.2;

    const studioBgHex = this.stage3D.getLightingState().bgHex;
    if (studioBgHex !== this.lastStudioBgHex) {
      this.lastStudioBgHex = studioBgHex;
      this.studioBgColor.set(studioBgHex);
    }
    if (frame.generators.length === 0) {
      this.bgColor.copy(this.studioBgColor);
    } else {
      this.bgColor.copy(this.studioBgColor).lerp(palette.bg, 0.72);
    }
    this.bgColor.lerp(this.flashColor, Math.max(0, flash));
    this.scene.background = this.bgColor;

    const dist = Math.max(6, this.orbitDistance - signals.manualPulse * 0.4);
    const cosP = Math.cos(this.orbitPitch);
    this.camera.position.set(
      Math.sin(this.orbitYaw) * cosP * dist,
      Math.sin(this.orbitPitch) * dist,
      Math.cos(this.orbitYaw) * cosP * dist
    );
    this.camera.lookAt(0, 0, 0);

    // Configure official Three.js Post-FX Passes
    const trailFx = frame.postfx['fx-trail'];
    if (trailFx) {
      const damp = Number(trailFx.values.damp ?? 0.72);
      this.afterimagePass.enabled = damp > 0.02;
      this.afterimagePass.uniforms['damp'].value = damp;
    } else {
      this.afterimagePass.enabled = false;
    }

    const sobelFx = frame.postfx['fx-sobel'];
    this.sobelPass.enabled = Boolean(sobelFx);

    const halftoneFx = frame.postfx['fx-halftone'];
    if (halftoneFx) {
      this.halftonePass.enabled = true;
      this.halftonePass.uniforms['radius'].value = Number(halftoneFx.values.radius ?? 6);
      this.halftonePass.uniforms['scatter'].value = Number(halftoneFx.values.scatter ?? 0.2);
    } else {
      this.halftonePass.enabled = false;
    }

    const mirrorFx = frame.postfx['fx-mirror'];
    if (mirrorFx) {
      this.mirrorPass.enabled = true;
      this.mirrorPass.uniforms['side'].value = Number(mirrorFx.values.side ?? 1);
    } else {
      this.mirrorPass.enabled = false;
    }

    const bloomFx = frame.postfx['fx-bloom'];
    if (bloomFx) {
      const baseStrength = Number(bloomFx.values.strength ?? 0.1);
      const totalStrength = baseStrength + signals.manualPulse * 0.35;
      this.bloomPass.enabled = totalStrength > 0.015;
      this.bloomPass.strength = totalStrength;
      this.bloomPass.radius = Number(bloomFx.values.radius ?? 0.35);
      this.bloomPass.threshold = Number(bloomFx.values.threshold ?? 0.45);
    } else {
      this.bloomPass.enabled = false;
    }

    const filmFx = frame.postfx['fx-film'];
    if (filmFx) {
      this.filmPass.enabled = true;
      const uFilm = this.filmPass.uniforms as Record<string, { value: unknown }>;
      if (uFilm['intensity']) uFilm['intensity'].value = Number(filmFx.values.intensity ?? 0.45);
      if (uFilm['grayscale']) uFilm['grayscale'].value = String(filmFx.values.grayscale) === '1';
    } else {
      this.filmPass.enabled = false;
    }

    const kaleidoFx = frame.postfx['fx-kaleidoscope'];
    const chromaFx = frame.postfx['fx-chromatic'];
    const glitchFx = frame.postfx['fx-glitch'];

    const u = this.postFXPass.uniforms;
    u.uTime.value = signals.time;

    u.uKaleidoEnabled.value = kaleidoFx ? 1.0 : 0.0;
    u.uKaleidoSides.value = Number(kaleidoFx?.values.sides ?? 6);
    u.uKaleidoAngle.value = Number(kaleidoFx?.values.angle ?? 0);

    u.uChromaticEnabled.value = chromaFx ? 1.0 : 0.0;
    u.uAberration.value = Number(chromaFx?.values.aberration ?? 0.18) + signals.manualPulse * 0.55;
    u.uHueShift.value = Number(chromaFx?.values.hueShift ?? 0);
    u.uVignette.value = Number(chromaFx?.values.vignette ?? 0.28);

    u.uGlitchEnabled.value = glitchFx ? 1.0 : 0.0;
    u.uGlitchIntensity.value = Number(glitchFx?.values.intensity ?? 0.25) + signals.manualPulse * 0.6;
    u.uScanlines.value = Number(glitchFx?.values.scanlines ?? 0.25);

    this.postFXPass.enabled = Boolean(kaleidoFx || chromaFx || glitchFx);

    const anyPostFx =
      this.afterimagePass.enabled ||
      this.sobelPass.enabled ||
      this.halftonePass.enabled ||
      this.mirrorPass.enabled ||
      this.bloomPass.enabled ||
      this.filmPass.enabled ||
      this.postFXPass.enabled;

    if (anyPostFx) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  public resize(): void {
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.lastRenderWidth = width;
    this.lastRenderHeight = height;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();

    this.renderer.setPixelRatio(this.currentRenderScale);
    this.renderer.setSize(width, height);
    this.composer.setSize(width, height);
    this.bloomPass.setSize(
      Math.max(64, Math.floor(width * 0.5)),
      Math.max(64, Math.floor(height * 0.5))
    );
    this.halftonePass.setSize(width, height);
    this.sobelPass.uniforms['resolution'].value.set(width, height);
    for (const sceneObj of this.activeGenerators.values()) {
      sceneObj.resize?.(width, height);
    }
  }

  public dispose(): void {
    const dom = this.renderer.domElement;
    dom.removeEventListener('contextmenu', this.onContextMenu);
    dom.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    dom.removeEventListener('wheel', this.onWheel);

    for (const sceneObj of this.activeGenerators.values()) {
      sceneObj.dispose();
    }
    this.activeGenerators.clear();
    this.deformerEngine.dispose(this.scene);
    this.stage3D.dispose();

    this.afterimagePass.dispose();
    this.bloomPass.dispose();
    this.halftonePass.dispose();
    this.filmPass.dispose();
    this.mirrorPass.dispose();
    this.sobelPass.dispose();
    this.postFXPass.dispose();
    this.composer.dispose();
    this.renderer.dispose();
    if (dom.parentElement === this.container) {
      this.container.removeChild(dom);
    }
  }
}
