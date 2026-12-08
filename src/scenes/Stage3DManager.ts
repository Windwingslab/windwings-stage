import * as THREE from 'three';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { LiveSignals } from '../types/signals';
import { disposeObject3D } from './types';
import type { NotchDeformerEngine } from './NotchDeformerEngine';

export type StageModelKind =
  | 'deform-sphere'
  | 'deform-torus'
  | 'deform-plane'
  | 'deform-box'
  | 'monolith'
  | 'chrome-knot'
  | 'cyber-arch'
  | 'energy-crystal'
  | 'metallic-sphere'
  | 'stage-deck'
  | 'point-light'
  | 'spot-light'
  | 'gltf-model';

export type GizmoMode = 'translate' | 'rotate' | 'scale';

export interface StudioLightingState {
  iblIntensity: number;
  ambientIntensity: number;
  keyIntensity: number;
  keyColor: string;
  keyAzimuth: number;
  keyElevation: number;
  rimIntensity: number;
  rimColor: string;
  showGrid: boolean;
  bgHex: string;
}

export type StageSceneTemplate = 'empty' | 'plasma-sculpture' | 'windwings-stage';

export interface Stage3DActor {
  id: string;
  name: string;
  kind: StageModelKind;
  visible: boolean;
  position: [number, number, number];
  rotation: [number, number, number]; // degrees
  scale: number;
  color: string;
  metalness: number;
  roughness: number;
  emissiveIntensity: number;
  autoSpin: number;
  motionBounce: number;
}

export const ADDABLE_3D_MODELS: ReadonlyArray<{
  kind: StageModelKind;
  label: string;
  desc: string;
  group: 'deformable' | 'stage' | 'light';
}> = [
  {
    kind: 'deform-sphere',
    label: '高密液态球体',
    desc: '96×64 高密细分 PBR 球体，专为 3D Plasma 等变形器打造',
    group: 'deformable',
  },
  {
    kind: 'deform-torus',
    label: '高密环面雕塑',
    desc: '48×96 高密细分环面，适合波纹与扭曲变形',
    group: 'deformable',
  },
  {
    kind: 'deform-plane',
    label: '高密变形平面',
    desc: '96×96 双面高细分网格，适合涟漪与正弦波浪',
    group: 'deformable',
  },
  {
    kind: 'deform-box',
    label: '高密细分立方体',
    desc: '28³ 高细分立方体，适合湍流、扭曲与顶点量化',
    group: 'deformable',
  },
  {
    kind: 'stage-deck',
    label: 'PBR 舞台金属地台',
    desc: '拉丝枪灰圆形主舞台地台',
    group: 'stage',
  },
  {
    kind: 'monolith',
    label: '黑曜石金属巨柱',
    desc: '倒角 PBR 钛金属舞台柱',
    group: 'stage',
  },
  {
    kind: 'chrome-knot',
    label: '高光铬金属雕塑',
    desc: '镜面反射扭结雕塑',
    group: 'stage',
  },
  {
    kind: 'cyber-arch',
    label: '巨型金属拱门',
    desc: '环绕主舞台的 PBR 装甲拱门',
    group: 'stage',
  },
  {
    kind: 'energy-crystal',
    label: '焰橙多面晶石',
    desc: '带自发光与动作律动的立体晶石',
    group: 'stage',
  },
  {
    kind: 'metallic-sphere',
    label: '镜面液态金属球',
    desc: '高反射环境球体',
    group: 'stage',
  },
  {
    kind: 'point-light',
    label: '3D 动态点光源',
    desc: '可在空间拖拽照亮模型的真实点光源',
    group: 'light',
  },
  {
    kind: 'spot-light',
    label: '3D 聚光灯',
    desc: '带方向光锥手柄，支持位移与旋转定向打光',
    group: 'light',
  },
];

const DEFAULT_STUDIO_LIGHTING: StudioLightingState = {
  iblIntensity: 1.0,
  ambientIntensity: 0.65,
  keyIntensity: 2.4,
  keyColor: '#FFF5EC',
  keyAzimuth: 38,
  keyElevation: 48,
  rimIntensity: 1.8,
  rimColor: '#A8BBD6',
  showGrid: true,
  bgHex: '#060608',
};

