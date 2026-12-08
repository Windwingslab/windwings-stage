import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Power, Trash2, X, Zap } from 'lucide-react';
import {
  MODULATION_SOURCES,
  type LiveSignals,
  type ModulationSource,
  type PaletteId,
} from '../types/signals';
import type {
  EvaluatedStageFrame,
  GraphNode,
  ParamBinding,
  ParamSchema,
  ParamValue,
} from '../graph/types';
import type { FrameTelemetry } from '../engine/FastFrameGovernor';
import { MATTING_MODES, type MattingMode } from '../scenes/PerformerMotionScene';
import {
  BODY_EMITTER_PRESETS,
  type BodyEmitterPreset,
} from '../scenes/BodyParticleEmitterScene';
import { CATEGORY_META, NODE_REGISTRY } from '../graph/registry';
import { PALETTE_LIST } from '../scenes/palettes';
import { SpectrumCanvas } from './SpectrumCanvas';

interface NodeInspectorProps {
  node: GraphNode | null;
  paletteId: PaletteId;
  signalsRef: React.RefObject<LiveSignals>;
  evaluatedFrameRef: React.RefObject<EvaluatedStageFrame | null>;
  telemetry: FrameTelemetry;
  mattingMode: MattingMode;
  bgRemoval: number;
  emitterPreset: BodyEmitterPreset;
  globalDensity: number;
  renderScale: number;
  targetFps: number;
  onChangeMattingMode: (mode: MattingMode) => void;
  onChangeBgRemoval: (val: number) => void;
  onChangeEmitterPreset: (preset: BodyEmitterPreset) => void;
  onChangeGlobalDensity: (val: number) => void;
  onChangeRenderScale: (val: number) => void;
  onChangeTargetFps: (val: number) => void;
  onSelectPalette: (id: PaletteId) => void;
  onUpdateParam: (nodeId: string, key: string, value: ParamValue) => void;
  onSetBinding: (nodeId: string, key: string, binding: ParamBinding | null) => void;
  onToggleEnabled: (nodeId: string) => void;
  onDeleteNode: (nodeId: string) => void;
  onTriggerPulse: () => void;
}

