import { useEffect, useRef, useState } from 'react';
import {
  Box,
  Camera,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Eye,
  EyeOff,
  FolderUp,
  Grid,
  Layers,
  Maximize2,
  Move,
  Network,
  PlayCircle,
  Plus,
  Power,
  RotateCcw,
  RotateCw,
  Settings,
  Sliders,
  Sparkles,
  Sun,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import type { WorkflowStep } from './TopStudioBar';
import { SpectrumCanvas } from './SpectrumCanvas';
import { DeformerInspector } from './DeformerInspector';
import type { FrameTelemetry } from '../engine/FastFrameGovernor';
import {
  MODULATION_SOURCES,
  type LiveSignals,
  type ModulationSource,
  type PaletteId,
} from '../types/signals';
import type {
  DeformerNodeType,
  EvaluatedStageFrame,
  GraphNode,
  ParamBinding,
  ParamSchema,
  ParamValue,
} from '../graph/types';
import { CATEGORY_META, NODE_REGISTRY } from '../graph/registry';
import { STAGE_PRESETS } from '../graph/presets';
import { PALETTE_LIST } from '../scenes/palettes';
import {
  MATTING_MODES,
  PERFORMER_FX_STYLES,
  type MattingMode,
  type PerformerFXStyle,
} from '../scenes/PerformerMotionScene';
import {
  BODY_EMITTER_PRESETS,
  type BodyEmitterPreset,
} from '../scenes/BodyParticleEmitterScene';
import {
  ADDABLE_3D_MODELS,
  type GizmoMode,
  type Stage3DActor,
  type StageModelKind,
  type StageSceneTemplate,
  type StudioLightingState,
} from '../scenes/Stage3DManager';
import type { StageCameraPreset } from '../scenes/StageRenderer';

export interface WorkflowDrawerProps {
  activeStep: WorkflowStep;
  drawerOpen: boolean;
  onToggleDrawer: () => void;

  // 01 // Scene Layout (3D Scene Builder + Studio Lighting & Camera)
  stageActors: Stage3DActor[];
  selectedActor: Stage3DActor | null;
  gizmoMode: GizmoMode;
  studioLighting: StudioLightingState;
  onSelectActor: (id: string | null) => void;
  onChangeGizmoMode: (mode: GizmoMode) => void;
  onAddPrimitive: (kind: StageModelKind) => void;
  onImportGLTF: (file: File) => void;
  onUpdateActor: (id: string, patch: Partial<Stage3DActor>) => void;
  onDuplicateActor: (id: string) => void;
  onDeleteActor: (id: string) => void;
  onLoadTemplate: (template: StageSceneTemplate) => void;
  onUpdateLighting: (patch: Partial<StudioLightingState>) => void;
  onSetCameraPreset: (preset: StageCameraPreset) => void;

  // 02 // Deformers & Portrait FX
  deformerNodes: GraphNode[];
  selectedNodeId: string;
  onAddDeformer: (type: DeformerNodeType) => void;
  onQuickAddDeformSphere: () => void;
  performerEnabled: boolean;
  onTogglePerformerLayer: () => void;
  onOpenConnectionSettings: () => void;
  mattingMode: MattingMode;
  bgRemoval: number;
  activePerformerStyle: PerformerFXStyle;
  performerParams: Partial<Record<string, ParamValue>>;
  abSplitActive: boolean;
  autoTourActive: boolean;
  emitterPreset: BodyEmitterPreset;
  globalDensity: number;
  emitterRate: number;
  onChangeMattingMode: (mode: MattingMode) => void;
  onChangeBgRemoval: (val: number) => void;
  onSelectPerformerStyle: (style: PerformerFXStyle) => void;
  onUpdatePerformerParam: (key: string, val: ParamValue) => void;
  onToggleAbSplit: () => void;
  onToggleAutoTour: () => void;
  onChangeEmitterPreset: (preset: BodyEmitterPreset) => void;
  onChangeGlobalDensity: (val: number) => void;
  onChangeEmitterRate: (val: number) => void;

  // 03 // Node Graph & Parameter Inspector
  showPatchbay: boolean;
  onTogglePatchbay: () => void;
  nodes: GraphNode[];
  selectedNode: GraphNode | null;
  evaluatedFrameRef: React.RefObject<EvaluatedStageFrame | null>;
  onSelectNode: (id: string) => void;
  onUpdateParam: (nodeId: string, key: string, value: ParamValue) => void;
  onSetBinding: (nodeId: string, key: string, binding: ParamBinding | null) => void;
  onToggleNodeEnabled: (nodeId: string) => void;
  onDeleteNode: (nodeId: string) => void;

  // 04 // Output & Telemetry
  telemetry: FrameTelemetry;
  renderScale: number;
  targetFps: number;
  activePresetId: string;
  paletteId: PaletteId;
  signalsRef: React.RefObject<LiveSignals>;
  onChangeTargetFps: (val: number) => void;
  onChangeRenderScale: (val: number) => void;
  onSelectPreset: (presetId: string) => void;
  onSelectPalette: (id: PaletteId) => void;
  onExportJson: () => void;
  onImportJson: (file: File) => void;
  onResetCamera: () => void;
  onOpenCLI: () => void;
  onToggleUiVisible: () => void;
}

const STEP_HEADERS: Record<WorkflowStep, string> = {
  scene: '01 // 场景布局',
  effects: '02 // 变形与特效',
  nodes: '03 // 节点连线',
  output: '04 // 现场输出',
};

const PBR_SWATCHES = [
  { hex: '#20242b', name: '黑曜石钛' },
  { hex: '#d8e4f2', name: '高光镜面铬' },
  { hex: '#FF5900', name: '风翮焰橙' },
  { hex: '#A8BBD6', name: '冷钢蓝' },
  { hex: '#eab308', name: '香槟金' },
  { hex: '#f7f8f8', name: '信号白' },
];

const KEY_LIGHT_SWATCHES = [
  { hex: '#FFF5EC', name: '演播室暖白' },
  { hex: '#FF5900', name: '风翮焰橙' },
  { hex: '#A8BBD6', name: '冷钢月光' },
  { hex: '#E8F1FF', name: '日光白' },
  { hex: '#FFD2A6', name: '钨丝金' },
];

const CAMERA_PRESETS: ReadonlyArray<{ id: StageCameraPreset; label: string }> = [
  { id: 'front', label: '正面' },
  { id: 'perspective', label: '45°' },
  { id: 'top', label: '顶视' },
  { id: 'side', label: '侧面' },
  { id: 'reset', label: '复位' },
];

const MODEL_GROUPS: ReadonlyArray<{
  key: 'deformable' | 'stage' | 'light';
  title: string;
}> = [
  { key: 'deformable', title: '推荐变形高密几何体' },
  { key: 'stage', title: '舞台建筑模型' },
  { key: 'light', title: '3D 灯光' },
];

interface FaderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display?: string;
  onChange: (val: number) => void;
}

