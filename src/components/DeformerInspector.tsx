import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  ChevronDown,
  ChevronRight,
  Plus,
  Power,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  DeformerNodeType,
  EvaluatedStageFrame,
  GraphNode,
  ParamBinding,
  ParamSchema,
  ParamValue,
} from '../graph/types';
import { DEFORMER_NODE_TYPES, NODE_REGISTRY } from '../graph/registry';
import {
  evaluateFalloffCurve,
  MAX_DEFORMER_SLOTS,
} from '../scenes/NotchDeformerEngine';
import { MODULATION_SOURCES, type ModulationSource } from '../types/signals';

export interface DeformerInspectorProps {
  deformerNodes: GraphNode[];
  selectedNodeId: string;
  actorCount: number;
  evaluatedFrameRef: React.RefObject<EvaluatedStageFrame | null>;
  onSelectNode: (id: string) => void;
  onAddDeformer: (type: DeformerNodeType) => void;
  onToggleNodeEnabled: (id: string) => void;
  onDeleteNode: (id: string) => void;
  onUpdateParam: (nodeId: string, key: string, value: ParamValue) => void;
  onSetBinding: (nodeId: string, key: string, binding: ParamBinding | null) => void;
  onQuickAddDeformSphere: () => void;
}

const GENERAL_ATTR_KEYS = [
  'blendAmount',
  'transformSpace',
  'timeMode',
  'targetScope',
  'weightmapMode',
] as const;

const GENERAL_ATTR_SET = new Set<string>(GENERAL_ATTR_KEYS);

const FALLOFF_KEYS = new Set<string>([
  'falloffEnabled',
  'falloffShape',
  'falloffRange',
  'falloffInnerRange',
  'falloffCurvePower',
  'invertFalloff',
  'showFalloffGizmo',
]);

const TRANSFORM_KEYS = new Set<string>([
  'posX',
  'posY',
  'posZ',
  'rotHeading',
  'rotPitch',
  'rotBank',
  'scaleX',
  'scaleY',
  'scaleZ',
]);

const FALLOFF_SHAPE_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'sphere', label: 'Sphere' },
  { value: 'cylinder-x', label: 'Cyl X' },
  { value: 'cylinder-y', label: 'Cyl Y' },
  { value: 'cylinder-z', label: 'Cyl Z' },
  { value: 'plane-x', label: 'Plane X' },
  { value: 'plane-y', label: 'Plane Y' },
  { value: 'plane-z', label: 'Plane Z' },
];

const CURVE_SAMPLES = 48;
const SVG_W = 240;
const SVG_H = 68;
const SVG_PAD_X = 8;
const SVG_PAD_Y = 8;