const KEY_LIGHT_RADIUS = 24;

/**
 * Interactive 3D Studio Scene Builder & PBR Model Manager.
 * - Starts completely EMPTY (obsidian studio + reference 3D floor grid + controllable HDR IBL & studio lights)
 * - Official Three.js TransformControls 3-Axis XYZ Gizmo (W=Translate, E=Rotate, R=Scale)
 * - High-subdivision deformable primitives & GLTF/GLB models automatically patched for NotchDeformerEngine
 * - 1-click scene templates ('empty' | 'plasma-sculpture' | 'windwings-stage')
 */
export class Stage3DManager {
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private domElement: HTMLElement;
  private deformerEngine?: NotchDeformerEngine;

  private rootGroup = new THREE.Group();
  private actors = new Map<string, { meta: Stage3DActor; obj: THREE.Object3D; baseY: number }>();
  private selectedId: string | null = null;

  private lightingState: StudioLightingState = { ...DEFAULT_STUDIO_LIGHTING };
  private ambientLight: THREE.AmbientLight;
  private keyLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;

  private transformControls: TransformControls;
  private gizmoHelper: THREE.Object3D;
  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();
  private gltfLoader = new GLTFLoader();
  private envTexture: THREE.Texture | null = null;
  private gridHelper: THREE.GridHelper;

  private isDraggingGizmo = false;
  private pointerDownPos = { x: 0, y: 0 };
  private onChangeCallback?: () => void;