function FaderRow({ label, value, min, max, step, display, onChange }: FaderRowProps) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-[#d0d6e0] truncate">{label}</span>
        <span className="font-mono text-[10px] tabular-nums text-[#8a8f98] shrink-0">
          {display ?? value.toFixed(step >= 1 ? 0 : 2)}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-full vj-slider"
      />
    </div>
  );
}

function SectionLabel({ title, right }: { title: string; right?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between">
      <span className="font-mono text-[10px] tracking-[0.08em] text-[#8a8f98] uppercase">
        {title}
      </span>
      {right}
    </div>
  );
}

export function WorkflowDrawer(props: WorkflowDrawerProps) {
  const [effectsTab, setEffectsTab] = useState<'deformers' | 'performer'>('deformers');
  const [advancedOpen, setAdvancedOpen] = useState(false);

  if (!props.drawerOpen) return null;

  return (
    <aside className="fixed top-[60px] right-3 bottom-3 w-[316px] z-20 rounded-[8px] bg-[#0f1011]/95 border border-[#23252a] flex flex-col overflow-hidden select-none">
      {/* Drawer Header */}
      <div className="h-[38px] px-3 border-b border-[#23252a] flex items-center justify-between shrink-0 bg-[#0f1011]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-[2px] h-3 bg-[#FF5900] shrink-0" />
          <span className="font-mono text-[11px] tracking-[0.08em] text-[#f7f8f8] uppercase truncate">
            {STEP_HEADERS[props.activeStep]}
          </span>
        </div>
        <button
          type="button"
          onClick={props.onToggleDrawer}
          title="收起工作区抽屉"
          className="p-1 rounded-[4px] text-[#8a8f98] hover:text-[#f7f8f8] hover:bg-[#18191a] transition cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Contextual Body */}
      <div className="flex-1 overflow-y-auto vj-scroll p-3 space-y-3.5">
        {props.activeStep === 'scene' && <SceneLayoutPanel {...props} />}
        {props.activeStep === 'effects' && (
          <EffectsAndDeformersPanel
            {...props}
            effectsTab={effectsTab}
            onChangeEffectsTab={setEffectsTab}
            advancedOpen={advancedOpen}
            onToggleAdvanced={() => setAdvancedOpen((v) => !v)}
          />
        )}
        {props.activeStep === 'nodes' && <NodesPanel {...props} />}
        {props.activeStep === 'output' && <OutputPanel {...props} />}
      </div>
    </aside>
  );
}

/* ============================================================================
 * 01 // Scene Layout Panel (Primary 3D Scene Builder)
 * ========================================================================== */
