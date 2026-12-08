import { getSignalValue, type LiveSignals } from '../types/signals';
import { NODE_REGISTRY } from './registry';
import type { EvaluatedNodeState, EvaluatedStageFrame, NodeType, ParamValue, StageGraph } from './types';

/**
 * Evaluates the live StageGraph every frame at 60 FPS with minimal allocations.
 * Computes LFO signal + per-parameter real-time modulation values for all active nodes.
 */
export class GraphEngine {
  private lfoPhase = 0;

  public evaluate(graph: StageGraph, signals: LiveSignals): EvaluatedStageFrame {
    const generators: EvaluatedNodeState[] = [];
    const deformers: EvaluatedNodeState[] = [];
    const postfx: Partial<Record<NodeType, EvaluatedNodeState>> = {};
    let root: EvaluatedNodeState | null = null;
    let audioNode: EvaluatedNodeState | null = null;
    let lfoNode: EvaluatedNodeState | null = null;
    const byId = new Map<string, EvaluatedNodeState>();

    // First pass: update LFO oscillator so other nodes can modulate from signals.lfo
    const rawLfo = graph.nodes.find((n) => n.type === 'lfo-clock' && n.enabled);
    if (rawLfo) {
      const rate = Number(rawLfo.params.rate ?? 0.35);
      const waveform = String(rawLfo.params.waveform ?? 'sine');
      this.lfoPhase = (this.lfoPhase + signals.deltaTime * rate) % 1.0;

      if (waveform === 'triangle') {
        signals.lfo = 1.0 - Math.abs(this.lfoPhase * 2.0 - 1.0);
      } else if (waveform === 'saw') {
        signals.lfo = this.lfoPhase;
      } else {
        signals.lfo = Math.sin(this.lfoPhase * Math.PI * 2) * 0.5 + 0.5;
      }
    } else {
      this.lfoPhase = (this.lfoPhase + signals.deltaTime * 0.25) % 1.0;
      signals.lfo = Math.sin(this.lfoPhase * Math.PI * 2) * 0.5 + 0.5;
    }

    // Second pass: evaluate every node's modulated parameters
    for (const node of graph.nodes) {
      const def = NODE_REGISTRY[node.type];
      if (!def) continue;
      const values: Record<string, ParamValue> = {};

      for (const schema of def.params) {
        const base = node.params[schema.key] ?? schema.defaultValue;
        if (schema.type === 'number' && typeof base === 'number') {
          const min = schema.min ?? 0;
          const max = schema.max ?? 1;
          let finalVal = base;

          const binding = node.bindings[schema.key];
          if (binding && binding.amount !== 0) {
            const sigVal = getSignalValue(signals, binding.source);
            const span = max - min;
            finalVal = base + sigVal * binding.amount * span * 0.55;
          }

          values[schema.key] = Math.max(min, Math.min(max, finalVal));
        } else {
          values[schema.key] = base;
        }
      }

      const state: EvaluatedNodeState = { node, values };
      byId.set(node.id, state);

      if (!node.enabled) continue;

      if (def.category === 'generator') {
        generators.push(state);
      } else if (def.category === 'deformer') {
        deformers.push(state);
      } else if (def.category === 'postfx') {
        postfx[node.type] = state;
      } else if (node.type === 'stage-root') {
        root = state;
      } else if (node.type === 'audio-analyzer') {
        audioNode = state;
      } else if (node.type === 'lfo-clock') {
        lfoNode = state;
      }
    }

    return {
      generators,
      deformers,
      postfx,
      root,
      audioNode,
      lfoNode,
      byId,
    };
  }
}
