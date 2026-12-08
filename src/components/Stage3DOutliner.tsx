import { useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  FolderUp,
  Maximize2,
  Move,
  Plus,
  RotateCw,
  Trash2,
  X,
} from 'lucide-react';
import {
  ADDABLE_3D_MODELS,
  type GizmoMode,
  type Stage3DActor,
  type StageModelKind,
} from '../scenes/Stage3DManager';

interface Stage3DOutlinerProps {
  actors: Stage3DActor[];
  selectedActor: Stage3DActor | null;
  gizmoMode: GizmoMode;
  onSelectActor: (id: string | null) => void;
  onChangeGizmoMode: (mode: GizmoMode) => void;
  onAddPrimitive: (kind: StageModelKind) => void;
  onImportGLTF: (file: File) => void;
  onUpdateActor: (id: string, patch: Partial<Stage3DActor>) => void;
  onDeleteActor: (id: string) => void;
}

const PBR_SWATCHES = [
  { hex: '#20242b', name: '黑曜石钛' },
  { hex: '#d8e4f2', name: '高光镜面铬' },
  { hex: '#FF5900', name: '风翮焰橙' },
  { hex: '#A8BBD6', name: '冷钢蓝' },
  { hex: '#eab308', name: '香槟金' },
  { hex: '#F4F4F2', name: '信号白' },
];

/**
 * Left Architectural 3D Scene Outliner & PBR Model Builder.
 */