export function DeformerInspector(props: DeformerInspectorProps) {
  const [showPicker, setShowPicker] = useState(false);
  const [attrOpen, setAttrOpen] = useState(true);
  const [falloffOpen, setFalloffOpen] = useState(true);
  const [transformOpen, setTransformOpen] = useState(false);
  const [openBindKey, setOpenBindKey] = useState<string | null>(null);
  const meterRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const activeCount = useMemo(
    () => props.deformerNodes.filter((n) => n.enabled).length,
    [props.deformerNodes]
  );

  const selectedDeformer = useMemo(
    () =>
      props.deformerNodes.find((n) => n.id === props.selectedNodeId) ??
      props.deformerNodes[0] ??
      null,
    [props.deformerNodes, props.selectedNodeId]
  );

  const def = selectedDeformer ? NODE_REGISTRY[selectedDeformer.type] : null;

  // Live 30Hz modulation bar updates without React re-renders
  useEffect(() => {
    if (!selectedDeformer || !def) return;
    let rafId = 0;
    let skip = 0;

    const tick = () => {
      rafId = requestAnimationFrame(tick);
      skip = (skip + 1) & 1;
      if (skip !== 0) return;

      const frame = props.evaluatedFrameRef.current;
      const evalNode = frame?.byId.get(selectedDeformer.id);
      if (!evalNode) return;

      for (const schema of def.params) {
        if (schema.type !== 'number' || !schema.modulatable) continue;
        const barEl = meterRefs.current.get(schema.key);
        if (!barEl) continue;

        const val = Number(evalNode.values[schema.key] ?? schema.defaultValue);
        const min = schema.min ?? 0;
        const max = schema.max ?? 1;
        const pct = Math.max(0, Math.min(100, ((val - min) / (max - min || 1)) * 100));
        barEl.style.width = `${pct}%`;
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [selectedDeformer, def, props.evaluatedFrameRef]);

  // Partition parameter schemas into Notch 0.9.23 sections
  const { blendSchema, specificSchemas, generalSchemas, falloffSchemasMap, transformSchemasMap } =
    useMemo(() => {
      const specific: ParamSchema[] = [];
      const generalMap = new Map<string, ParamSchema>();
      const falloffMap = new Map<string, ParamSchema>();
      const transformMap = new Map<string, ParamSchema>();

      if (def) {
        for (const schema of def.params) {
          if (FALLOFF_KEYS.has(schema.key)) {
            falloffMap.set(schema.key, schema);
          } else if (TRANSFORM_KEYS.has(schema.key)) {
            transformMap.set(schema.key, schema);
          } else if (GENERAL_ATTR_SET.has(schema.key)) {
            generalMap.set(schema.key, schema);
          } else {
            specific.push(schema);
          }
        }
      }

      const blend = generalMap.get('blendAmount') ?? null;
      const generalOrdered = GENERAL_ATTR_KEYS.filter((k) => k !== 'blendAmount')
        .map((k) => generalMap.get(k))
        .filter((s): s is ParamSchema => Boolean(s));

      return {
        blendSchema: blend,
        specificSchemas: specific,
        generalSchemas: generalOrdered,
        falloffSchemasMap: falloffMap,
        transformSchemasMap: transformMap,
      };
    }, [def]);

  // Falloff curve calculation (48 samples via NotchDeformerEngine.evaluateFalloffCurve)
  const falloffEnabled = Boolean(selectedDeformer?.params.falloffEnabled ?? false);
  const showFalloffGizmo = Boolean(selectedDeformer?.params.showFalloffGizmo ?? true);
  const falloffShape = String(selectedDeformer?.params.falloffShape ?? 'sphere');
  const falloffRange = Number(selectedDeformer?.params.falloffRange ?? 4.5);
  const falloffInnerRange = Number(selectedDeformer?.params.falloffInnerRange ?? 1.2);
  const falloffCurvePower = Number(selectedDeformer?.params.falloffCurvePower ?? 1.5);
  const invertFalloff = Boolean(selectedDeformer?.params.invertFalloff ?? false);

  const curveGeometry = useMemo(() => {
    const innerNorm =
      falloffRange > 0.001
        ? Math.min(1, Math.max(0, falloffInnerRange / falloffRange))
        : 0;
    const plotW = SVG_W - SVG_PAD_X * 2;
    const plotH = SVG_H - SVG_PAD_Y * 2;

    const pts: string[] = [];
    for (let i = 0; i < CURVE_SAMPLES; i++) {
      const t = i / (CURVE_SAMPLES - 1);
      const yVal = evaluateFalloffCurve(t, innerNorm, falloffCurvePower, invertFalloff);
      const x = SVG_PAD_X + t * plotW;
      const y = SVG_PAD_Y + (1 - Math.max(0, Math.min(1, yVal))) * plotH;
      pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }

    const linePoints = pts.join(' ');
    const baseY = (SVG_PAD_Y + plotH).toFixed(1);
    const areaPoints = `${SVG_PAD_X.toFixed(1)},${baseY} ${linePoints} ${(
      SVG_PAD_X + plotW
    ).toFixed(1)},${baseY}`;
    const innerX = SVG_PAD_X + innerNorm * plotW;

    return { linePoints, areaPoints, innerX, innerNorm };
  }, [falloffRange, falloffInnerRange, falloffCurvePower, invertFalloff]);

  const handleResetTransform = () => {
    if (!selectedDeformer) return;
    const id = selectedDeformer.id;
    props.onUpdateParam(id, 'posX', 0);
    props.onUpdateParam(id, 'posY', 0);
    props.onUpdateParam(id, 'posZ', 0);
    props.onUpdateParam(id, 'rotHeading', 0);
    props.onUpdateParam(id, 'rotPitch', 0);
    props.onUpdateParam(id, 'rotBank', 0);
    props.onUpdateParam(id, 'scaleX', 1);
    props.onUpdateParam(id, 'scaleY', 1);
    props.onUpdateParam(id, 'scaleZ', 1);
  };

  const plasmaType: DeformerNodeType = 'def-3d-plasma';
  const siblingTypes = DEFORMER_NODE_TYPES.filter((t) => t !== 'def-3d-plasma');

  return (
    <div className="space-y-3">
      {/* Top Bar: Active Deformer Slots & + Add Deformer */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="font-mono text-[10px] tracking-[0.08em] text-[#8a8f98] uppercase">
            STACK
          </span>
          <span
            className={`px-1.5 py-0.5 rounded-[4px] border font-mono text-[10px] tabular-nums ${
              activeCount >= MAX_DEFORMER_SLOTS
                ? 'bg-[#18191a] border-[#FF5900] text-[#FF5900]'
                : activeCount > 0
                  ? 'bg-[#18191a] border-[#23252a] text-[#f7f8f8]'
                  : 'bg-[#141516] border-[#23252a] text-[#8a8f98]'
            }`}
          >
            {activeCount}/{MAX_DEFORMER_SLOTS}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setShowPicker((v) => !v)}
          className="h-7 px-2.5 rounded-[4px] bg-[#18191a] border border-[#FF5900]/60 hover:bg-[#FF5900] text-[#f7f8f8] hover:text-[#010102] text-[11px] font-medium flex items-center gap-1 transition-colors cursor-pointer"
        >
          <Plus className="w-3 h-3" />
          <span>添加变形器</span>
        </button>
      </div>

      {/* Notch 0.9.23 8-Deformer Picker */}
      {showPicker && (
        <div className="p-2 rounded-[6px] bg-[#141516] border border-[#23252a] space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[9px] tracking-[0.1em] text-[#8a8f98] uppercase">
              NOTCH 0.9.23 DEFORMERS
            </span>
            <button
              type="button"
              onClick={() => setShowPicker(false)}
              className="p-0.5 text-[#8a8f98] hover:text-[#f7f8f8] cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </div>

          {/* Featured Hero: 3D Plasma Deformer */}
          {(() => {
            const pDef = NODE_REGISTRY[plasmaType];
            return (
              <button
                type="button"
                onClick={() => {
                  props.onAddDeformer(plasmaType);
                  setShowPicker(false);
                }}
                className="w-full text-left p-2 rounded-[6px] bg-[#18191a] border border-[#FF5900]/60 hover:border-[#FF5900] transition-colors cursor-pointer space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Sparkles className="w-3 h-3 text-[#FF5900] shrink-0" />
                    <span className="text-[11px] font-medium text-[#f7f8f8] truncate">
                      {pDef.name}
                    </span>
                  </div>
                  <span className="px-1.5 py-0.5 rounded-[3px] bg-[#FF5900] text-[#010102] font-mono text-[8px] font-semibold tracking-wider shrink-0">
                    NOTCH 0.9.23
                  </span>
                </div>
                <div className="text-[10px] text-[#8a8f98] leading-snug">
                  {pDef.description}
                </div>
              </button>
            );
          })()}

          {/* Sibling 7 Notch 0.9.23 Deformers */}
          <div className="grid grid-cols-2 gap-1">
            {siblingTypes.map((type) => {
              const sDef = NODE_REGISTRY[type];
              return (
                <button
                  key={type}
                  type="button"
                  onClick={() => {
                    props.onAddDeformer(type);
                    setShowPicker(false);
                  }}
                  className="text-left px-2 py-1.5 rounded-[4px] bg-[#0f1011] hover:bg-[#18191a] border border-[#23252a] hover:border-[#34343a] transition-colors cursor-pointer"
                >
                  <div className="text-[11px] font-medium text-[#f7f8f8] truncate">
                    {sDef.name}
                  </div>
                  <div className="font-mono text-[9px] text-[#8a8f98] truncate">
                    {sDef.shortName}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Inline Hint Banner when scene has 0 3D models & user has added a deformer */}
      {props.actorCount === 0 && props.deformerNodes.length > 0 && (
        <div className="p-2.5 rounded-[6px] bg-[#141516] border border-[#FF5900]/55 space-y-2">
          <div className="flex items-start gap-2">
            <Box className="w-3.5 h-3.5 text-[#FF5900] shrink-0 mt-0.5" />
            <p className="text-[11px] text-[#d0d6e0] leading-relaxed">
              当前 3D 场景尚无网格模型，添加高密细分球体即可实时预览 GPU 顶点变形效果。
            </p>
          </div>
          <button
            type="button"
            onClick={props.onQuickAddDeformSphere}
            className="w-full h-7 px-2.5 rounded-[4px] ww-cta text-[11px] flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3 h-3" />
            <span>添加高密液态球体以预览变形</span>
          </button>
        </div>
      )}

      {/* Deformer Stack List or Empty State */}
      {props.deformerNodes.length === 0 ? (
        <div className="p-3 rounded-[6px] bg-[#141516] border border-[#23252a] space-y-2.5">
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-medium text-[#f7f8f8]">
                Notch 0.9.23 变形器堆栈为空
              </span>
              <span className="px-1.5 py-0.5 rounded-[3px] bg-[#18191a] border border-[#23252a] font-mono text-[8px] text-[#FF5900]">
                GPU VERTEX
              </span>
            </div>
            <p className="text-[11px] text-[#8a8f98] leading-relaxed">
              支持最多 4 层变形器实时堆叠、Falloff 空间衰减场、法线重算与音频 FFT 调制。
            </p>
          </div>
          <button
            type="button"
            onClick={() => props.onAddDeformer('def-3d-plasma')}
            className="w-full h-8 px-3 rounded-[6px] ww-cta text-[11px] flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>添加 3D Plasma Deformer</span>
          </button>
        </div>
      ) : (
        <div className="space-y-1 max-h-36 overflow-y-auto vj-scroll">
          {props.deformerNodes.map((node, idx) => {
            const nDef = NODE_REGISTRY[node.type];
            const isSel = selectedDeformer?.id === node.id;
            const modCount = Object.keys(node.bindings).length;
            const hasFalloff = Boolean(node.params.falloffEnabled);
            const orderCode = String(idx + 1).padStart(2, '0');

            return (
              <div
                key={node.id}
                onClick={() => props.onSelectNode(node.id)}
                className={`flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-[4px] border text-[11px] transition-colors cursor-pointer ${
                  isSel
                    ? 'bg-[#18191a] border-[#FF5900] text-[#f7f8f8]'
                    : 'bg-[#141516] border-[#23252a] text-[#d0d6e0] hover:bg-[#18191a]'
                } ${node.enabled ? 'opacity-100' : 'opacity-55'}`}
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="font-mono text-[9px] text-[#62666d] tabular-nums shrink-0">
                    {orderCode}
                  </span>
                  <span className="truncate font-medium">{node.label}</span>
                  {hasFalloff && (
                    <span className="px-1 py-0.5 rounded-[3px] bg-[#0f1011] border border-[#23252a] font-mono text-[8px] text-[#8a8f98] shrink-0">
                      FO
                    </span>
                  )}
                  {modCount > 0 && (
                    <span className="px-1 py-0.5 rounded-[3px] bg-[#FF5900]/15 font-mono text-[8px] text-[#FF5900] shrink-0">
                      M:{modCount}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      props.onToggleNodeEnabled(node.id);
                    }}
                    title={node.enabled ? '旁路变形器' : '启用变形器'}
                    className={`p-1 rounded-[4px] transition-colors cursor-pointer ${
                      node.enabled
                        ? 'text-[#FF5900] hover:bg-[#0f1011]'
                        : 'text-[#62666d] hover:text-[#f7f8f8]'
                    }`}
                  >
                    <Power className="w-3 h-3" />
                  </button>
                  {nDef.removable && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        props.onDeleteNode(node.id);
                      }}
                      title="删除变形器"
                      className="p-1 rounded-[4px] text-[#8a8f98] hover:text-[#FF5900] transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Selected Deformer Notch 0.9.23 Inspector */}
      {selectedDeformer && def && (
        <div className="space-y-2 pt-1 border-t border-[#23252a]">
          {/* Selected Node Header */}
          <div className="flex items-center justify-between gap-2 px-0.5">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="px-1.5 py-0.5 rounded-[3px] bg-[#FF5900]/15 font-mono text-[9px] text-[#FF5900] uppercase shrink-0">
                {def.shortName}
              </span>
              <span className="text-[11px] font-medium text-[#f7f8f8] truncate">
                {selectedDeformer.label}
              </span>
            </div>
            {selectedDeformer.type === 'def-3d-plasma' && (
              <span className="font-mono text-[9px] text-[#62666d] shrink-0">
                NOTCH 0.9.23
              </span>
            )}
          </div>

          {/* 1. Collapsible Attributes Section */}
          <div className="rounded-[6px] bg-[#141516] border border-[#23252a] overflow-hidden">
            <button
              type="button"
              onClick={() => setAttrOpen((v) => !v)}
              className="w-full h-8 px-2.5 flex items-center justify-between text-[11px] font-medium text-[#f7f8f8] hover:bg-[#18191a] transition-colors cursor-pointer"
            >
              <span className="font-mono text-[10px] tracking-[0.08em] uppercase text-[#d0d6e0]">
                Attributes · 属性参数
              </span>
              {attrOpen ? (
                <ChevronDown className="w-3.5 h-3.5 text-[#8a8f98]" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-[#8a8f98]" />
              )}
            </button>

            {attrOpen && (
              <div className="p-2.5 pt-2 border-t border-[#23252a] space-y-2.5 bg-[#0f1011]/60">
                {/* Blend Amount */}
                {blendSchema && (
                  <DeformerParamRow
                    schema={blendSchema}
                    value={selectedDeformer.params[blendSchema.key] ?? blendSchema.defaultValue}
                    binding={selectedDeformer.bindings[blendSchema.key] ?? null}
                    isBindOpen={openBindKey === `${selectedDeformer.id}:${blendSchema.key}`}
                    onToggleBindOpen={() =>
                      setOpenBindKey((prev) =>
                        prev === `${selectedDeformer.id}:${blendSchema.key}`
                          ? null
                          : `${selectedDeformer.id}:${blendSchema.key}`
                      )
                    }
                    onChangeValue={(v) =>
                      props.onUpdateParam(selectedDeformer.id, blendSchema.key, v)
                    }
                    onChangeBinding={(b) =>
                      props.onSetBinding(selectedDeformer.id, blendSchema.key, b)
                    }
                    setMeterRef={(el) => {
                      if (el) meterRefs.current.set(blendSchema.key, el);
                      else meterRefs.current.delete(blendSchema.key);
                    }}
                  />
                )}

                {/* Deformer-Specific Notch 0.9.23 Parameters */}
                {specificSchemas.length > 0 && (
                  <div className="pt-2 border-t border-[#23252a] space-y-2.5">
                    {specificSchemas.map((schema) => (
                      <DeformerParamRow
                        key={`${selectedDeformer.id}-${schema.key}`}
                        schema={schema}
                        value={selectedDeformer.params[schema.key] ?? schema.defaultValue}
                        binding={selectedDeformer.bindings[schema.key] ?? null}
                        isBindOpen={openBindKey === `${selectedDeformer.id}:${schema.key}`}
                        onToggleBindOpen={() =>
                          setOpenBindKey((prev) =>
                            prev === `${selectedDeformer.id}:${schema.key}`
                              ? null
                              : `${selectedDeformer.id}:${schema.key}`
                          )
                        }
                        onChangeValue={(v) =>
                          props.onUpdateParam(selectedDeformer.id, schema.key, v)
                        }
                        onChangeBinding={(b) =>
                          props.onSetBinding(selectedDeformer.id, schema.key, b)
                        }
                        setMeterRef={(el) => {
                          if (el) meterRefs.current.set(schema.key, el);
                          else meterRefs.current.delete(schema.key);
                        }}
                      />
                    ))}
                  </div>
                )}

                {/* General Attributes: Transform Space, Time Mode, Target Scope, Weightmap */}
                {generalSchemas.length > 0 && (
                  <div className="pt-2 border-t border-[#23252a] space-y-2">
                    {generalSchemas.map((schema) => (
                      <DeformerParamRow
                        key={`${selectedDeformer.id}-${schema.key}`}
                        schema={schema}
                        value={selectedDeformer.params[schema.key] ?? schema.defaultValue}
                        binding={selectedDeformer.bindings[schema.key] ?? null}
                        isBindOpen={openBindKey === `${selectedDeformer.id}:${schema.key}`}
                        onToggleBindOpen={() =>
                          setOpenBindKey((prev) =>
                            prev === `${selectedDeformer.id}:${schema.key}`
                              ? null
                              : `${selectedDeformer.id}:${schema.key}`
                          )
                        }
                        onChangeValue={(v) =>
                          props.onUpdateParam(selectedDeformer.id, schema.key, v)
                        }
                        onChangeBinding={(b) =>
                          props.onSetBinding(selectedDeformer.id, schema.key, b)
                        }
                        setMeterRef={(el) => {
                          if (el) meterRefs.current.set(schema.key, el);
                          else meterRefs.current.delete(schema.key);
                        }}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 2. Collapsible Falloff Section + Live SVG Curve */}
          <div className="rounded-[6px] bg-[#141516] border border-[#23252a] overflow-hidden">
            <button
              type="button"
              onClick={() => setFalloffOpen((v) => !v)}
              className="w-full h-8 px-2.5 flex items-center justify-between text-[11px] font-medium text-[#f7f8f8] hover:bg-[#18191a] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <span className="font-mono text-[10px] tracking-[0.08em] uppercase text-[#d0d6e0]">
                  Falloff · 衰减场
                </span>
                <span
                  className={`px-1 py-0.5 rounded-[3px] font-mono text-[8px] ${
                    falloffEnabled
                      ? 'bg-[#FF5900]/15 text-[#FF5900]'
                      : 'bg-[#0f1011] text-[#62666d]'
                  }`}
                >
                  {falloffEnabled ? 'ON' : 'OFF'}
                </span>
              </div>
              {falloffOpen ? (
                <ChevronDown className="w-3.5 h-3.5 text-[#8a8f98]" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-[#8a8f98]" />
              )}
            </button>

            {falloffOpen && (
              <div className="p-2.5 pt-2 border-t border-[#23252a] space-y-2.5 bg-[#0f1011]/60">
                {/* Enable Falloff & 3D Wireframe Gizmo Toggles */}
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      props.onUpdateParam(
                        selectedDeformer.id,
                        'falloffEnabled',
                        !falloffEnabled
                      )
                    }
                    className={`h-7 px-2 rounded-[4px] border text-[10px] transition-colors cursor-pointer ${
                      falloffEnabled
                        ? 'bg-[#18191a] border-[#FF5900] text-[#f7f8f8] font-medium'
                        : 'bg-[#141516] border-[#23252a] text-[#8a8f98] hover:text-[#d0d6e0]'
                    }`}
                  >
                    {falloffEnabled ? '衰减场：已启用' : '启用衰减场'}
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      props.onUpdateParam(
                        selectedDeformer.id,
                        'showFalloffGizmo',
                        !showFalloffGizmo
                      )
                    }
                    className={`h-7 px-2 rounded-[4px] border text-[10px] transition-colors cursor-pointer ${
                      showFalloffGizmo && falloffEnabled
                        ? 'bg-[#18191a] border-[#34343a] text-[#f7f8f8]'
                        : 'bg-[#141516] border-[#23252a] text-[#8a8f98] hover:text-[#d0d6e0]'
                    }`}
                  >
                    3D 衰减场线框：{showFalloffGizmo ? '显' : '隐'}
                  </button>
                </div>

                {/* 7-Button Falloff Shape Grid */}
                <div className="space-y-1">
                  <span className="text-[10px] text-[#8a8f98]">Falloff Shape</span>
                  <div className="grid grid-cols-4 gap-1">
                    {FALLOFF_SHAPE_OPTIONS.map((opt) => {
                      const active = falloffShape === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() =>
                            props.onUpdateParam(
                              selectedDeformer.id,
                              'falloffShape',
                              opt.value
                            )
                          }
                          className={`h-6 px-1 rounded-[4px] border font-mono text-[9px] transition-colors cursor-pointer truncate ${
                            active
                              ? 'bg-[#18191a] border-[#FF5900] text-[#f7f8f8] font-medium'
                              : 'bg-[#141516] border-[#23252a] text-[#8a8f98] hover:text-[#d0d6e0]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Live SVG Falloff Curve Chart (48 samples via evaluateFalloffCurve) */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between font-mono text-[9px] text-[#8a8f98]">
                    <span>FALLOFF CURVE</span>
                    <span className="tabular-nums">
                      INNER {Math.round(curveGeometry.innerNorm * 100)}% · POW{' '}
                      {falloffCurvePower.toFixed(2)}
                    </span>
                  </div>
                  <div className="rounded-[4px] bg-[#030303] border border-[#23252a] overflow-hidden">
                    <svg
                      viewBox={`0 0 ${SVG_W} ${SVG_H}`}
                      className="w-full h-[68px] block"
                      aria-label="Falloff Curve Visualizer"
                    >
                      {/* Reference Grid Lines */}
                      <line
                        x1={SVG_PAD_X}
                        y1={SVG_PAD_Y}
                        x2={SVG_W - SVG_PAD_X}
                        y2={SVG_PAD_Y}
                        stroke="#23252a"
                        strokeWidth="0.75"
                      />
                      <line
                        x1={SVG_PAD_X}
                        y1={SVG_H / 2}
                        x2={SVG_W - SVG_PAD_X}
                        y2={SVG_H / 2}
                        stroke="#23252a"
                        strokeWidth="0.75"
                        strokeDasharray="2 3"
                      />
                      <line
                        x1={SVG_PAD_X}
                        y1={SVG_H - SVG_PAD_Y}
                        x2={SVG_W - SVG_PAD_X}
                        y2={SVG_H - SVG_PAD_Y}
                        stroke="#23252a"
                        strokeWidth="0.75"
                      />

                      {/* Inner Range Marker */}
                      <line
                        x1={curveGeometry.innerX}
                        y1={SVG_PAD_Y}
                        x2={curveGeometry.innerX}
                        y2={SVG_H - SVG_PAD_Y}
                        stroke={falloffEnabled ? '#FF5900' : '#62666d'}
                        strokeOpacity="0.45"
                        strokeWidth="1"
                        strokeDasharray="3 2"
                      />

                      {/* Curve Area Fill */}
                      <polygon
                        points={curveGeometry.areaPoints}
                        fill={
                          falloffEnabled
                            ? 'rgba(255, 89, 0, 0.14)'
                            : 'rgba(138, 143, 152, 0.08)'
                        }
                      />

                      {/* Curve Stroke */}
                      <polyline
                        points={curveGeometry.linePoints}
                        fill="none"
                        stroke={falloffEnabled ? '#FF5900' : '#62666d'}
                        strokeWidth="1.6"
                        strokeLinejoin="round"
                        strokeLinecap="round"
                      />

                      {/* Corner Axis Labels */}
                      <text
                        x={SVG_PAD_X + 2}
                        y={SVG_PAD_Y + 8}
                        fill="#62666d"
                        fontSize="7"
                        fontFamily="monospace"
                      >
                        1.0
                      </text>
                      <text
                        x={SVG_W - SVG_PAD_X - 2}
                        y={SVG_H - SVG_PAD_Y - 3}
                        fill="#62666d"
                        fontSize="7"
                        fontFamily="monospace"
                        textAnchor="end"
                      >
                        {invertFalloff ? 'INVERTED' : 'RANGE'}
                      </text>
                    </svg>
                  </div>
                </div>

                {/* Falloff Range, Inner Range, Curve Power Sliders */}
                {(['falloffRange', 'falloffInnerRange', 'falloffCurvePower'] as const).map(
                  (key) => {
                    const schema = falloffSchemasMap.get(key);
                    if (!schema) return null;
                    return (
                      <DeformerParamRow
                        key={`${selectedDeformer.id}-${key}`}
                        schema={schema}
                        value={selectedDeformer.params[key] ?? schema.defaultValue}
                        binding={selectedDeformer.bindings[key] ?? null}
                        isBindOpen={openBindKey === `${selectedDeformer.id}:${key}`}
                        onToggleBindOpen={() =>
                          setOpenBindKey((prev) =>
                            prev === `${selectedDeformer.id}:${key}`
                              ? null
                              : `${selectedDeformer.id}:${key}`
                          )
                        }
                        onChangeValue={(v) =>
                          props.onUpdateParam(selectedDeformer.id, key, v)
                        }
                        onChangeBinding={(b) =>
                          props.onSetBinding(selectedDeformer.id, key, b)
                        }
                        setMeterRef={(el) => {
                          if (el) meterRefs.current.set(key, el);
                          else meterRefs.current.delete(key);
                        }}
                      />
                    );
                  }
                )}

                {/* Invert Falloff Toggle */}
                <button
                  type="button"
                  onClick={() =>
                    props.onUpdateParam(
                      selectedDeformer.id,
                      'invertFalloff',
                      !invertFalloff
                    )
                  }
                  className={`w-full h-7 px-2.5 rounded-[4px] border text-[10px] flex items-center justify-between transition-colors cursor-pointer ${
                    invertFalloff
                      ? 'bg-[#18191a] border-[#FF5900] text-[#f7f8f8]'
                      : 'bg-[#141516] border-[#23252a] text-[#8a8f98] hover:text-[#d0d6e0]'
                  }`}
                >
                  <span>Invert Falloff · 反转衰减场</span>
                  <span className="font-mono text-[9px]">
                    {invertFalloff ? 'ON' : 'OFF'}
                  </span>
                </button>
              </div>
            )}
          </div>

          {/* 3. Collapsible Transform Section */}
          <div className="rounded-[6px] bg-[#141516] border border-[#23252a] overflow-hidden">
            <div className="h-8 px-2.5 flex items-center justify-between hover:bg-[#18191a] transition-colors">
              <button
                type="button"
                onClick={() => setTransformOpen((v) => !v)}
                className="flex-1 h-full flex items-center gap-1.5 text-left cursor-pointer"
              >
                <span className="font-mono text-[10px] tracking-[0.08em] uppercase text-[#d0d6e0]">
                  Transform · 空间变换
                </span>
              </button>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleResetTransform}
                  title="复位 Transform"
                  className="h-5 px-1.5 rounded-[3px] bg-[#0f1011] border border-[#23252a] hover:border-[#34343a] text-[9px] font-mono text-[#8a8f98] hover:text-[#f7f8f8] flex items-center gap-1 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-2.5 h-2.5" />
                  <span>复位</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTransformOpen((v) => !v)}
                  className="p-0.5 text-[#8a8f98] hover:text-[#f7f8f8] cursor-pointer"
                >
                  {transformOpen ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>

            {transformOpen && (
              <div className="p-2.5 pt-2 border-t border-[#23252a] space-y-2.5 bg-[#0f1011]/60">
                <TransformGroup
                  title="Position (X / Y / Z)"
                  keys={['posX', 'posY', 'posZ']}
                  axisLabels={['X', 'Y', 'Z']}
                  node={selectedDeformer}
                  schemaMap={transformSchemasMap}
                  onUpdateParam={props.onUpdateParam}
                />
                <TransformGroup
                  title="Rotation (Heading / Pitch / Bank)"
                  keys={['rotHeading', 'rotPitch', 'rotBank']}
                  axisLabels={['H', 'P', 'B']}
                  node={selectedDeformer}
                  schemaMap={transformSchemasMap}
                  onUpdateParam={props.onUpdateParam}
                />
                <TransformGroup
                  title="Scale (X / Y / Z)"
                  keys={['scaleX', 'scaleY', 'scaleZ']}
                  axisLabels={['X', 'Y', 'Z']}
                  node={selectedDeformer}
                  schemaMap={transformSchemasMap}
                  onUpdateParam={props.onUpdateParam}
                />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * Compact Transform Axis Group
 * ========================================================================== */
function TransformGroup(props: {
  title: string;
  keys: readonly [string, string, string];
  axisLabels: readonly [string, string, string];
  node: GraphNode;
  schemaMap: Map<string, ParamSchema>;
  onUpdateParam: (nodeId: string, key: string, value: ParamValue) => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="font-mono text-[9px] tracking-[0.06em] text-[#8a8f98] uppercase">
        {props.title}
      </div>
      <div className="space-y-1.5">
        {props.keys.map((key, idx) => {
          const schema = props.schemaMap.get(key);
          const min = schema?.min ?? -12;
          const max = schema?.max ?? 12;
          const step = schema?.step ?? 0.1;
          const defVal = Number(schema?.defaultValue ?? 0);
          const val = Number(props.node.params[key] ?? defVal);
          const unit = schema?.unit ?? '';

          return (
            <div key={key} className="flex items-center gap-2">
              <span className="w-4 font-mono text-[9px] text-[#8a8f98] shrink-0">
                {props.axisLabels[idx]}
              </span>
              <input
                type="range"
                min={min}
                max={max}
                step={step}
                value={val}
                onChange={(e) =>
                  props.onUpdateParam(props.node.id, key, parseFloat(e.target.value))
                }
                className="flex-1 vj-slider"
              />
              <span className="w-11 text-right font-mono text-[10px] tabular-nums text-[#8a8f98] shrink-0">
                {val.toFixed(step >= 1 ? 0 : 2)}
                {unit}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ============================================================================
 * Notch Deformer Parameter Row (Number + MOD Bus / Select / Boolean)
 * ========================================================================== */
interface DeformerParamRowProps {
  schema: ParamSchema;
  value: ParamValue;
  binding: ParamBinding | null;
  isBindOpen: boolean;
  onToggleBindOpen: () => void;
  onChangeValue: (val: ParamValue) => void;
  onChangeBinding: (binding: ParamBinding | null) => void;
  setMeterRef: (el: HTMLDivElement | null) => void;
}

function DeformerParamRow({
  schema,
  value,
  binding,
  isBindOpen,
  onToggleBindOpen,
  onChangeValue,
  onChangeBinding,
  setMeterRef,
}: DeformerParamRowProps) {
  if (schema.type === 'boolean') {
    const checked = Boolean(value);
    return (
      <button
        type="button"
        onClick={() => onChangeValue(!checked)}
        className={`w-full h-7 px-2.5 rounded-[4px] border text-[11px] flex items-center justify-between transition-colors cursor-pointer ${
          checked
            ? 'bg-[#18191a] border-[#FF5900] text-[#f7f8f8]'
            : 'bg-[#141516] border-[#23252a] text-[#8a8f98] hover:text-[#d0d6e0]'
        }`}
      >
        <span className="truncate">{schema.label}</span>
        <span className="font-mono text-[9px] shrink-0">{checked ? 'ON' : 'OFF'}</span>
      </button>
    );
  }

  if (schema.type === 'select' && schema.options) {
    const cols =
      schema.options.length === 2
        ? 'grid-cols-2'
        : schema.options.length === 3
          ? 'grid-cols-3'
          : 'grid-cols-2';
    return (
      <div className="space-y-1">
        <div className="text-[10px] text-[#8a8f98]">{schema.label}</div>
        <div className={`grid ${cols} gap-1`}>
          {schema.options.map((opt) => {
            const active = String(value) === opt.value;
            return (
              <button
                type="button"
                key={opt.value}
                title={opt.label}
                onClick={() => onChangeValue(opt.value)}
                className={`h-6 px-1.5 rounded-[4px] border text-[10px] transition-colors cursor-pointer truncate ${
                  active
                    ? 'bg-[#18191a] border-[#FF5900] text-[#f7f8f8] font-medium'
                    : 'bg-[#141516] border-[#23252a] text-[#8a8f98] hover:text-[#d0d6e0]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  const numVal = Number(value ?? schema.defaultValue);
  const bindSourceMeta = binding
    ? MODULATION_SOURCES.find((s) => s.id === binding.source)
    : null;

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-[#d0d6e0] truncate">{schema.label}</span>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="font-mono text-[10px] tabular-nums text-[#8a8f98]">
            {numVal.toFixed(schema.step && schema.step >= 1 ? 0 : 2)}
            {schema.unit ?? ''}
          </span>

          {schema.modulatable && (
            <button
              type="button"
              onClick={onToggleBindOpen}
              title="绑定音频 Bass / Mid / Treble / Beat / LFO 实时调制"
              className={`px-1.5 py-0.5 rounded-[3px] text-[8px] font-mono uppercase border transition-colors cursor-pointer ${
                binding
                  ? 'bg-[#18191a] border-[#FF5900] text-[#FF5900]'
                  : 'bg-[#141516] border-[#23252a] text-[#8a8f98] hover:text-[#f7f8f8]'
              }`}
            >
              {bindSourceMeta ? bindSourceMeta.shortLabel : 'MOD'}
            </button>
          )}
        </div>
      </div>

      <input
        type="range"
        min={schema.min ?? 0}
        max={schema.max ?? 1}
        step={schema.step ?? 0.05}
        value={numVal}
        onChange={(e) => onChangeValue(parseFloat(e.target.value))}
        className="w-full vj-slider"
      />

      {schema.modulatable && (
        <div className="h-[2px] w-full bg-[#23252a] overflow-hidden">
          <div
            ref={setMeterRef}
            className="h-full transition-none"
            style={{
              width: '0%',
              backgroundColor: binding ? '#FF5900' : '#62666d',
            }}
          />
        </div>
      )}

      {isBindOpen && schema.modulatable && (
        <div className="p-2 rounded-[6px] bg-[#141516] border border-[#FF5900]/50 space-y-1.5">
          <div className="flex items-center justify-between text-[9px] font-mono">
            <span className="text-[#FF5900] uppercase">MODULATION BUS</span>
            {binding && (
              <button
                type="button"
                onClick={() => onChangeBinding(null)}
                className="flex items-center gap-0.5 text-[#8a8f98] hover:text-[#f7f8f8] cursor-pointer"
              >
                <X className="w-2.5 h-2.5" /> CLEAR
              </button>
            )}
          </div>

          <div className="grid grid-cols-3 gap-1">
            {MODULATION_SOURCES.map((src) => {
              const selected = binding?.source === src.id;
              return (
                <button
                  type="button"
                  key={src.id}
                  onClick={() =>
                    onChangeBinding({
                      source: src.id as ModulationSource,
                      amount: binding?.amount ?? 0.6,
                    })
                  }
                  className={`py-0.5 px-1 rounded-[3px] text-[9px] font-mono border transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[#FF5900] border-[#FF5900] text-[#010102] font-semibold'
                      : 'bg-[#18191a] border-[#23252a] text-[#8a8f98] hover:text-[#f7f8f8]'
                  }`}
                >
                  {src.shortLabel}
                </button>
              );
            })}
          </div>

          {binding && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[9px] font-mono text-[#8a8f98]">
                <span>AMOUNT</span>
                <span className="text-[#FF5900] tabular-nums">
                  {binding.amount > 0
                    ? `+${binding.amount.toFixed(2)}`
                    : binding.amount.toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                min={-1.8}
                max={1.8}
                step={0.05}
                value={binding.amount}
                onChange={(e) =>
                  onChangeBinding({
                    source: binding.source,
                    amount: parseFloat(e.target.value),
                  })
                }
                className="w-full vj-slider"
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