  private readonly onPointerDown: (e: PointerEvent) => void;
  private readonly onPointerUp: (e: PointerEvent) => void;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    deformerEngine?: NotchDeformerEngine,
    onChange?: () => void
  ) {
    this.scene = scene;
    this.camera = camera;
    this.domElement = renderer.domElement;
    this.deformerEngine = deformerEngine;
    this.onChangeCallback = onChange;

    // 1. Setup PBR HDR Environment Lighting (RoomEnvironment)
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    pmremGenerator.compileEquirectangularShader();
    const envScene = new RoomEnvironment();
    this.envTexture = pmremGenerator.fromScene(envScene, 0.04).texture;
    this.scene.environment = this.envTexture;
    this.scene.environmentIntensity = this.lightingState.iblIntensity;
    envScene.dispose();
    pmremGenerator.dispose();

    // Base studio directional & ambient lights for crisp PBR metallic shading
    this.ambientLight = new THREE.AmbientLight('#A8BBD6', this.lightingState.ambientIntensity);
    this.keyLight = new THREE.DirectionalLight(
      this.lightingState.keyColor,
      this.lightingState.keyIntensity
    );
    this.updateKeyLightPosition();

    this.rimLight = new THREE.DirectionalLight(
      this.lightingState.rimColor,
      this.lightingState.rimIntensity
    );
    this.rimLight.position.set(-14, 10, -10);
    this.rootGroup.add(this.ambientLight, this.keyLight, this.rimLight);

    // Clean Obsidian Studio Reference 3D Floor Grid (starts empty with 0 meshes)
    this.gridHelper = new THREE.GridHelper(48, 48, 0xff5900, 0x22252b);
    this.gridHelper.position.y = -4.2;
    const gridMats = Array.isArray(this.gridHelper.material)
      ? this.gridHelper.material
      : [this.gridHelper.material];
    for (const gm of gridMats) {
      gm.transparent = true;
      gm.opacity = 0.26;
      gm.depthWrite = false;
    }
    this.gridHelper.visible = this.lightingState.showGrid;
    this.rootGroup.add(this.gridHelper);

    this.scene.add(this.rootGroup);

    // 2. Setup Unreal Engine-style 3-Axis TransformControls Gizmo
    this.transformControls = new TransformControls(this.camera, this.domElement);
    this.transformControls.setSize(0.85);
    this.transformControls.setMode('translate');
    this.gizmoHelper = this.transformControls.getHelper();
    this.scene.add(this.gizmoHelper);

    this.transformControls.addEventListener('dragging-changed', (event) => {
      this.isDraggingGizmo = Boolean(event.value);
      if (!this.isDraggingGizmo) {
        this.syncSelectedFromObject();
      }
    });

    this.transformControls.addEventListener('change', () => {
      if (this.isDraggingGizmo) {
        this.syncSelectedFromObject();
      }
    });

    // 3. Viewport Click-to-Select Raycasting
    this.onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    this.onPointerUp = (e: PointerEvent) => {
      if (e.button !== 0 || this.isDraggingGizmo) return;
      const moveDist = Math.hypot(
        e.clientX - this.pointerDownPos.x,
        e.clientY - this.pointerDownPos.y
      );
      if (moveDist > 6) return; // Ignore drag

      const rect = this.domElement.getBoundingClientRect();
      this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      this.raycaster.setFromCamera(this.pointerNdc, this.camera);
      const pickables: THREE.Object3D[] = [];
      for (const entry of this.actors.values()) {
        if (entry.meta.visible) pickables.push(entry.obj);
      }

      const hits = this.raycaster.intersectObjects(pickables, true);
      if (hits.length > 0) {
        let hitObj: THREE.Object3D | null = hits[0].object;
        while (hitObj && !hitObj.userData?.actorId) {
          hitObj = hitObj.parent;
        }
        if (hitObj?.userData?.actorId) {
          this.selectActor(String(hitObj.userData.actorId));
        }
      }
    };

    this.domElement.addEventListener('pointerdown', this.onPointerDown);
    this.domElement.addEventListener('pointerup', this.onPointerUp);
  }

  private updateKeyLightPosition(): void {
    const az = THREE.MathUtils.degToRad(this.lightingState.keyAzimuth);
    const el = THREE.MathUtils.degToRad(this.lightingState.keyElevation);
    const cosEl = Math.cos(el);
    this.keyLight.position.set(
      Math.sin(az) * cosEl * KEY_LIGHT_RADIUS,
      Math.sin(el) * KEY_LIGHT_RADIUS,
      Math.cos(az) * cosEl * KEY_LIGHT_RADIUS
    );
  }

  public isGizmoDragging(): boolean {
    return this.isDraggingGizmo;
  }

  public getLightingState(): StudioLightingState {
    return { ...this.lightingState };
  }

  public updateLighting(patch: Partial<StudioLightingState>): void {
    this.lightingState = { ...this.lightingState, ...patch };
    this.scene.environmentIntensity = this.lightingState.iblIntensity;
    this.ambientLight.intensity = this.lightingState.ambientIntensity;
    this.keyLight.intensity = this.lightingState.keyIntensity;
    this.keyLight.color.set(this.lightingState.keyColor);
    this.updateKeyLightPosition();
    this.rimLight.intensity = this.lightingState.rimIntensity;
    this.rimLight.color.set(this.lightingState.rimColor);
    this.gridHelper.visible = this.lightingState.showGrid;
    this.onChangeCallback?.();
  }

  public clearAllActors(): void {
    this.clearActorsInternal();
    this.onChangeCallback?.();
  }

  private clearActorsInternal(): void {
    this.transformControls.detach();
    this.selectedId = null;
    for (const entry of this.actors.values()) {
      this.rootGroup.remove(entry.obj);
      disposeObject3D(entry.obj);
    }
    this.actors.clear();
  }

  public loadTemplate(template: StageSceneTemplate): void {
    if (template === 'empty') {
      this.clearAllActors();
      return;
    }

    this.clearActorsInternal();

    if (template === 'plasma-sculpture') {
      const heroId = 'plasma-hero-sphere';
      this.spawnActorInternal({
        id: heroId,
        name: '高密液态球体',
        kind: 'deform-sphere',
        visible: true,
        position: [0, 0.2, 0],
        rotation: [0, 0, 0],
        scale: 1.0,
        color: '#dce6f2',
        metalness: 0.96,
        roughness: 0.12,
        emissiveIntensity: 0.04,
        autoSpin: 0,
        motionBounce: 0,
      });

      this.spawnActorInternal({
        id: 'plasma-light-ember',
        name: '焰橙主点光源',
        kind: 'point-light',
        visible: true,
        position: [5.5, 5.0, 6.0],
        rotation: [0, 0, 0],
        scale: 1.0,
        color: '#FF5900',
        metalness: 0,
        roughness: 0.2,
        emissiveIntensity: 1.2,
        autoSpin: 0,
        motionBounce: 0,
      });

      this.spawnActorInternal({
        id: 'plasma-light-rim',
        name: '冷钢轮廓点光源',
        kind: 'point-light',
        visible: true,
        position: [-6.0, 3.5, -4.5],
        rotation: [0, 0, 0],
        scale: 1.0,
        color: '#A8BBD6',
        metalness: 0,
        roughness: 0.2,
        emissiveIntensity: 0.9,
        autoSpin: 0,
        motionBounce: 0,
      });

      this.selectActor(heroId);
      return;
    }

    if (template === 'windwings-stage') {
      this.spawnActorInternal({
        id: 'model-deck',
        name: 'PBR 舞台主地台',
        kind: 'stage-deck',
        visible: true,
        position: [0, -6.5, -1.0],
        rotation: [0, 0, 0],
        scale: 1.0,
        color: '#1b1d21',
        metalness: 0.9,
        roughness: 0.2,
        emissiveIntensity: 0.05,
        autoSpin: 0,
        motionBounce: 0,
      });

      this.spawnActorInternal({
        id: 'model-pillar-l',
        name: '左黑曜石金属柱',
        kind: 'monolith',
        visible: true,
        position: [-10.8, -0.4, -2.2],
        rotation: [0, 18, 0],
        scale: 1.0,
        color: '#20242b',
        metalness: 0.94,
        roughness: 0.14,
        emissiveIntensity: 0.08,
        autoSpin: 0,
        motionBounce: 0.45,
      });

      this.spawnActorInternal({
        id: 'model-pillar-r',
        name: '右黑曜石金属柱',
        kind: 'monolith',
        visible: true,
        position: [10.8, -0.4, -2.2],
        rotation: [0, -18, 0],
        scale: 1.0,
        color: '#20242b',
        metalness: 0.94,
        roughness: 0.14,
        emissiveIntensity: 0.08,
        autoSpin: 0,
        motionBounce: 0.45,
      });

      this.spawnActorInternal({
        id: 'model-arch',
        name: '主舞台装甲拱门',
        kind: 'cyber-arch',
        visible: true,
        position: [0, -1.2, -3.6],
        rotation: [0, 0, 0],
        scale: 1.05,
        color: '#282c34',
        metalness: 0.95,
        roughness: 0.16,
        emissiveIntensity: 0.1,
        autoSpin: 0,
        motionBounce: 0.25,
      });

      this.spawnActorInternal({
        id: 'model-chrome-l',
        name: '左悬浮铬金属雕塑',
        kind: 'chrome-knot',
        visible: true,
        position: [-7.4, 2.5, -1.6],
        rotation: [15, 25, 0],
        scale: 0.85,
        color: '#cdd9e8',
        metalness: 0.98,
        roughness: 0.06,
        emissiveIntensity: 0.05,
        autoSpin: 0.45,
        motionBounce: 0.7,
      });

      this.spawnActorInternal({
        id: 'model-crystal-r',
        name: '右风翮焰橙晶石',
        kind: 'energy-crystal',
        visible: true,
        position: [7.4, 2.5, -1.6],
        rotation: [10, -20, 0],
        scale: 0.95,
        color: '#FF5900',
        metalness: 0.82,
        roughness: 0.15,
        emissiveIntensity: 0.35,
        autoSpin: 0.55,
        motionBounce: 0.8,
      });

      this.spawnActorInternal({
        id: 'light-ember',
        name: '舞台主点光源 (可拖动)',
        kind: 'point-light',
        visible: true,
        position: [0, 6.2, 4.5],
        rotation: [0, 0, 0],
        scale: 1.0,
        color: '#FF5900',
        metalness: 0,
        roughness: 0.2,
        emissiveIntensity: 1.0,
        autoSpin: 0,
        motionBounce: 0,
      });

      this.onChangeCallback?.();
    }
  }

  private buildMeshForKind(meta: Stage3DActor): THREE.Object3D {
    const group = new THREE.Group();
    group.userData.actorId = meta.id;

    if (meta.kind === 'point-light') {
      const light = new THREE.PointLight(meta.color, 45 * meta.emissiveIntensity, 38, 1.5);
      group.add(light);

      // Visible light fixture handle sphere so user can click & drag the light in 3D space
      const bulbGeo = new THREE.OctahedronGeometry(0.42, 1);
      const bulbMat = new THREE.MeshBasicMaterial({
        color: meta.color,
        wireframe: true,
      });
      const bulb = new THREE.Mesh(bulbGeo, bulbMat);
      group.add(bulb);
      return group;
    }

    if (meta.kind === 'spot-light') {
      const spot = new THREE.SpotLight(
        meta.color,
        65 * meta.emissiveIntensity,
        45,
        Math.PI / 5,
        0.45,
        1.4
      );
      spot.position.set(0, 0, 0);
      spot.target.position.set(0, -4, 0);
      group.add(spot);
      group.add(spot.target);

      // Visible wireframe cone handle + origin node so user can drag & rotate SpotLight with TransformControls
      const coneGeo = new THREE.ConeGeometry(1.15, 2.3, 16, 1, true);
      const coneMat = new THREE.MeshBasicMaterial({
        color: meta.color,
        wireframe: true,
      });
      const cone = new THREE.Mesh(coneGeo, coneMat);
      cone.position.set(0, -1.15, 0);
      group.add(cone);

      const headGeo = new THREE.OctahedronGeometry(0.28, 1);
      const headMat = new THREE.MeshBasicMaterial({
        color: meta.color,
        wireframe: true,
      });
      const head = new THREE.Mesh(headGeo, headMat);
      group.add(head);
      return group;
    }

    const mat = new THREE.MeshStandardMaterial({
      color: meta.color,
      metalness: meta.metalness,
      roughness: meta.roughness,
      emissive: new THREE.Color(meta.color),
      emissiveIntensity: meta.emissiveIntensity,
      side: meta.kind === 'deform-plane' ? THREE.DoubleSide : THREE.FrontSide,
    });
    this.deformerEngine?.patchMaterial(mat, () => meta.id);

    let geo: THREE.BufferGeometry;
    switch (meta.kind) {
      case 'deform-sphere':
        geo = new THREE.SphereGeometry(2.6, 96, 64);
        break;
      case 'deform-torus':
        geo = new THREE.TorusGeometry(2.8, 0.95, 48, 96);
        break;
      case 'deform-plane':
        geo = new THREE.PlaneGeometry(10, 10, 96, 96);
        break;
      case 'deform-box':
        geo = new THREE.BoxGeometry(3.6, 3.6, 3.6, 28, 28, 28);
        break;
      case 'monolith':
        geo = new RoundedBoxGeometry(2.1, 12.6, 2.1, 4, 0.22);
        break;
      case 'chrome-knot':
        geo = new THREE.TorusKnotGeometry(1.65, 0.42, 110, 24);
        break;
      case 'cyber-arch':
        geo = new THREE.TorusGeometry(10.2, 0.55, 20, 72, Math.PI * 1.15);
        geo.rotateZ(-Math.PI * 0.075);
        break;
      case 'energy-crystal':
        geo = new THREE.OctahedronGeometry(1.75, 0);
        break;
      case 'metallic-sphere':
        geo = new THREE.SphereGeometry(1.65, 48, 32);
        break;
      case 'stage-deck':
      default:
        geo = new THREE.CylinderGeometry(11.8, 12.6, 0.55, 64);
        break;
    }

    const mesh = new THREE.Mesh(geo, mat);
    group.add(mesh);
    return group;
  }

  private spawnActorInternal(meta: Stage3DActor, customObj?: THREE.Object3D): Stage3DActor {
    const obj = customObj ?? this.buildMeshForKind(meta);
    obj.userData.actorId = meta.id;
    this.applyTransformToObject(meta, obj);
    this.rootGroup.add(obj);
    this.actors.set(meta.id, { meta, obj, baseY: meta.position[1] });
    return meta;
  }

  public spawnActor(meta: Stage3DActor, customObj?: THREE.Object3D): Stage3DActor {
    this.spawnActorInternal(meta, customObj);
    this.onChangeCallback?.();
    return meta;
  }

  public addNewPrimitive(kind: StageModelKind): Stage3DActor {
    const info = ADDABLE_3D_MODELS.find((m) => m.kind === kind);
    const existingCount = this.actors.size;
    const count = existingCount + 1;
    const id = `${kind}-${Date.now().toString(36).slice(-4)}-${Math.random().toString(36).slice(2, 4)}`;

    const spreadOffsets = [0, 3.0, -3.0, 5.8, -5.8];
    const spreadX = spreadOffsets[existingCount % spreadOffsets.length];
    const isDeformable =
      kind === 'deform-sphere' ||
      kind === 'deform-torus' ||
      kind === 'deform-plane' ||
      kind === 'deform-box';
    const isLight = kind === 'point-light' || kind === 'spot-light';

    const defaultPos: [number, number, number] =
      kind === 'stage-deck'
        ? [0, -4.0, 0]
        : kind === 'spot-light'
          ? [spreadX, 6.2, 3.4]
          : kind === 'point-light'
            ? [spreadX === 0 ? 4.5 : spreadX, 4.8, 4.5]
            : isDeformable
              ? [spreadX, 0.2, 0]
              : [spreadX, 1.0, -1.2];

    const defaultRot: [number, number, number] =
      kind === 'spot-light' ? [26, 0, 0] : [0, 0, 0];

    const meta: Stage3DActor = {
      id,
      name: `${info?.label ?? '3D 模型'} #${count}`,
      kind,
      visible: true,
      position: defaultPos,
      rotation: defaultRot,
      scale: 1.0,
      color:
        kind === 'energy-crystal' || isLight
          ? '#FF5900'
          : isDeformable || kind === 'chrome-knot' || kind === 'metallic-sphere'
            ? '#dce6f2'
            : '#242932',
      metalness: isLight ? 0 : isDeformable ? 0.95 : 0.92,
      roughness: isDeformable
        ? 0.12
        : kind === 'chrome-knot' || kind === 'metallic-sphere'
          ? 0.08
          : 0.16,
      emissiveIntensity: isLight
        ? 1.1
        : kind === 'energy-crystal'
          ? 0.35
          : isDeformable
            ? 0.04
            : 0.06,
      autoSpin: kind === 'chrome-knot' || kind === 'energy-crystal' ? 0.45 : 0,
      motionBounce: isDeformable || isLight || kind === 'stage-deck' ? 0 : 0.35,
    };

    this.spawnActorInternal(meta);
    this.selectActor(id);
    return meta;
  }

  public duplicateActor(id: string): Stage3DActor | null {
    const entry = this.actors.get(id);
    if (!entry) return null;

    const newId = `${entry.meta.kind}-${Date.now().toString(36).slice(-4)}-${Math.random().toString(36).slice(2, 5)}`;
    const clonedMeta: Stage3DActor = {
      ...entry.meta,
      id: newId,
      name: `${entry.meta.name} 副本`,
      position: [
        +(entry.meta.position[0] + 1.8).toFixed(2),
        entry.meta.position[1],
        entry.meta.position[2],
      ],
      rotation: [...entry.meta.rotation] as [number, number, number],
    };

    if (entry.meta.kind === 'gltf-model') {
      const clonedObj = entry.obj.clone(true);
      clonedObj.userData.actorId = newId;
      clonedObj.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          if (child.geometry) {
            child.geometry = child.geometry.clone();
          }
          if (Array.isArray(child.material)) {
            child.material = child.material.map((m) => {
              const copy = m.clone();
              if (copy instanceof THREE.MeshStandardMaterial) {
                this.deformerEngine?.patchMaterial(copy, () => newId);
              }
              return copy;
            });
          } else if (child.material) {
            const copy = child.material.clone();
            if (copy instanceof THREE.MeshStandardMaterial) {
              this.deformerEngine?.patchMaterial(copy, () => newId);
            }
            child.material = copy;
          }
        }
      });
      this.spawnActorInternal(clonedMeta, clonedObj);
    } else {
      this.spawnActorInternal(clonedMeta);
    }

    this.selectActor(newId);
    return clonedMeta;
  }

  public async importGLTFFile(file: File): Promise<Stage3DActor> {
    const url = URL.createObjectURL(file);
    try {
      const gltf = await this.gltfLoader.loadAsync(url);
      const model = gltf.scene;

      // Normalize imported model bounding box to fit nicely on stage (~4.5 units tall)
      const box = new THREE.Box3().setFromObject(model);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);

      const maxDim = Math.max(0.001, size.x, size.y, size.z);
      const normScale = 4.5 / maxDim;
      model.position.sub(center).multiplyScalar(normScale);
      model.scale.setScalar(normScale);

      const id = `gltf-${Date.now().toString(36).slice(-4)}-${Math.random().toString(36).slice(2, 4)}`;

      // Patch every imported MeshStandardMaterial so Notch Deformers deform imported .glb/.gltf meshes!
      model.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          const mats = Array.isArray(child.material) ? child.material : [child.material];
          for (const m of mats) {
            if (m instanceof THREE.MeshStandardMaterial) {
              this.deformerEngine?.patchMaterial(m, () => id);
            }
          }
        }
      });

      const wrapper = new THREE.Group();
      wrapper.add(model);

      const meta: Stage3DActor = {
        id,
        name: file.name.replace(/\.(glb|gltf)$/i, ''),
        kind: 'gltf-model',
        visible: true,
        position: [0, 0.5, 0],
        rotation: [0, 0, 0],
        scale: 1.0,
        color: '#ffffff',
        metalness: 0.85,
        roughness: 0.2,
        emissiveIntensity: 0.0,
        autoSpin: 0.0,
        motionBounce: 0.0,
      };

      this.spawnActorInternal(meta, wrapper);
      this.selectActor(id);
      return meta;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  public getActors(): Stage3DActor[] {
    return Array.from(this.actors.values()).map((a) => a.meta);
  }

  public getSelectedActor(): Stage3DActor | null {
    if (!this.selectedId) return null;
    return this.actors.get(this.selectedId)?.meta ?? null;
  }

  public getSelectedId(): string | null {
    return this.selectedId;
  }

  public selectActor(id: string | null): void {
    this.selectedId = id;
    if (!id) {
      this.transformControls.detach();
      this.onChangeCallback?.();
      return;
    }
    const entry = this.actors.get(id);
    if (entry && entry.meta.visible) {
      this.transformControls.attach(entry.obj);
    } else {
      this.transformControls.detach();
    }
    this.onChangeCallback?.();
  }

  public setGizmoMode(mode: GizmoMode): void {
    this.transformControls.setMode(mode);
    this.onChangeCallback?.();
  }

  public getGizmoMode(): GizmoMode {
    return this.transformControls.getMode() as GizmoMode;
  }

  public updateActor(id: string, patch: Partial<Stage3DActor>): void {
    const entry = this.actors.get(id);
    if (!entry) return;

    entry.meta = { ...entry.meta, ...patch };
    if (patch.position) {
      entry.baseY = entry.meta.position[1];
    }

    this.applyTransformToObject(entry.meta, entry.obj);
    this.applyMaterialToObject(entry.meta, entry.obj);

    if (this.selectedId === id) {
      if (entry.meta.visible) {
        this.transformControls.attach(entry.obj);
      } else {
        this.transformControls.detach();
      }
    }
    this.onChangeCallback?.();
  }

  public deleteActor(id: string): void {
    const entry = this.actors.get(id);
    if (!entry) return;
    if (this.selectedId === id) {
      this.transformControls.detach();
      this.selectedId = null;
    }
    this.rootGroup.remove(entry.obj);
    disposeObject3D(entry.obj);
    this.actors.delete(id);
    this.onChangeCallback?.();
  }

  private applyTransformToObject(meta: Stage3DActor, obj: THREE.Object3D): void {
    obj.visible = meta.visible;
    obj.position.set(meta.position[0], meta.position[1], meta.position[2]);
    obj.rotation.set(
      THREE.MathUtils.degToRad(meta.rotation[0]),
      THREE.MathUtils.degToRad(meta.rotation[1]),
      THREE.MathUtils.degToRad(meta.rotation[2])
    );
    obj.scale.setScalar(meta.scale);
  }

  private applyMaterialToObject(meta: Stage3DActor, obj: THREE.Object3D): void {
    obj.traverse((child) => {
      if (child instanceof THREE.PointLight) {
        child.color.set(meta.color);
        child.intensity = 45 * meta.emissiveIntensity;
      } else if (child instanceof THREE.SpotLight) {
        child.color.set(meta.color);
        child.intensity = 65 * meta.emissiveIntensity;
      } else if (child instanceof THREE.Mesh) {
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        for (const mat of mats) {
          if (mat instanceof THREE.MeshStandardMaterial) {
            mat.color.set(meta.color);
            mat.metalness = meta.metalness;
            mat.roughness = meta.roughness;
            mat.emissive.set(meta.color);
            mat.emissiveIntensity = meta.emissiveIntensity;
          } else if (mat instanceof THREE.MeshBasicMaterial) {
            mat.color.set(meta.color);
          }
        }
      }
    });
  }

  private syncSelectedFromObject(): void {
    if (!this.selectedId) return;
    const entry = this.actors.get(this.selectedId);
    if (!entry) return;

    const p = entry.obj.position;
    const r = entry.obj.rotation;
    const s = entry.obj.scale.x;

    entry.meta = {
      ...entry.meta,
      position: [+p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2)],
      rotation: [
        +THREE.MathUtils.radToDeg(r.x).toFixed(1),
        +THREE.MathUtils.radToDeg(r.y).toFixed(1),
        +THREE.MathUtils.radToDeg(r.z).toFixed(1),
      ],
      scale: +s.toFixed(2),
    };
    entry.baseY = entry.meta.position[1];
    this.onChangeCallback?.();
  }

  public update(signals: LiveSignals): void {
    if (this.isDraggingGizmo) return;

    const dt = signals.deltaTime;
    const motionEnergy =
      Math.hypot(signals.pointer.x, signals.pointer.y) * 0.35 + signals.bass * 0.65;

    for (const entry of this.actors.values()) {
      const { meta, obj, baseY } = entry;
      if (!meta.visible) continue;

      if (Math.abs(meta.autoSpin) > 0.01) {
        obj.rotation.y += dt * meta.autoSpin;
      }

      if (meta.motionBounce > 0.01) {
        const targetY =
          baseY +
          Math.sin(signals.time * 2.4 + baseY) * 0.15 * meta.motionBounce +
          motionEnergy * 0.55 * meta.motionBounce;
        obj.position.y += (targetY - obj.position.y) * 0.12;
      }
    }
  }

  public dispose(): void {
    this.domElement.removeEventListener('pointerdown', this.onPointerDown);
    this.domElement.removeEventListener('pointerup', this.onPointerUp);
    this.transformControls.detach();
    this.transformControls.dispose();
    this.scene.remove(this.gizmoHelper);
    this.scene.remove(this.rootGroup);
    disposeObject3D(this.rootGroup);
    this.scene.environment = null;
    this.envTexture?.dispose();
    this.actors.clear();
  }
}
