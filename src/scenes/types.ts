import * as THREE from 'three';
import type { LiveSignals, SceneId } from '../types/signals';
import type { ParamValue } from '../graph/types';
import type { StagePalette } from './palettes';

export interface VisualScene {
  readonly id: SceneId;
  init(scene: THREE.Scene): void;
  update(
    signals: LiveSignals,
    params: Record<string, ParamValue>,
    palette: StagePalette
  ): void;
  resize?(width: number, height: number): void;
  dispose(): void;
}

export function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const renderable = obj as THREE.Mesh | THREE.Points | THREE.Line | THREE.InstancedMesh;
    if (renderable.geometry) {
      renderable.geometry.dispose();
    }
    const mat = renderable.material;
    if (Array.isArray(mat)) {
      mat.forEach((m) => disposeMaterial(m));
    } else if (mat) {
      disposeMaterial(mat);
    }
  });
}

function disposeMaterial(material: THREE.Material): void {
  const shaderMat = material as THREE.ShaderMaterial;
  if (shaderMat.uniforms) {
    for (const key of Object.keys(shaderMat.uniforms)) {
      const value = shaderMat.uniforms[key]?.value;
      if (value instanceof THREE.Texture) {
        value.dispose();
      }
    }
  }
  const stdMat = material as THREE.MeshStandardMaterial;
  stdMat.map?.dispose();
  stdMat.emissiveMap?.dispose();
  stdMat.normalMap?.dispose();
  material.dispose();
}