export function Stage3DOutliner(props: Stage3DOutlinerProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [showAddMenu, setShowAddMenu] = useState(false);
  const gltfInputRef = useRef<HTMLInputElement | null>(null);

  const [pos, setPos] = useState({ x: 10, y: 82 });
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null
  );

  const handleHeaderDrag = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: pos.x,
      origY: pos.y,
    };
    const onMove = (ev: PointerEvent) => {
      if (!dragRef.current) return;
      setPos({
        x: Math.max(4, Math.min(window.innerWidth - 246, dragRef.current.origX + (ev.clientX - dragRef.current.startX))),
        y: Math.max(74, Math.min(window.innerHeight - 60, dragRef.current.origY + (ev.clientY - dragRef.current.startY))),
      });
    };
    const onUp = () => {
      dragRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const sel = props.selectedActor;

  return (
    <aside
      style={{
        left: pos.x,
        top: pos.y,
      }}
      className="fixed z-20 w-[238px] max-h-[calc(100vh-96px)] flex flex-col rounded-[6px] ww-panel overflow-hidden select-none"
    >
      {/* Technical Panel Header */}
      <div
        onPointerDown={handleHeaderDrag}
        className="h-[28px] px-2.5 border-b border-white/[0.08] flex items-center justify-between cursor-move bg-[#0e0f11]/60"
      >
        <div className="flex items-center gap-1.5">
          <span className="w-1 h-2.5 bg-[#FF5900]" />
          <span className="font-mono text-[10px] tracking-[0.1em] text-[#F4F4F2] uppercase">
            OUTLINER
          </span>
          <span className="text-[10px] text-[#8A8C8E]">// 3D 场景</span>
        </div>
        <div className="flex items-center gap-1">
          <span className="font-mono text-[9px] text-[#8A8C8E]">{props.actors.length}</span>
          <button
            onClick={() => setCollapsed((v) => !v)}
            className="p-0.5 rounded text-[#8A8C8E] hover:text-[#F4F4F2] cursor-pointer"
          >
            {collapsed ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />}
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="p-2 space-y-2 overflow-y-auto vj-scroll">
          {/* 1. Transform Gizmo Segmented Strip (W / E / R) */}
          <div className="flex items-center gap-0.5 p-0.5 rounded-[4px] bg-[#101113]/80 border border-white/[0.08]">
            <button
              onClick={() => props.onChangeGizmoMode('translate')}
              title="三维位移 (快捷键 W)"
              className={`flex-1 flex items-center justify-center gap-1 py-1 rounded-[3px] text-[10px] font-mono transition cursor-pointer ${
                props.gizmoMode === 'translate'
                  ? 'bg-[#1D1E1F] text-[#FF5900] border border-[#FF5900]/45'
                  : 'text-[#8A8C8E] hover:text-[#F4F4F2]'
              }`}
            >
              <Move className="w-2.5 h-2.5" />
              <span>W 移动</span>
            </button>
            <button
              onClick={() => props.onChangeGizmoMode('rotate')}
              title="三维旋转 (快捷键 E)"
              className={`flex-1 flex items-center justify-center gap-1 py-1 rounded-[3px] text-[10px] font-mono transition cursor-pointer ${
                props.gizmoMode === 'rotate'
                  ? 'bg-[#1D1E1F] text-[#FF5900] border border-[#FF5900]/45'
                  : 'text-[#8A8C8E] hover:text-[#F4F4F2]'
              }`}
            >
              <RotateCw className="w-2.5 h-2.5" />
              <span>E 旋转</span>
            </button>
            <button
              onClick={() => props.onChangeGizmoMode('scale')}
              title="三维缩放 (快捷键 R)"
              className={`flex-1 flex items-center justify-center gap-1 py-1 rounded-[3px] text-[10px] font-mono transition cursor-pointer ${
                props.gizmoMode === 'scale'
                  ? 'bg-[#1D1E1F] text-[#FF5900] border border-[#FF5900]/45'
                  : 'text-[#8A8C8E] hover:text-[#F4F4F2]'
              }`}
            >
              <Maximize2 className="w-2.5 h-2.5" />
              <span>R 缩放</span>
            </button>
            {sel && (
              <button
                onClick={() => props.onSelectActor(null)}
                title="取消选中隐藏坐标轴 (Esc)"
                className="p-1 rounded-[3px] text-[#8A8C8E] hover:text-[#F4F4F2] cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* 2. Add 3D Primitive / Import .GLB */}
          <div className="flex items-center gap-1">
            <button
              onClick={() => setShowAddMenu((v) => !v)}
              className="flex-1 h-[25px] flex items-center justify-center gap-1 px-2 rounded-[4px] bg-[#FF5900]/14 border border-[#FF5900]/50 hover:bg-[#FF5900] text-[#F4F4F2] hover:text-[#171819] text-[10px] font-medium transition cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              <span>添加 3D 资产</span>
            </button>
            <button
              onClick={() => gltfInputRef.current?.click()}
              title="导入外部 .glb / .gltf 三维模型"
              className="h-[25px] flex items-center gap-1 px-2 rounded-[4px] bg-[#101113]/80 border border-white/[0.09] hover:border-[#A8BBD6]/50 text-[#A8BBD6] hover:text-[#F4F4F2] text-[10px] font-mono transition cursor-pointer"
            >
              <FolderUp className="w-2.5 h-2.5" />
              <span>.GLB</span>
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

          {showAddMenu && (
            <div className="p-1 rounded-[4px] bg-[#121315]/95 border border-white/[0.12] space-y-0.5">
              {ADDABLE_3D_MODELS.map((m) => (
                <button
                  key={m.kind}
                  onClick={() => {
                    props.onAddPrimitive(m.kind);
                    setShowAddMenu(false);
                  }}
                  className="w-full text-left px-2 py-1 rounded-[3px] hover:bg-white/[0.06] transition flex items-center justify-between cursor-pointer"
                >
                  <span className="text-[11px] text-[#F4F4F2]">{m.label}</span>
                  <span className="text-[9px] font-mono text-[#8A8C8E]">{m.desc}</span>
                </button>
              ))}
            </div>
          )}

          {/* 3. Tabular Scene Hierarchy List */}
          <div className="space-y-0.5 max-h-36 overflow-y-auto vj-scroll">
            {props.actors.map((actor, idx) => {
              const isSel = sel?.id === actor.id;
              const num = String(idx + 1).padStart(2, '0');
              return (
                <div
                  key={actor.id}
                  onClick={() => props.onSelectActor(isSel ? null : actor.id)}
                  className={`group flex items-center justify-between px-2 py-1 rounded-[3px] border text-[11px] transition cursor-pointer ${
                    isSel
                      ? 'bg-[#FF5900]/14 border-[#FF5900]/55 text-[#F4F4F2]'
                      : 'bg-[#101113]/45 border-transparent text-[#F4F4F2]/80 hover:bg-[#101113]/80 hover:border-white/[0.07]'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-mono text-[9px] text-[#8A8C8E]">{num}</span>
                    <span
                      className="w-1.5 h-1.5 rounded-[1px] shrink-0"
                      style={{ backgroundColor: actor.color }}
                    />
                    <span className="truncate">{actor.name}</span>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0 opacity-75 group-hover:opacity-100">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        props.onUpdateActor(actor.id, { visible: !actor.visible });
                      }}
                      className="p-0.5 text-[#8A8C8E] hover:text-[#F4F4F2] cursor-pointer"
                    >
                      {actor.visible ? (
                        <Eye className="w-2.5 h-2.5" />
                      ) : (
                        <EyeOff className="w-2.5 h-2.5 opacity-40" />
                      )}
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        props.onDeleteActor(actor.id);
                      }}
                      className="p-0.5 text-[#8A8C8E] hover:text-[#FF5900] cursor-pointer"
                    >
                      <Trash2 className="w-2.5 h-2.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* 4. Selected 3D Actor PBR & Motion Faders */}
          {sel && (
            <div className="pt-2 border-t border-white/[0.08] space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[9px] tracking-[0.1em] text-[#FF5900] uppercase">
                  PBR SURFACE
                </span>
                <span className="text-[10px] font-mono text-[#A8BBD6] truncate max-w-[110px]">
                  {sel.name}
                </span>
              </div>

              {/* PBR Swatches */}
              <div className="flex items-center justify-between">
                <span className="text-[10px] text-[#8A8C8E]">材质色</span>
                <div className="flex items-center gap-1">
                  {PBR_SWATCHES.map((sw) => (
                    <button
                      key={sw.hex}
                      title={sw.name}
                      onClick={() => props.onUpdateActor(sel.id, { color: sw.hex })}
                      className={`w-3.5 h-3.5 rounded-[2px] border transition cursor-pointer ${
                        sel.color.toLowerCase() === sw.hex.toLowerCase()
                          ? 'border-[#F4F4F2] scale-110'
                          : 'border-white/20'
                      }`}
                      style={{ backgroundColor: sw.hex }}
                    />
                  ))}
                </div>
              </div>

              {/* Scale Slider */}
              <div className="space-y-1">
                <div className="flex justify-between text-[10px]">
                  <span className="text-[#8A8C8E]">尺寸 Scale</span>
                  <span className="font-mono text-[#F4F4F2]">{sel.scale.toFixed(2)}x</span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={3.0}
                  step={0.05}
                  value={sel.scale}
                  onChange={(e) =>
                    props.onUpdateActor(sel.id, { scale: parseFloat(e.target.value) })
                  }
                  className="w-full vj-slider"
                />
              </div>

              {sel.kind !== 'point-light' && (
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <div className="flex justify-between text-[10px]">
                      <span className="text-[#8A8C8E]">金属度</span>
                      <span className="font-mono text-[9px] text-[#A8BBD6]">
                        {sel.metalness.toFixed(2)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={sel.metalness}
                      onChange={(e) =>
                        props.onUpdateActor(sel.id, { metalness: parseFloat(e.target.value) })
                      }
                      className="w-full vj-slider"
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-[10px]">
                      <span className="text-[#8A8C8E]">粗糙度</span>
                      <span className="font-mono text-[9px] text-[#A8BBD6]">
                        {sel.roughness.toFixed(2)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={sel.roughness}
                      onChange={(e) =>
                        props.onUpdateActor(sel.id, { roughness: parseFloat(e.target.value) })
                      }
                      className="w-full vj-slider"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-[#8A8C8E]">自转</span>
                    <span className="font-mono text-[9px] text-[#A8BBD6]">
                      {sel.autoSpin.toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-2.0}
                    max={2.0}
                    step={0.05}
                    value={sel.autoSpin}
                    onChange={(e) =>
                      props.onUpdateActor(sel.id, { autoSpin: parseFloat(e.target.value) })
                    }
                    className="w-full vj-slider"
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-[#8A8C8E]">律动</span>
                    <span className="font-mono text-[9px] text-[#A8BBD6]">
                      {sel.motionBounce.toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={2.0}
                    step={0.05}
                    value={sel.motionBounce}
                    onChange={(e) =>
                      props.onUpdateActor(sel.id, { motionBounce: parseFloat(e.target.value) })
                    }
                    className="w-full vj-slider"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