function SceneLayoutPanel(props: WorkflowDrawerProps) {
  const [showAddMenu, setShowAddMenu] = useState(false);
  const [lightingOpen, setLightingOpen] = useState(true);
  const gltfInputRef = useRef<HTMLInputElement | null>(null);

  const sel = props.selectedActor;
  const isLightActor = sel?.kind === 'point-light' || sel?.kind === 'spot-light';
  const lighting = props.studioLighting;

  const updateVecAxis = (
    field: 'position' | 'rotation',
    axisIdx: 0 | 1 | 2,
    val: number
  ) => {
    if (!sel) return;
    const next: [number, number, number] = [...sel[field]] as [number, number, number];
    next[axisIdx] = val;
    props.onUpdateActor(sel.id, { [field]: next });
  };

  return (
    <div className="space-y-3">
      {/* Top Quick Actions: + Add Model/Light & Import .GLB */}
      <div className="space-y-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowAddMenu((v) => !v)}
            className="flex-1 h-[30px] flex items-center justify-center gap-1.5 px-2.5 rounded-[4px] bg-[#18191a] border border-[#FF5900]/60 hover:bg-[#FF5900] text-[#f7f8f8] hover:text-[#010102] text-[11px] font-medium transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>添加模型 / 灯光</span>
          </button>

          <button
            type="button"
            onClick={() => gltfInputRef.current?.click()}
            title="导入外部 .glb / .gltf 三维模型"
            className="h-[30px] flex items-center gap-1 px-2.5 rounded-[4px] bg-[#141516] border border-[#23252a] hover:border-[#34343a] text-[#d0d6e0] hover:text-[#f7f8f8] text-[10px] font-mono transition-colors cursor-pointer shrink-0"
          >
            <FolderUp className="w-3 h-3" />
            <span>导入 .GLB</span>
          </button>
          <input
            ref={gltfInputRef}
            type="file"
            accept=".glb,.gltf"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) props.onImportGLTF(f);
              e.target.value = '';
            }}
          />
        </div>

        {/* Grouped Addable 3D Models / Lights Menu */}
        {showAddMenu && (
          <div className="p-2 rounded-[6px] bg-[#141516] border border-[#23252a] space-y-2.5 max-h-64 overflow-y-auto vj-scroll">
            {MODEL_GROUPS.map((grp) => {
              const items = ADDABLE_3D_MODELS.filter((m) => m.group === grp.key);
              if (items.length === 0) return null;
              return (
                <div key={grp.key} className="space-y-1">
                  <div className="flex items-center justify-between px-1">
                    <span
                      className={`font-mono text-[9px] tracking-[0.08em] uppercase ${
                        grp.key === 'deformable' ? 'text-[#FF5900]' : 'text-[#8a8f98]'
                      }`}
                    >
                      {grp.title}
                    </span>
                    {grp.key === 'deformable' && (
                      <span className="font-mono text-[8px] text-[#62666d]">HIGH-SUBDIV</span>
                    )}
                  </div>
                  <div className="space-y-0.5">
                    {items.map((m) => (
                      <button
                        type="button"
                        key={m.kind}
                        onClick={() => {
                          props.onAddPrimitive(m.kind);
                          setShowAddMenu(false);
                        }}
                        className="w-full text-left px-2 py-1.5 rounded-[4px] bg-[#0f1011] hover:bg-[#18191a] border border-transparent hover:border-[#23252a] transition-colors flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span className="text-[11px] text-[#f7f8f8] truncate">{m.label}</span>
                        <span className="text-[9px] font-mono text-[#8a8f98] truncate">
                          {m.desc}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* 1-Click Scene Template Chips */}
        <div className="space-y-1">
          <SectionLabel title="一键场景模板 // TEMPLATES" />
          <div className="grid grid-cols-3 gap-1">
            <button
              type="button"
              onClick={() => props.onLoadTemplate('plasma-sculpture')}
              className="h-7 px-1.5 rounded-[4px] bg-[#141516] hover:bg-[#18191a] border border-[#23252a] hover:border-[#FF5900]/70 text-[10px] text-[#d0d6e0] hover:text-[#f7f8f8] transition-colors cursor-pointer truncate flex items-center justify-center gap-1"
            >
              <Sparkles className="w-2.5 h-2.5 text-[#FF5900] shrink-0" />
              <span className="truncate">3D Plasma 示例</span>
            </button>
            <button
              type="button"
              onClick={() => props.onLoadTemplate('windwings-stage')}
              className="h-7 px-1.5 rounded-[4px] bg-[#141516] hover:bg-[#18191a] border border-[#23252a] hover:border-[#34343a] text-[10px] text-[#d0d6e0] hover:text-[#f7f8f8] transition-colors cursor-pointer truncate"
            >
              风翮舞台
            </button>
            <button
              type="button"
              onClick={() => props.onLoadTemplate('empty')}
              className="h-7 px-1.5 rounded-[4px] bg-[#141516] hover:bg-[#18191a] border border-[#23252a] hover:border-[#34343a] text-[10px] text-[#8a8f98] hover:text-[#f7f8f8] transition-colors cursor-pointer truncate"
            >
              清空
            </button>
          </div>
        </div>
      </div>

      {/* Scene Outliner */}
      <section className="space-y-1.5 pt-2 border-t border-[#23252a]">
        <SectionLabel
          title="场景大纲 // OUTLINER"
          right={
            <span className="font-mono text-[10px] tabular-nums text-[#62666d]">
              {props.stageActors.length} OBJECTS
            </span>
          }
        />

        {props.stageActors.length === 0 ? (
          <div className="p-3 rounded-[6px] bg-[#141516] border border-[#23252a] space-y-2.5">
            <div className="flex items-start gap-2">
              <Box className="w-3.5 h-3.5 text-[#8a8f98] shrink-0 mt-0.5" />
              <div className="space-y-1 min-w-0">
                <div className="text-[11px] font-medium text-[#f7f8f8]">
                  空白 3D 舞台工作台
                </div>
                <p className="text-[10px] text-[#8a8f98] leading-relaxed">
                  添加高密细分几何体、灯光或拖入 .GLB 模型开始创作，或一键载入 3D Plasma 雕塑示例。
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => props.onAddPrimitive('deform-sphere')}
                className="h-7 px-2 rounded-[4px] bg-[#18191a] border border-[#23252a] hover:border-[#34343a] text-[10px] text-[#f7f8f8] transition-colors cursor-pointer truncate"
              >
                + 添加液态球体
              </button>
              <button
                type="button"
                onClick={() => props.onLoadTemplate('plasma-sculpture')}
                className="h-7 px-2 rounded-[4px] ww-cta text-[10px] cursor-pointer truncate"
              >
                3D Plasma 示例
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-1 max-h-40 overflow-y-auto vj-scroll">
            {props.stageActors.map((actor, idx) => {
              const isSel = sel?.id === actor.id;
              const num = String(idx + 1).padStart(2, '0');
              return (
                <div
                  key={actor.id}
                  onClick={() => props.onSelectActor(isSel ? null : actor.id)}
                  className={`flex items-center justify-between px-2 py-1.5 rounded-[4px] border text-[11px] transition-colors cursor-pointer ${
                    isSel
                      ? 'bg-[#18191a] border-[#FF5900] text-[#f7f8f8]'
                      : 'bg-[#141516] border-[#23252a] text-[#d0d6e0] hover:bg-[#18191a]'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-mono text-[9px] tabular-nums text-[#62666d]">
                      {num}
                    </span>
                    <span
                      className="w-2 h-2 rounded-[2px] shrink-0"
                      style={{ backgroundColor: actor.color }}
                    />
                    <span className="truncate">{actor.name}</span>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      title={actor.visible ? '隐藏对象' : '显示对象'}
                      onClick={(e) => {
                        e.stopPropagation();
                        props.onUpdateActor(actor.id, { visible: !actor.visible });
                      }}
                      className="p-1 text-[#8a8f98] hover:text-[#f7f8f8] cursor-pointer"
                    >
                      {actor.visible ? (
                        <Eye className="w-3 h-3" />
                      ) : (
                        <EyeOff className="w-3 h-3 opacity-40" />
                      )}
                    </button>
                    <button
                      type="button"
                      title="复制对象"
                      onClick={(e) => {
                        e.stopPropagation();
                        props.onDuplicateActor(actor.id);
                      }}
                      className="p-1 text-[#8a8f98] hover:text-[#f7f8f8] cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      title="删除对象"
                      onClick={(e) => {
                        e.stopPropagation();
                        props.onDeleteActor(actor.id);
                      }}
                      className="p-1 text-[#8a8f98] hover:text-[#FF5900] cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Selected Actor Transform (W/E/R + XYZ Sliders) & PBR Material */}
      {sel && (
        <section className="space-y-2.5 pt-2.5 border-t border-[#23252a]">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] tracking-[0.08em] text-[#FF5900] uppercase">
              TRANSFORM &amp; PBR
            </span>
            <span className="text-[10px] font-mono text-[#d0d6e0] truncate max-w-[140px]">
              {sel.name}
            </span>
          </div>

          {/* W / E / R Gizmo Toolbar */}
          <div className="flex items-center gap-0.5 p-0.5 rounded-[4px] bg-[#141516] border border-[#23252a]">
            <button
              type="button"
              onClick={() => props.onChangeGizmoMode('translate')}
              title="三维位移 (快捷键 W)"
              className={`flex-1 flex items-center justify-center gap-1 py-1 rounded-[3px] text-[10px] font-mono transition-colors cursor-pointer ${
                props.gizmoMode === 'translate'
                  ? 'bg-[#18191a] text-[#FF5900] border border-[#FF5900]/50'
                  : 'text-[#8a8f98] hover:text-[#f7f8f8]'
              }`}
            >
              <Move className="w-2.5 h-2.5" />
              <span>W 移动</span>
            </button>
            <button
              type="button"
              onClick={() => props.onChangeGizmoMode('rotate')}
              title="三维旋转 (快捷键 E)"
              className={`flex-1 flex items-center justify-center gap-1 py-1 rounded-[3px] text-[10px] font-mono transition-colors cursor-pointer ${
                props.gizmoMode === 'rotate'
                  ? 'bg-[#18191a] text-[#FF5900] border border-[#FF5900]/50'
                  : 'text-[#8a8f98] hover:text-[#f7f8f8]'
              }`}
            >
              <RotateCw className="w-2.5 h-2.5" />
              <span>E 旋转</span>
            </button>
            <button
              type="button"
              onClick={() => props.onChangeGizmoMode('scale')}
              title="三维缩放 (快捷键 R)"
              className={`flex-1 flex items-center justify-center gap-1 py-1 rounded-[3px] text-[10px] font-mono transition-colors cursor-pointer ${
                props.gizmoMode === 'scale'
                  ? 'bg-[#18191a] text-[#FF5900] border border-[#FF5900]/50'
                  : 'text-[#8a8f98] hover:text-[#f7f8f8]'
              }`}
            >
              <Maximize2 className="w-2.5 h-2.5" />
              <span>R 缩放</span>
            </button>
            <button
              type="button"
              onClick={() => props.onSelectActor(null)}
              title="取消选中 (Esc)"
              className="p-1 rounded-[3px] text-[#8a8f98] hover:text-[#f7f8f8] cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </div>

          {/* Position X / Y / Z Sliders */}
          <div className="p-2 rounded-[6px] bg-[#141516] border border-[#23252a] space-y-2">
            <div className="space-y-1">
              <div className="font-mono text-[9px] text-[#8a8f98] uppercase">
                POSITION (X / Y / Z)
              </div>
              {(['X', 'Y', 'Z'] as const).map((axis, idx) => {
                const i = idx as 0 | 1 | 2;
                return (
                  <div key={`pos-${axis}`} className="flex items-center gap-2">
                    <span className="w-3 font-mono text-[9px] text-[#8a8f98]">{axis}</span>
                    <input
                      type="range"
                      min={-16}
                      max={16}
                      step={0.1}
                      value={sel.position[i]}
                      onChange={(e) => updateVecAxis('position', i, parseFloat(e.target.value))}
                      className="flex-1 vj-slider"
                    />
                    <span className="w-10 text-right font-mono text-[10px] tabular-nums text-[#8a8f98]">
                      {sel.position[i].toFixed(1)}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="space-y-1 pt-1.5 border-t border-[#23252a]">
              <div className="font-mono text-[9px] text-[#8a8f98] uppercase">
                ROTATION (°)
              </div>
              {(['X', 'Y', 'Z'] as const).map((axis, idx) => {
                const i = idx as 0 | 1 | 2;
                return (
                  <div key={`rot-${axis}`} className="flex items-center gap-2">
                    <span className="w-3 font-mono text-[9px] text-[#8a8f98]">{axis}</span>
                    <input
                      type="range"
                      min={-180}
                      max={180}
                      step={1}
                      value={sel.rotation[i]}
                      onChange={(e) => updateVecAxis('rotation', i, parseFloat(e.target.value))}
                      className="flex-1 vj-slider"
                    />
                    <span className="w-10 text-right font-mono text-[10px] tabular-nums text-[#8a8f98]">
                      {Math.round(sel.rotation[i])}°
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="pt-1.5 border-t border-[#23252a]">
              <FaderRow
                label="尺寸 Scale"
                value={sel.scale}
                min={0.15}
                max={3.5}
                step={0.05}
                display={`${sel.scale.toFixed(2)}x`}
                onChange={(v) => props.onUpdateActor(sel.id, { scale: v })}
              />
            </div>
          </div>

          {/* PBR Surface / Light Color Controls */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-[#8a8f98]">
                {isLightActor ? '光源颜色' : '材质色'}
              </span>
              <div className="flex items-center gap-1.5">
                {PBR_SWATCHES.map((sw) => (
                  <button
                    type="button"
                    key={sw.hex}
                    title={sw.name}
                    onClick={() => props.onUpdateActor(sel.id, { color: sw.hex })}
                    className={`w-4 h-4 rounded-[3px] border transition-colors cursor-pointer ${
                      sel.color.toLowerCase() === sw.hex.toLowerCase()
                        ? 'border-[#f7f8f8]'
                        : 'border-[#23252a]'
                    }`}
                    style={{ backgroundColor: sw.hex }}
                  />
                ))}
                <input
                  type="color"
                  aria-label="自定义颜色"
                  value={sel.color}
                  onChange={(e) => props.onUpdateActor(sel.id, { color: e.target.value })}
                  className="w-4 h-4 rounded-[3px] border border-[#23252a] bg-transparent cursor-pointer p-0"
                />
              </div>
            </div>

            {!isLightActor && (
              <div className="grid grid-cols-2 gap-2.5">
                <FaderRow
                  label="金属度"
                  value={sel.metalness}
                  min={0}
                  max={1}
                  step={0.05}
                  onChange={(v) => props.onUpdateActor(sel.id, { metalness: v })}
                />
                <FaderRow
                  label="粗糙度"
                  value={sel.roughness}
                  min={0}
                  max={1}
                  step={0.05}
                  onChange={(v) => props.onUpdateActor(sel.id, { roughness: v })}
                />
              </div>
            )}

            <FaderRow
              label={isLightActor ? '光强 Intensity' : '自发光 Emissive'}
              value={sel.emissiveIntensity}
              min={0}
              max={3.0}
              step={0.05}
              onChange={(v) => props.onUpdateActor(sel.id, { emissiveIntensity: v })}
            />

            <div className="grid grid-cols-2 gap-2.5">
              <FaderRow
                label="自转 AutoSpin"
                value={sel.autoSpin}
                min={-2.0}
                max={2.0}
                step={0.05}
                onChange={(v) => props.onUpdateActor(sel.id, { autoSpin: v })}
              />
              <FaderRow
                label="律动 Bounce"
                value={sel.motionBounce}
                min={0}
                max={2.0}
                step={0.05}
                onChange={(v) => props.onUpdateActor(sel.id, { motionBounce: v })}
              />
            </div>
          </div>
        </section>
      )}

      {/* Collapsible Studio Lighting & Camera Section */}
      <section className="pt-2 border-t border-[#23252a]">
        <div className="rounded-[6px] bg-[#141516] border border-[#23252a] overflow-hidden">
          <button
            type="button"
            onClick={() => setLightingOpen((v) => !v)}
            className="w-full h-8 px-2.5 flex items-center justify-between text-[11px] text-[#d0d6e0] hover:text-[#f7f8f8] hover:bg-[#18191a] transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-1.5">
              <Sun className="w-3.5 h-3.5 text-[#8a8f98]" />
              <span className="font-medium">灯光与相机</span>
              <span className="font-mono text-[9px] text-[#62666d] uppercase">
                LIGHT &amp; CAM
              </span>
            </div>
            {lightingOpen ? (
              <ChevronDown className="w-3.5 h-3.5 text-[#8a8f98]" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 text-[#8a8f98]" />
            )}
          </button>

          {lightingOpen && (
            <div className="p-2.5 pt-2 border-t border-[#23252a] space-y-2.5 bg-[#0f1011]/60">
              {/* Camera Presets */}
              <div className="space-y-1">
                <div className="flex items-center gap-1 font-mono text-[9px] text-[#8a8f98] uppercase">
                  <Camera className="w-2.5 h-2.5" />
                  <span>机位预设 // CAMERA</span>
                </div>
                <div className="grid grid-cols-5 gap-1">
                  {CAMERA_PRESETS.map((cam) => (
                    <button
                      key={cam.id}
                      type="button"
                      onClick={() => props.onSetCameraPreset(cam.id)}
                      className="h-6 px-1 rounded-[4px] bg-[#141516] hover:bg-[#18191a] border border-[#23252a] hover:border-[#FF5900]/70 text-[10px] text-[#d0d6e0] hover:text-[#f7f8f8] transition-colors cursor-pointer truncate"
                    >
                      {cam.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Floor Grid Toggle */}
              <button
                type="button"
                onClick={() => props.onUpdateLighting({ showGrid: !lighting.showGrid })}
                className={`w-full h-7 px-2.5 rounded-[4px] border text-[10px] flex items-center justify-between transition-colors cursor-pointer ${
                  lighting.showGrid
                    ? 'bg-[#18191a] border-[#34343a] text-[#f7f8f8]'
                    : 'bg-[#141516] border-[#23252a] text-[#8a8f98] hover:text-[#d0d6e0]'
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <Grid className="w-3 h-3 text-[#8a8f98]" />
                  <span>3D 参考地网 // FLOOR GRID</span>
                </span>
                <span className="font-mono text-[9px]">
                  {lighting.showGrid ? '显示' : '隐藏'}
                </span>
              </button>

              {/* IBL & Ambient */}
              <div className="grid grid-cols-2 gap-2.5">
                <FaderRow
                  label="IBL 环境反射"
                  value={lighting.iblIntensity}
                  min={0}
                  max={3.0}
                  step={0.05}
                  onChange={(v) => props.onUpdateLighting({ iblIntensity: v })}
                />
                <FaderRow
                  label="环境光 Ambient"
                  value={lighting.ambientIntensity}
                  min={0}
                  max={2.5}
                  step={0.05}
                  onChange={(v) => props.onUpdateLighting({ ambientIntensity: v })}
                />
              </div>

              {/* Key Light */}
              <div className="space-y-2 pt-1.5 border-t border-[#23252a]">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] text-[#8a8f98]">主光色温 Key Color</span>
                  <div className="flex items-center gap-1">
                    {KEY_LIGHT_SWATCHES.map((sw) => (
                      <button
                        type="button"
                        key={sw.hex}
                        title={sw.name}
                        onClick={() => props.onUpdateLighting({ keyColor: sw.hex })}
                        className={`w-3.5 h-3.5 rounded-[3px] border cursor-pointer ${
                          lighting.keyColor.toLowerCase() === sw.hex.toLowerCase()
                            ? 'border-[#FF5900]'
                            : 'border-[#23252a]'
                        }`}
                        style={{ backgroundColor: sw.hex }}
                      />
                    ))}
                  </div>
                </div>

                <FaderRow
                  label="主光强度 Key Light"
                  value={lighting.keyIntensity}
                  min={0}
                  max={6.0}
                  step={0.1}
                  onChange={(v) => props.onUpdateLighting({ keyIntensity: v })}
                />

                <div className="grid grid-cols-2 gap-2.5">
                  <FaderRow
                    label="主光方位角"
                    value={lighting.keyAzimuth}
                    min={-180}
                    max={180}
                    step={2}
                    display={`${Math.round(lighting.keyAzimuth)}°`}
                    onChange={(v) => props.onUpdateLighting({ keyAzimuth: v })}
                  />
                  <FaderRow
                    label="主光仰角"
                    value={lighting.keyElevation}
                    min={5}
                    max={85}
                    step={1}
                    display={`${Math.round(lighting.keyElevation)}°`}
                    onChange={(v) => props.onUpdateLighting({ keyElevation: v })}
                  />
                </div>

                <FaderRow
                  label="轮廓光强度 Rim Light"
                  value={lighting.rimIntensity}
                  min={0}
                  max={5.0}
                  step={0.1}
                  onChange={(v) => props.onUpdateLighting({ rimIntensity: v })}
                />
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

/* ============================================================================
 * 02 // Deformers & Portrait FX Panel
 * ========================================================================== */
function EffectsAndDeformersPanel(
  props: WorkflowDrawerProps & {
    effectsTab: 'deformers' | 'performer';
    onChangeEffectsTab: (tab: 'deformers' | 'performer') => void;
    advancedOpen: boolean;
    onToggleAdvanced: () => void;
  }
) {
  const numParam = (key: string, fallback: number) =>
    Number(props.performerParams[key] ?? fallback);

  return (
    <div className="space-y-3">
      {/* Clean 2-Tab Switch: Notch Deformers (Default) | Portrait & Particles */}
      <div className="grid grid-cols-2 gap-1 p-0.5 rounded-[6px] bg-[#141516] border border-[#23252a]">
        <button
          type="button"
          onClick={() => props.onChangeEffectsTab('deformers')}
          className={`h-[26px] rounded-[4px] text-[11px] transition-colors cursor-pointer ${
            props.effectsTab === 'deformers'
              ? 'bg-[#18191a] text-[#f7f8f8] border border-[#23252a] font-medium'
              : 'text-[#8a8f98] hover:text-[#d0d6e0]'
          }`}
        >
          Notch 变形器
        </button>
        <button
          type="button"
          onClick={() => props.onChangeEffectsTab('performer')}
          className={`h-[26px] rounded-[4px] text-[11px] transition-colors cursor-pointer ${
            props.effectsTab === 'performer'
              ? 'bg-[#18191a] text-[#f7f8f8] border border-[#23252a] font-medium'
              : 'text-[#8a8f98] hover:text-[#d0d6e0]'
          }`}
        >
          人像与粒子
        </button>
      </div>

      {props.effectsTab === 'deformers' ? (
        <DeformerInspector
          deformerNodes={props.deformerNodes}
          selectedNodeId={props.selectedNodeId}
          actorCount={props.stageActors.length}
          evaluatedFrameRef={props.evaluatedFrameRef}
          onSelectNode={props.onSelectNode}
          onAddDeformer={props.onAddDeformer}
          onToggleNodeEnabled={props.onToggleNodeEnabled}
          onDeleteNode={props.onDeleteNode}
          onUpdateParam={props.onUpdateParam}
          onSetBinding={props.onSetBinding}
          onQuickAddDeformSphere={props.onQuickAddDeformSphere}
        />
      ) : (
        <div className="space-y-3.5">
          {/* Top Toggle for gen-performer Layer */}
          <div className="p-2.5 rounded-[6px] bg-[#141516] border border-[#23252a] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Layers
                className={`w-3.5 h-3.5 shrink-0 ${
                  props.performerEnabled ? 'text-[#FF5900]' : 'text-[#62666d]'
                }`}
              />
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-[#f7f8f8] truncate">
                  人像 IMAG 图层
                </div>
                <div className="text-[9px] font-mono text-[#8a8f98] truncate">
                  {props.performerEnabled ? 'ACTIVE LAYER' : 'BYPASSED / EMPTY'}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={props.onOpenConnectionSettings}
                title="打开连接设置配置视频与音频源"
                className="h-6 px-1.5 rounded-[4px] bg-[#0f1011] border border-[#23252a] hover:border-[#34343a] text-[#8a8f98] hover:text-[#f7f8f8] transition-colors cursor-pointer flex items-center"
              >
                <Settings className="w-3 h-3" />
              </button>
              <button
                type="button"
                role="switch"
                aria-checked={props.performerEnabled}
                onClick={props.onTogglePerformerLayer}
                className={`h-6 px-2 rounded-[4px] border text-[10px] font-mono transition-colors cursor-pointer ${
                  props.performerEnabled
                    ? 'bg-[#FF5900] border-[#FF5900] text-[#010102] font-semibold'
                    : 'bg-[#18191a] border-[#23252a] text-[#d0d6e0] hover:text-[#f7f8f8]'
                }`}
              >
                {props.performerEnabled ? '开启' : '启用'}
              </button>
            </div>
          </div>

          {/* Section A: AI Portrait Matting & Depth Channel */}
          <section className="space-y-2">
            <SectionLabel
              title="A // AI 人像抠像与深度通道"
              right={
                <span className="font-mono text-[10px] tabular-nums text-[#FF5900]">
                  {Math.round(props.bgRemoval * 100)}%
                </span>
              }
            />
            <div className="grid grid-cols-3 gap-1">
              {MATTING_MODES.map((m) => {
                const active = props.mattingMode === m.id;
                return (
                  <button
                    type="button"
                    key={m.id}
                    onClick={() => props.onChangeMattingMode(m.id)}
                    className={`h-[26px] px-1 rounded-[4px] border text-[10px] transition-colors cursor-pointer truncate ${
                      active
                        ? 'bg-[#18191a] border-[#FF5900] text-[#f7f8f8] font-medium'
                        : 'bg-[#141516] border-[#23252a] text-[#8a8f98] hover:text-[#d0d6e0]'
                    }`}
                  >
                    {m.shortLabel}
                  </button>
                );
              })}
            </div>
            <FaderRow
              label="去背景强度"
              value={props.bgRemoval}
              min={0}
              max={1}
              step={0.05}
              display={`${Math.round(props.bgRemoval * 100)}%`}
              onChange={props.onChangeBgRemoval}
            />
          </section>

          {/* Section B: 8 Performer FX Styles + 3 Core Faders + Collapsible Advanced */}
          <section className="space-y-2.5 pt-2.5 border-t border-[#23252a]">
            <SectionLabel
              title="B // 8 种大屏人像特效"
              right={
                <button
                  type="button"
                  onClick={props.onToggleAutoTour}
                  className={`h-[20px] px-1.5 rounded-[4px] border text-[9px] font-mono flex items-center gap-1 transition-colors cursor-pointer ${
                    props.autoTourActive
                      ? 'bg-[#18191a] border-[#FF5900] text-[#FF5900]'
                      : 'bg-[#141516] border-[#23252a] text-[#8a8f98] hover:text-[#d0d6e0]'
                  }`}
                >
                  <PlayCircle className="w-2.5 h-2.5" />
                  <span>{props.autoTourActive ? '巡演中' : 'AUTO'}</span>
                </button>
              }
            />

            <div className="grid grid-cols-4 gap-1">
              {PERFORMER_FX_STYLES.map((style) => {
                const active = props.activePerformerStyle === style.id;
                return (
                  <button
                    type="button"
                    key={style.id}
                    onClick={() => props.onSelectPerformerStyle(style.id)}
                    title={style.label}
                    className={`h-[28px] px-1 rounded-[4px] border text-[10px] transition-colors cursor-pointer truncate ${
                      active
                        ? 'bg-[#18191a] border-[#FF5900] text-[#f7f8f8] font-medium'
                        : 'bg-[#141516] border-[#23252a] text-[#8a8f98] hover:text-[#d0d6e0]'
                    }`}
                  >
                    {style.shortLabel}
                  </button>
                );
              })}
            </div>

            <div className="space-y-2">
              <FaderRow
                label="原画保留度"
                value={numParam('originalMix', 0.85)}
                min={0}
                max={1}
                step={0.05}
                onChange={(v) => props.onUpdatePerformerParam('originalMix', v)}
              />
              <FaderRow
                label="轮廓光焰"
                value={numParam('edgeGlow', 1.45)}
                min={0.2}
                max={3.0}
                step={0.05}
                onChange={(v) => props.onUpdatePerformerParam('edgeGlow', v)}
              />
              <FaderRow
                label="3D 深度浮雕"
                value={numParam('depthExtrude', 1.25)}
                min={0}
                max={3.0}
                step={0.05}
                onChange={(v) => props.onUpdatePerformerParam('depthExtrude', v)}
              />
            </div>

            {/* Collapsible Advanced Portrait Parameters */}
            <div className="rounded-[6px] bg-[#141516] border border-[#23252a] overflow-hidden">
              <button
                type="button"
                onClick={props.onToggleAdvanced}
                className="w-full h-[30px] px-2.5 flex items-center justify-between text-[11px] text-[#d0d6e0] hover:text-[#f7f8f8] cursor-pointer"
              >
                <div className="flex items-center gap-1.5">
                  <Sliders className="w-3 h-3 text-[#8a8f98]" />
                  <span>高级人像参数</span>
                </div>
                {props.advancedOpen ? (
                  <ChevronDown className="w-3.5 h-3.5 text-[#8a8f98]" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-[#8a8f98]" />
                )}
              </button>

              {props.advancedOpen && (
                <div className="p-2.5 pt-1.5 border-t border-[#23252a] space-y-2">
                  <FaderRow
                    label="A/B 原画分屏"
                    value={numParam('abSplit', 0.0)}
                    min={0}
                    max={0.85}
                    step={0.05}
                    onChange={(v) => props.onUpdatePerformerParam('abSplit', v)}
                  />
                  <FaderRow
                    label="运动触发灵敏度"
                    value={numParam('motionDrive', 1.4)}
                    min={0.2}
                    max={3.0}
                    step={0.05}
                    onChange={(v) => props.onUpdatePerformerParam('motionDrive', v)}
                  />
                  <FaderRow
                    label="背景抠像阈值"
                    value={numParam('keyThreshold', 0.02)}
                    min={0}
                    max={0.65}
                    step={0.02}
                    onChange={(v) => props.onUpdatePerformerParam('keyThreshold', v)}
                  />
                  <FaderRow
                    label="分身 / 折射幅度"
                    value={numParam('cloneSpread', 1.15)}
                    min={0}
                    max={2.5}
                    step={0.05}
                    onChange={(v) => props.onUpdatePerformerParam('cloneSpread', v)}
                  />
                  <FaderRow
                    label="身体发散粒子量"
                    value={numParam('auraParticles', 0.75)}
                    min={0}
                    max={2.5}
                    step={0.05}
                    onChange={(v) => props.onUpdatePerformerParam('auraParticles', v)}
                  />
                  <FaderRow
                    label="深度等高线激光"
                    value={numParam('depthContour', 0.3)}
                    min={0}
                    max={2.0}
                    step={0.05}
                    onChange={(v) => props.onUpdatePerformerParam('depthContour', v)}
                  />
                </div>
              )}
            </div>
          </section>

          {/* Section C: Continuous Body Particle Emitter */}
          <section className="space-y-2.5 pt-2.5 border-t border-[#23252a]">
            <SectionLabel
              title="C // 身体连续粒子发射"
              right={
                <span className="font-mono text-[10px] tabular-nums text-[#8a8f98]">
                  {Math.round(props.globalDensity * 100)}%
                </span>
              }
            />
            <div className="grid grid-cols-3 gap-1">
              {BODY_EMITTER_PRESETS.map((p) => {
                const active = props.emitterPreset === p.id;
                return (
                  <button
                    type="button"
                    key={p.id}
                    onClick={() => props.onChangeEmitterPreset(p.id)}
                    className={`h-[26px] px-1 rounded-[4px] border text-[10px] transition-colors cursor-pointer truncate ${
                      active
                        ? 'bg-[#18191a] border-[#FF5900] text-[#f7f8f8] font-medium'
                        : 'bg-[#141516] border-[#23252a] text-[#8a8f98] hover:text-[#d0d6e0]'
                    }`}
                  >
                    {p.shortLabel}
                  </button>
                );
              })}
            </div>

            <div className="space-y-2">
              <FaderRow
                label="粒子密度"
                value={props.globalDensity}
                min={0.1}
                max={2.0}
                step={0.05}
                display={`${props.globalDensity.toFixed(2)}x`}
                onChange={props.onChangeGlobalDensity}
              />
              <FaderRow
                label="发射速率"
                value={props.emitterRate}
                min={0.2}
                max={3.0}
                step={0.05}
                display={`${props.emitterRate.toFixed(2)}x`}
                onChange={props.onChangeEmitterRate}
              />
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * 03 // Node Graph & Full Node Parameter Inspector Panel
 * ========================================================================== */
function NodesPanel(props: WorkflowDrawerProps) {
  const [openBindKey, setOpenBindKey] = useState<string | null>(null);
  const meterRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const node = props.selectedNode;
  const def = node ? NODE_REGISTRY[node.type] : null;
  const cat = def ? CATEGORY_META[def.category] : null;

  useEffect(() => {
    if (!node || !def) return;
    let rafId = 0;
    let skip = 0;

    const tick = () => {
      rafId = requestAnimationFrame(tick);
      skip = (skip + 1) & 1;
      if (skip !== 0) return;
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
  }, [node, def, props.evaluatedFrameRef]);

  return (
    <div className="space-y-3">
      {/* Toggle Floating NodeGraphDrawer */}
      <button
        type="button"
        onClick={props.onTogglePatchbay}
        className={`w-full h-[30px] px-2.5 rounded-[4px] border text-[11px] flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
          props.showPatchbay
            ? 'bg-[#18191a] border-[#FF5900] text-[#f7f8f8] font-medium'
            : 'bg-[#141516] border-[#23252a] hover:border-[#34343a] text-[#d0d6e0]'
        }`}
      >
        <Network
          className={`w-3.5 h-3.5 ${props.showPatchbay ? 'text-[#FF5900]' : 'text-[#8a8f98]'}`}
        />
        <span>{props.showPatchbay ? '隐藏底部节点连线图' : '打开底部节点连线图'}</span>
      </button>

      {/* Compact Node List (includes Deformers, Generators, PostFX, Inputs, Output) */}
      <section className="space-y-1.5">
        <SectionLabel
          title="节点列表 // GRAPH NODES"
          right={
            <span className="font-mono text-[10px] tabular-nums text-[#62666d]">
              {props.nodes.length} NODES
            </span>
          }
        />

        <div className="space-y-1 max-h-40 overflow-y-auto vj-scroll">
          {props.nodes.map((n) => {
            const nDef = NODE_REGISTRY[n.type];
            const nCat = CATEGORY_META[nDef.category];
            const active = node?.id === n.id;
            return (
              <div
                key={n.id}
                onClick={() => props.onSelectNode(n.id)}
                className={`flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-[4px] border text-[11px] transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#18191a] border-[#FF5900] text-[#f7f8f8]'
                    : 'bg-[#141516] border-[#23252a] text-[#d0d6e0] hover:bg-[#18191a]'
                } ${n.enabled ? 'opacity-100' : 'opacity-55'}`}
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className="w-[2px] h-3 shrink-0"
                    style={{ backgroundColor: nCat.color }}
                  />
                  <span className="truncate">{n.label}</span>
                  <span
                    className="font-mono text-[8px] uppercase px-1 py-0.5 rounded-[2px] shrink-0"
                    style={{ color: nCat.color, backgroundColor: nCat.bg }}
                  >
                    {nCat.label}
                  </span>
                </div>

                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      props.onToggleNodeEnabled(n.id);
                    }}
                    title={n.enabled ? '旁路关闭' : '启用节点'}
                    className={`p-1 rounded-[3px] cursor-pointer ${
                      n.enabled
                        ? 'text-[#f7f8f8] hover:text-[#FF5900]'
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
                        props.onDeleteNode(n.id);
                      }}
                      title="删除节点"
                      className="p-1 rounded-[3px] text-[#8a8f98] hover:text-[#FF5900] cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Selected Node Parameter Inspector */}
      {node && def && cat ? (
        <div className="space-y-3 pt-2 border-t border-[#23252a]">
          <div className="p-2.5 rounded-[6px] bg-[#141516] border border-[#23252a]">
            <div className="flex items-center justify-between">
              <span
                className="text-[9px] font-mono tracking-wider uppercase px-1.5 py-0.5 rounded-[3px]"
                style={{ color: cat.color, backgroundColor: cat.bg }}
              >
                {cat.label}
              </span>
              <span className="text-[9px] font-mono text-[#62666d]">{def.shortName}</span>
            </div>
            <div className="mt-1.5 text-[12px] font-medium text-[#f7f8f8]">{node.label}</div>
            <div className="text-[11px] text-[#8a8f98] mt-0.5 leading-relaxed">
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
        <div className="text-[11px] text-[#8a8f98] text-center py-8 font-mono">
          SELECT A NODE IN PATCHBAY
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * 04 // Output, Performance, Presets, Palettes & Tools Panel
 * ========================================================================== */
function OutputPanel(props: WorkflowDrawerProps) {
  const jsonInputRef = useRef<HTMLInputElement | null>(null);
  const fpsOk = props.telemetry.fps >= 30;

  return (
    <div className="space-y-3.5">
      {/* Live FPS & Frame Budget Readout */}
      <div className="p-2.5 rounded-[6px] bg-[#141516] border border-[#23252a] space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span
              className="w-2 h-2 rounded-full"
              style={{ backgroundColor: fpsOk ? '#27a644' : '#FF5900' }}
            />
            <span className="font-mono text-[14px] font-semibold tabular-nums text-[#f7f8f8]">
              {props.telemetry.fps} FPS
            </span>
          </div>
          <span className="font-mono text-[10px] tabular-nums px-1.5 py-0.5 rounded-[4px] bg-[#18191a] border border-[#23252a] text-[#d0d6e0]">
            {props.telemetry.avgFrameMs.toFixed(1)}ms · P95{' '}
            {props.telemetry.p95FrameMs.toFixed(1)}ms
          </span>
        </div>

        <div className="space-y-2">
          <FaderRow
            label="目标帧率"
            value={props.targetFps}
            min={24}
            max={60}
            step={2}
            display={`${props.targetFps} FPS`}
            onChange={props.onChangeTargetFps}
          />
          <FaderRow
            label="渲染画质"
            value={props.renderScale}
            min={0.45}
            max={1.5}
            step={0.05}
            display={`${props.renderScale.toFixed(2)}x`}
            onChange={props.onChangeRenderScale}
          />
          <FaderRow
            label="全局粒子密度"
            value={props.globalDensity}
            min={0.1}
            max={2.0}
            step={0.05}
            display={`${props.globalDensity.toFixed(2)}x`}
            onChange={props.onChangeGlobalDensity}
          />
        </div>
      </div>

      {/* Live Audio Spectrum */}
      <div className="rounded-[6px] overflow-hidden border border-[#23252a]">
        <SpectrumCanvas signalsRef={props.signalsRef} paletteId={props.paletteId} />
      </div>

      {/* 6 Scene Presets */}
      <section className="space-y-1.5 pt-2 border-t border-[#23252a]">
        <SectionLabel title="场景工程预设 // CUES [1-6]" />
        <div className="grid grid-cols-2 gap-1.5">
          {STAGE_PRESETS.map((preset, idx) => {
            const active = props.activePresetId === preset.id;
            const code = String(idx + 1).padStart(2, '0');
            return (
              <button
                type="button"
                key={preset.id}
                onClick={() => props.onSelectPreset(preset.id)}
                title={preset.subtitle}
                className={`h-[30px] px-2 rounded-[4px] border text-left flex items-center justify-between gap-1.5 transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#18191a] border-[#FF5900] text-[#f7f8f8] font-medium'
                    : 'bg-[#141516] border-[#23252a] text-[#8a8f98] hover:text-[#d0d6e0]'
                }`}
              >
                <span className="text-[11px] truncate">{preset.name}</span>
                <span
                  className={`font-mono text-[9px] tabular-nums shrink-0 ${
                    active ? 'text-[#FF5900]' : 'text-[#62666d]'
                  }`}
                >
                  {code}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 5 Stage Color Palettes */}
      <section className="space-y-1.5 pt-2 border-t border-[#23252a]">
        <SectionLabel title="舞台色域 // COLOR LUT" />
        <div className="grid grid-cols-2 gap-1.5">
          {PALETTE_LIST.map((p) => {
            const active = props.paletteId === p.id;
            return (
              <button
                type="button"
                key={p.id}
                onClick={() => props.onSelectPalette(p.id)}
                className={`h-[28px] px-2 rounded-[4px] border flex items-center gap-2 text-[11px] transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#18191a] border-[#FF5900] text-[#f7f8f8] font-medium'
                    : 'bg-[#141516] border-[#23252a] text-[#8a8f98] hover:text-[#d0d6e0]'
                }`}
              >
                <span
                  className="w-2.5 h-2.5 rounded-[2px] shrink-0"
                  style={{
                    background: `linear-gradient(135deg, ${p.primaryHex}, ${p.secondaryHex})`,
                  }}
                />
                <span className="truncate">{p.name}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Project & Tools */}
      <section className="space-y-1.5 pt-2 border-t border-[#23252a]">
        <SectionLabel title="工程与现场工具 // TOOLS" />
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={props.onExportJson}
            className="h-[28px] px-2 rounded-[4px] bg-[#141516] border border-[#23252a] hover:border-[#34343a] text-[#d0d6e0] hover:text-[#f7f8f8] text-[11px] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <Download className="w-3 h-3 text-[#8a8f98]" />
            <span>导出 JSON</span>
          </button>

          <button
            type="button"
            onClick={() => jsonInputRef.current?.click()}
            className="h-[28px] px-2 rounded-[4px] bg-[#141516] border border-[#23252a] hover:border-[#34343a] text-[#d0d6e0] hover:text-[#f7f8f8] text-[11px] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <FolderUp className="w-3 h-3 text-[#8a8f98]" />
            <span>导入 JSON</span>
          </button>
          <input
            ref={jsonInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) props.onImportJson(f);
              e.target.value = '';
            }}
          />

          <button
            type="button"
            onClick={props.onResetCamera}
            className="h-[28px] px-2 rounded-[4px] bg-[#141516] border border-[#23252a] hover:border-[#34343a] text-[#d0d6e0] hover:text-[#f7f8f8] text-[11px] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3 h-3 text-[#8a8f98]" />
            <span>复位 3D 机位</span>
          </button>

          <button
            type="button"
            onClick={props.onOpenCLI}
            className="h-[28px] px-2 rounded-[4px] bg-[#141516] border border-[#23252a] hover:border-[#34343a] text-[#d0d6e0] hover:text-[#f7f8f8] text-[11px] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <Terminal className="w-3 h-3 text-[#8a8f98]" />
            <span>CLI 终端</span>
          </button>
        </div>

        <button
          type="button"
          onClick={props.onToggleUiVisible}
          className="w-full h-[30px] px-2.5 rounded-[4px] bg-[#18191a] border border-[#23252a] hover:border-[#FF5900] text-[#f7f8f8] text-[11px] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
        >
          <EyeOff className="w-3.5 h-3.5 text-[#FF5900]" />
          <span>纯净大屏输出 (H)</span>
        </button>
      </section>
    </div>
  );
}

/* ============================================================================
 * Shared InspectorParamRow (Node Parameter Faders + Boolean + Select + MOD)
 * ========================================================================== */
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
    const hasLongLabels = schema.options.some((o) => o.label.length > 6);
    const cols =
      schema.options.length === 2 || (hasLongLabels && schema.options.length >= 4)
        ? 'grid-cols-2'
        : schema.options.length === 3
          ? 'grid-cols-3'
          : 'grid-cols-4';
    return (
      <div className="space-y-1">
        <div className="text-[11px] text-[#8a8f98]">{schema.label}</div>
        <div className={`grid ${cols} gap-1`}>
          {schema.options.map((opt) => {
            const active = String(value) === opt.value;
            return (
              <button
                type="button"
                key={opt.value}
                title={opt.label}
                onClick={() => onChangeValue(opt.value)}
                className={`py-1 px-1.5 rounded-[4px] border text-[10px] transition-colors cursor-pointer truncate ${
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
              title="绑定实时音频 / 手势 / LFO 信号调制"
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
