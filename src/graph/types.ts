import type { ModulationSource, PaletteId } from '../types/signals';

export type NodeCategory = 'input' | 'generator' | 'deformer' | 'postfx' | 'output';

export type DeformerNodeType =
  | 'def-3d-plasma'
  | 'def-turbulence'
  | 'def-curl'
  | 'def-ripple'
  | 'def-twist'
  | 'def-sine'
  | 'def-fft'
  | 'def-quantise';

export type NodeType =
  | 'audio-analyzer'
  | 'vision-tracker'
  | 'lfo-clock'
  | 'gen-nebula'
  | 'gen-terrain'
  | 'gen-core'
  | 'gen-cloner'
  | 'gen-performer'
  | 'gen-body-emitter'
  | 'gen-stage-rig'
  | DeformerNodeType
  | 'fx-depth-channel'
  | 'fx-trail'
  | 'fx-bloom'
  | 'fx-kaleidoscope'
  | 'fx-chromatic'
  | 'fx-glitch'
  | 'fx-halftone'
  | 'fx-film'
  | 'fx-mirror'
  | 'fx-sobel'
  | 'stage-root';

export type ParamValue = number | string | boolean;

export interface ParamBinding {
  source: ModulationSource;
  /** Modulation strength in [-2.0, 2.0], multiplied by parameter range */
  amount: number;
}

export interface ParamOption {
  value: string;
  label: string;
}

export interface ParamSchema {
  key: string;
  label: string;
  type: 'number' | 'select' | 'boolean';
  defaultValue: ParamValue;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  options?: ParamOption[];
  modulatable?: boolean;
}

export interface NodeDefinition {
  type: NodeType;
  category: NodeCategory;
  name: string;
  shortName: string;
  description: string;
  /** Whether users can add/delete this node freely */
  removable: boolean;
  /** Whether multiple instances are allowed */
  allowMultiple: boolean;
  params: ParamSchema[];
}

export interface GraphNode {
  id: string;
  type: NodeType;
  label: string;
  x: number;
  y: number;
  enabled: boolean;
  params: Partial<Record<string, ParamValue>>;
  bindings: Partial<Record<string, ParamBinding>>;
}

export interface GraphEdge {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  kind: 'render' | 'modulation';
}

export interface StageGraph {
  version: number;
  id: string;
  name: string;
  paletteId: PaletteId;
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface EvaluatedNodeState {
  node: GraphNode;
  values: Record<string, ParamValue>;
}

export interface EvaluatedStageFrame {
  generators: EvaluatedNodeState[];
  deformers: EvaluatedNodeState[];
  postfx: Partial<Record<NodeType, EvaluatedNodeState>>;
  root: EvaluatedNodeState | null;
  audioNode: EvaluatedNodeState | null;
  lfoNode: EvaluatedNodeState | null;
  byId: Map<string, EvaluatedNodeState>;
}