export function NodeInspector(props: NodeInspectorProps) {
  const [openBindKey, setOpenBindKey] = useState<string | null>(null);
  const [engineOpen, setEngineOpen] = useState(true);
  const meterRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  useEffect(() => {
    let rafId = 0;
    let skip = 0;
    const node = props.node;
    if (!node) return;
    const def = NODE_REGISTRY[node.type];

    const tick = () => {
      rafId = requestAnimationFrame(tick);
      skip = (skip + 1) & 1;
      if (skip !== 0) return; // 30Hz lightweight DOM meter update
      const frame = props.evaluatedFrameRef.current;
      const evalNode = frame?.byId.get(node.id);
      if (!evalNode) return;

      for (const schema of def.params) {
        if (schema.type !== 'number') continue;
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
  }, [props.node, props.evaluatedFrameRef]);

  const node = props.node;
  const def = node ? NODE_REGISTRY[node.type] : null;
  const cat = def ? CATEGORY_META[def.category] : null;

  return (
    <aside className="fixed top-[82px] right-2.5 bottom-2.5 w-[272px] z-20 flex flex-col rounded-[6px] ww-panel overflow-hidden select-none">
      {/* Technical Header */}
      <div className="h-[28px] px-2.5 border-b border-white/[0.08] flex items-center justify-between shrink-0 bg-[#0e0f11]/60">
        <div className="flex items-center gap-1.5">
          <span className="w-1 h-2.5 bg-[#FF5900]" />
          <span className="font-mono text-[10px] tracking-[0.1em] text-[#F4F4F2] uppercase">
            INSPECTOR
          </span>
          <span className="text-[10px] text-[#8A8C8E]">// 参数调制</span>
        </div>
        {node && def && (
          <div className="flex items-center gap-1">
            <button
              onClick={() => props.onToggleEnabled(node.id)}
              title={node.enabled ? '旁路关闭' : '启用节点'}
              className={`p-0.5 rounded-[3px] transition cursor-pointer ${
                node.enabled
                  ? 'text-[#FF5900] bg-[#FF5900]/14'
                  : 'text-[#8A8C8E] hover:text-[#F4F4F2]'
              }`}
            >
              <Power className="w-3 h-3" />
            </button>
            {def.removable && (
              <button
                onClick={() => props.onDeleteNode(node.id)}
                title="删除节点"
                className="p-0.5 rounded-[3px] text-[#8A8C8E] hover:text-[#FF5900] transition cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto vj-scroll p-2.5 space-y-3">
        <SpectrumCanvas signalsRef={props.signalsRef} paletteId={props.paletteId} />

        {/* Always-Accessible Global Engine Controls: AI Matting, Depth Channel, Body Particle Presets, Particle Density & FPS */}
        <div className="rounded-[4px] bg-[#101113]/85 border border-[#FF5900]/35 overflow-hidden">
          <button
            type="button"
            onClick={() => setEngineOpen((v) => !v)}
            className="w-full px-2 py-1.5 flex items-center justify-between bg-[#151619] border-b border-white/[0.06] cursor-pointer"
          >
            <div className="flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-[#FF5900]" />
              <span className="font-mono text-[9px] tracking-[0.08em] text-[#F4F4F2] uppercase">
                抠像 · 深度 · 密度 · 帧率总控
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span
                className={`font-mono text-[9px] font-semibold ${
                  props.telemetry.fps >= 30 ? 'text-emerald-400' : 'text-[#FF5900]'
                }`}
              >
                {props.telemetry.fps} FPS
              </span>
              {engineOpen ? (
                <ChevronUp className="w-3 h-3 text-[#8A8C8E]" />
              ) : (
                <ChevronDown className="w-3 h-3 text-[#8A8C8E]" />
              )}
            </div>
          </button>

          {engineOpen && (
            <div className="p-2 space-y-2.5">
              {/* 1. AI Portrait Cutout & Depth Channel Quick Switcher */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-[#A8BBD6]">AI 人像抠图 & 深度通道</span>
                  <span className="font-mono text-[9px] text-[#FF5900]">
                    去背景 {Math.round(props.bgRemoval * 100)}%
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {MATTING_MODES.map((m) => {
                    const active = props.mattingMode === m.id;
                    return (
                      <button
                        type="button"
                        key={m.id}
                        onClick={() => props.onChangeMattingMode(m.id)}
                        className={`py-1 px-1 rounded-[3px] border text-[9px] transition cursor-pointer truncate ${
                          active
                            ? 'bg-[#FF5900]/18 border-[#FF5900] text-[#F4F4F2] font-semibold'
                            : 'bg-[#171819] border-white/[0.07] text-[#8A8C8E] hover:text-[#F4F4F2]'
                        }`}
                      >
                        {m.shortLabel}
                      </button>
                    );
                  })}
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={props.bgRemoval}
                  onChange={(e) => props.onChangeBgRemoval(parseFloat(e.target.value))}
                  className="w-full vj-slider"
                />
              </div>

              {/* 2. Continuous Body Particle Emitter Presets & Global Density */}
              <div className="space-y-1 pt-1.5 border-t border-white/[0.06]">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-[#A8BBD6]">身体连续粒子预设</span>
                  <span className="font-mono text-[9px] text-[#FF5900]">
                    密度 {Math.round(props.globalDensity * 100)}%
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {BODY_EMITTER_PRESETS.map((p) => {
                    const active = props.emitterPreset === p.id;
                    return (
                      <button
                        type="button"
                        key={p.id}
                        onClick={() => props.onChangeEmitterPreset(p.id)}
                        className={`py-1 px-1 rounded-[3px] border text-[9px] transition cursor-pointer truncate ${
                          active
                            ? 'bg-[#FF5900]/18 border-[#FF5900] text-[#F4F4F2] font-semibold'
                            : 'bg-[#171819] border-white/[0.07] text-[#8A8C8E] hover:text-[#F4F4F2]'
                        }`}
                      >
                        {p.shortLabel}
                      </button>
                    );
                  })}
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={2.0}
                  step={0.05}
                  value={props.globalDensity}
                  onChange={(e) => props.onChangeGlobalDensity(parseFloat(e.target.value))}
                  className="w-full vj-slider"
                />
              </div>

              {/* 3. Real-Time FPS Target & Render Scale (Guarantees 30-60 FPS) */}
              <div className="grid grid-cols-2 gap-2 pt-1.5 border-t border-white/[0.06]">
                <div className="space-y-1">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-[#8A8C8E]">目标帧率</span>
                    <span className="font-mono text-[9px] text-[#F4F4F2]">
                      {props.targetFps} FPS
                    </span>
                  </div>
                  <input
                    type="range"
                    min={24}
                    max={60}
                    step={2}
                    value={props.targetFps}
                    onChange={(e) => props.onChangeTargetFps(parseFloat(e.target.value))}
                    className="w-full vj-slider"
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-[#8A8C8E]">渲染画质(提帧)</span>
                    <span className="font-mono text-[9px] text-[#A8BBD6]">
                      {props.renderScale.toFixed(2)}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.45}
                    max={1.5}
                    step={0.05}
                    value={props.renderScale}
                    onChange={(e) => props.onChangeRenderScale(parseFloat(e.target.value))}
                    className="w-full vj-slider"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {node && def && cat ? (
          <div className="space-y-2.5">
            <div className="p-2 rounded-[4px] bg-[#101113]/75 border border-white/[0.08]">
              <div className="flex items-center justify-between">
                <span
                  className="text-[9px] font-mono tracking-wider uppercase px-1.5 py-0.2 rounded-[2px]"
                  style={{ color: cat.color, backgroundColor: cat.bg }}
                >
                  {cat.label}
                </span>
                <span className="text-[9px] font-mono text-[#8A8C8E]">{def.shortName}</span>
              </div>
              <div className="mt-1 text-xs font-semibold text-[#F4F4F2]">{node.label}</div>
              <div className="text-[10px] text-[#8A8C8E] mt-0.5 leading-relaxed">
                {def.description}
              </div>
            </div>

            <div className="space-y-2.5">
              {def.params.map((schema) => (
                <InspectorParamRow
                  key={`${node.id}-${schema.key}`}
                  schema={schema}
                  value={node.params[schema.key] ?? schema.defaultValue}
                  binding={node.bindings[schema.key] ?? null}
                  isBindOpen={openBindKey === `${node.id}:${schema.key}`}
                  onToggleBindOpen={() =>
                    setOpenBindKey((prev) =>
                      prev === `${node.id}:${schema.key}` ? null : `${node.id}:${schema.key}`
                    )
                  }
                  onChangeValue={(val) => props.onUpdateParam(node.id, schema.key, val)}
                  onChangeBinding={(b) => props.onSetBinding(node.id, schema.key, b)}
                  setMeterRef={(el) => {
                    if (el) meterRefs.current.set(schema.key, el);
                    else meterRefs.current.delete(schema.key);
                  }}
                />
              ))}
            </div>
          </div>
        ) : (
          <div className="text-[11px] text-[#8A8C8E] text-center py-6 font-mono">
            SELECT A NODE IN PATCHBAY
          </div>
        )}

        {/* Global Stage Color Palettes */}
        <div className="pt-2 border-t border-white/[0.08] space-y-1.5">
          <div className="font-mono text-[9px] tracking-[0.12em] text-[#8A8C8E] uppercase">
            COLOR LUT // 舞台色域
          </div>
          <div className="grid grid-cols-2 gap-1">
            {PALETTE_LIST.map((p) => {
              const active = props.paletteId === p.id;
              return (
                <button
                  key={p.id}
                  onClick={() => props.onSelectPalette(p.id)}
                  className={`flex items-center gap-1.5 px-2 py-1 rounded-[3px] border text-[10px] transition cursor-pointer ${
                    active
                      ? 'bg-[#FF5900]/12 border-[#FF5900]/55 text-[#F4F4F2] font-medium'
                      : 'bg-[#101113]/50 border-white/[0.07] text-[#8A8C8E] hover:text-[#F4F4F2]'
                  }`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-[1.5px] shrink-0"
                    style={{
                      background: `linear-gradient(135deg, ${p.primaryHex}, ${p.secondaryHex})`,
                    }}
                  />
                  <span className="truncate">{p.name}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Footer Strobe Trigger */}
      <div className="p-2.5 border-t border-white/[0.08] shrink-0 space-y-1.5 bg-[#0e0f11]/50">
        <button
          onClick={props.onTriggerPulse}
          className="w-full h-[28px] flex items-center justify-center gap-1.5 rounded-[4px] bg-[#FF5900]/14 border border-[#FF5900]/55 hover:bg-[#FF5900] text-[#F4F4F2] hover:text-[#171819] text-[11px] font-mono tracking-wider uppercase transition cursor-pointer"
        >
          <Zap className="w-3 h-3" />
          <span>TRIGGER PULSE · SPACE</span>
        </button>
        <div className="flex items-center justify-between text-[9px] text-[#8A8C8E] font-mono">
          <span>[1-6] CUE</span>
          <span>[W/E/R] GIZMO</span>
          <span>[`] CLI</span>
          <span>[H] HUD</span>
        </div>
      </div>
    </aside>
  );
}

interface InspectorParamRowProps {
  schema: ParamSchema;
  value: ParamValue;
  binding: ParamBinding | null;
  isBindOpen: boolean;
  onToggleBindOpen: () => void;
  onChangeValue: (val: ParamValue) => void;
  onChangeBinding: (binding: ParamBinding | null) => void;
  setMeterRef: (el: HTMLDivElement | null) => void;
}

function InspectorParamRow({
  schema,
  value,
  binding,
  isBindOpen,
  onToggleBindOpen,
  onChangeValue,
  onChangeBinding,
  setMeterRef,
}: InspectorParamRowProps) {
  if (schema.type === 'select' && schema.options) {
    const cols =
      schema.options.length >= 6
        ? 'grid-cols-4'
        : schema.options.length === 4
          ? 'grid-cols-4'
          : 'grid-cols-3';
    return (
      <div className="space-y-1">
        <div className="text-[10px] text-[#8A8C8E]">{schema.label}</div>
        <div className={`grid ${cols} gap-1`}>
          {schema.options.map((opt) => {
            const active = String(value) === opt.value;
            return (
              <button
                key={opt.value}
                onClick={() => onChangeValue(opt.value)}
                className={`py-1 px-1 rounded-[3px] border text-[10px] transition cursor-pointer truncate ${
                  active
                    ? 'bg-[#FF5900]/15 border-[#FF5900]/60 text-[#F4F4F2] font-medium'
                    : 'bg-[#101113]/60 border-white/[0.07] text-[#8A8C8E] hover:border-white/[0.16] hover:text-[#F4F4F2]'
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
        <span className="text-[11px] text-[#F4F4F2]/90 truncate">{schema.label}</span>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="font-mono text-[10px] text-[#A8BBD6]">
            {numVal.toFixed(schema.step && schema.step >= 1 ? 0 : 2)}
            {schema.unit ?? ''}
          </span>

          {schema.modulatable && (
            <button
              onClick={onToggleBindOpen}
              title="绑定实时音频 / 手势 / LFO 信号调制"
              className={`flex items-center gap-0.5 px-1.5 py-0.2 rounded-[2px] text-[8px] font-mono uppercase border transition cursor-pointer ${
                binding
                  ? 'bg-[#FF5900]/16 border-[#FF5900]/60 text-[#FF5900]'
                  : 'bg-[#101113]/70 border-white/[0.08] text-[#8A8C8E] hover:text-[#F4F4F2]'
              }`}
            >
              <span>{bindSourceMeta ? bindSourceMeta.shortLabel : 'MOD'}</span>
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
        <div className="h-[2px] w-full bg-white/[0.06] overflow-hidden">
          <div
            ref={setMeterRef}
            className="h-full transition-none"
            style={{
              width: '0%',
              backgroundColor: binding ? '#FF5900' : 'rgba(168, 187, 214, 0.38)',
            }}
          />
        </div>
      )}

      {isBindOpen && schema.modulatable && (
        <div className="p-2 rounded-[4px] bg-[#101113]/90 border border-[#FF5900]/40 space-y-1.5">
          <div className="flex items-center justify-between text-[9px] font-mono">
            <span className="text-[#FF5900] uppercase">MODULATION BUS</span>
            {binding && (
              <button
                onClick={() => onChangeBinding(null)}
                className="flex items-center gap-0.5 text-[#8A8C8E] hover:text-[#F4F4F2] cursor-pointer"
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
                  key={src.id}
                  onClick={() =>
                    onChangeBinding({
                      source: src.id as ModulationSource,
                      amount: binding?.amount ?? 0.6,
                    })
                  }
                  className={`py-0.5 px-1 rounded-[2px] text-[9px] font-mono border transition cursor-pointer ${
                    selected
                      ? 'bg-[#FF5900] border-[#FF5900] text-[#171819] font-semibold'
                      : 'bg-[#171819] border-white/[0.08] text-[#8A8C8E] hover:text-[#F4F4F2]'
                  }`}
                >
                  {src.shortLabel}
                </button>
              );
            })}
          </div>

          {binding && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[9px] font-mono text-[#8A8C8E]">
                <span>AMOUNT</span>
                <span className="text-[#FF5900]">
                  {binding.amount > 0 ? `+${binding.amount.toFixed(2)}` : binding.amount.toFixed(2)}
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
