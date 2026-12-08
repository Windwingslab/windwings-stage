import { useRef } from 'react';
import {
  Camera,
  CameraOff,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Mic,
  Music,
  Pause,
  Play,
  Radio,
  Sparkles,
  Upload,
  Zap,
} from 'lucide-react';
import type {
  AudioSourceMode,
  CameraStatus,
  LiveSignals,
  PaletteId,
} from '../types/signals';
import type { NodeType, StageGraph } from '../graph/types';
import { STAGE_PRESETS } from '../graph/presets';
import {
  PERFORMER_FX_STYLES,
  type PerformerFXStyle,
} from '../scenes/PerformerMotionScene';
import { PALETTE_LIST } from '../scenes/palettes';
import { SpectrumCanvas } from './SpectrumCanvas';

interface VJConsoleProps {
  graph: StageGraph;
  activePresetId: string;
  activePerformerStyle: PerformerFXStyle;
  activePerformerSource: string;
  signalsRef: React.RefObject<LiveSignals>;
  audioMode: AudioSourceMode;
  audioActive: boolean;
  audioFileName: string | null;
  audioError: string | null;
  cameraStatus: CameraStatus;
  cameraMessage: string | null;
  showCameraPreview: boolean;
  panelCollapsed: boolean;
  onSelectPreset: (presetId: string) => void;
  onSelectPalette: (id: PaletteId) => void;
  onSelectPerformerStyle: (style: PerformerFXStyle) => void;
  onSelectPerformerSource: (source: string) => void;
  onTogglePostFX: (type: NodeType) => void;
  onStartSynth: () => void;
  onStartMic: () => void;
  onUploadFile: (file: File) => void;
  onToggleAudioPlay: () => void;
  onToggleCamera: () => void;
  onToggleCameraPreview: () => void;
  onTriggerPulse: () => void;
  onTogglePanelCollapsed: () => void;
}

const LIVE_FX_BUTTONS: Array<{ type: NodeType; label: string }> = [
  { type: 'fx-trail', label: '残影光轨' },
  { type: 'fx-bloom', label: '霓虹辉光' },
  { type: 'fx-kaleidoscope', label: '万花筒' },
  { type: 'fx-chromatic', label: '色差调色' },
  { type: 'fx-glitch', label: '赛博故障' },
  { type: 'fx-halftone', label: '半调网点(官方)' },
  { type: 'fx-film', label: '胶片颗粒(官方)' },
  { type: 'fx-mirror', label: '对称镜像(官方)' },
  { type: 'fx-sobel', label: '边缘算子(官方)' },
];

export function VJConsole(props: VJConsoleProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraOn = props.cameraStatus === 'active' || props.cameraStatus === 'loading';

  const isFxEnabled = (type: NodeType) =>
    props.graph.nodes.some((n) => n.type === type && n.enabled);

  return (
    <aside className="fixed top-[58px] right-3 z-20 w-[312px] max-h-[calc(100vh-4.5rem)] flex flex-col rounded-2xl ww-surface overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-[var(--line)]">
        <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-[#F4F4F2]">
          <Radio className="w-3.5 h-3.5 text-[#FF5900]" />
          <span>第一现场控台 · LIVE IMAG DECK</span>
        </div>
        <button
          onClick={props.onTogglePanelCollapsed}
          className="p-1 rounded-md text-[#8A8C8E] hover:text-[#F4F4F2] cursor-pointer"
        >
          {props.panelCollapsed ? (
            <ChevronDown className="w-4 h-4" />
          ) : (
            <ChevronUp className="w-4 h-4" />
          )}
        </button>
      </div>

      {!props.panelCollapsed && (
        <div className="p-3.5 space-y-3.5 overflow-y-auto vj-scroll">
          <SpectrumCanvas signalsRef={props.signalsRef} paletteId={props.graph.paletteId} />

          {/* 1. First-Line Live Performer IMAG 8 Styles */}
          <section className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="ww-eyebrow text-[#FF5900]">第一现场大屏人像特效 · IMAG FX</span>
              <span className="font-mono text-[9px] text-[#8A8C8E]">60FPS GPU</span>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {PERFORMER_FX_STYLES.map((st) => {
                const active = props.activePerformerStyle === st.id;
                return (
                  <button
                    key={st.id}
                    onClick={() => props.onSelectPerformerStyle(st.id)}
                    className={`py-1.5 px-1 rounded-lg border text-[10px] font-medium transition cursor-pointer truncate ${
                      active
                        ? 'bg-[#FF5900] border-[#FF5900] text-[#171819] font-semibold'
                        : 'bg-[#1D1E1F] border-[var(--line)] text-[#8A8C8E] hover:text-[#F4F4F2]'
                    }`}
                  >
                    {st.shortLabel}
                  </button>
                );
              })}
            </div>
          </section>

          {/* 2. 6 Master Concert Cues */}
          <section className="space-y-1.5 pt-1 border-t border-[var(--line)]">
            <div className="flex items-center justify-between">
              <span className="ww-eyebrow">演出工程预设 · CUES</span>
              <span className="font-mono text-[10px] text-[#8A8C8E]">1 - 6</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {STAGE_PRESETS.map((preset) => {
                const active = props.activePresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    onClick={() => props.onSelectPreset(preset.id)}
                    className={`flex items-center justify-between px-2.5 py-2 rounded-xl border text-left transition cursor-pointer ${
                      active
                        ? 'bg-[#26110A] border-[#FF5900] text-[#F4F4F2]'
                        : 'bg-[#1D1E1F] border-[var(--line)] text-[#8A8C8E] hover:text-[#F4F4F2]'
                    }`}
                  >
                    <span className="text-[11px] font-medium truncate">{preset.name}</span>
                    <span className="font-mono text-[9px] px-1 rounded bg-black/40 text-[#FF5900] shrink-0">
                      {preset.keyHint}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 3. Post-FX Instant Toggles */}
          <section className="space-y-1.5 pt-1 border-t border-[var(--line)]">
            <div className="flex items-center gap-1.5">
              <Sparkles className="w-3 h-3 text-[#A8BBD6]" />
              <span className="ww-eyebrow">后期特效链快开 · POST-FX</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {LIVE_FX_BUTTONS.map((fx) => {
                const on = isFxEnabled(fx.type);
                return (
                  <button
                    key={fx.type}
                    onClick={() => props.onTogglePostFX(fx.type)}
                    className={`px-2.5 py-1 rounded-full border text-[11px] font-medium transition cursor-pointer ${
                      on
                        ? 'bg-[#1D1E1F] border-[#A8BBD6] text-[#F4F4F2]'
                        : 'bg-[#171819] border-[var(--line)] text-[#8A8C8E] hover:text-[#F4F4F2]'
                    }`}
                  >
                    {fx.label}
                  </button>
                );
              })}
            </div>
          </section>

          {/* 4. Palettes */}
          <section className="space-y-1.5 pt-1 border-t border-[var(--line)]">
            <div className="ww-eyebrow">舞台主配色 · PALETTE</div>
            <div className="grid grid-cols-2 gap-1.5">
              {PALETTE_LIST.map((p) => {
                const active = props.graph.paletteId === p.id;
                return (
                  <button
                    key={p.id}
                    onClick={() => props.onSelectPalette(p.id)}
                    className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium transition cursor-pointer ${
                      active
                        ? 'bg-[#1D1E1F] border-[#FF5900] text-[#F4F4F2]'
                        : 'bg-[#1D1E1F]/50 border-[var(--line)] text-[#8A8C8E] hover:text-[#F4F4F2]'
                    }`}
                  >
                    <span
                      className="w-3 h-3 rounded-full shrink-0 border border-white/25"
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

          {/* 5. Audio & Camera */}
          <section className="space-y-2 pt-1 border-t border-[var(--line)]">
            <div className="flex items-center justify-between">
              <span className="ww-eyebrow">现场音源与人像镜头</span>
              <button
                onClick={props.onToggleAudioPlay}
                className={`flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-medium transition cursor-pointer ${
                  props.audioActive
                    ? 'bg-[#FF5900] text-[#171819] font-semibold'
                    : 'bg-[#1D1E1F] text-[#F4F4F2] border border-[var(--line-2)]'
                }`}
              >
                {props.audioActive ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                {props.audioActive ? '律动中' : '启动音频'}
              </button>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              <button
                onClick={props.onStartSynth}
                className={`flex items-center justify-center gap-1 py-1.5 rounded-lg border text-[11px] transition cursor-pointer ${
                  props.audioMode === 'synth' && props.audioActive
                    ? 'bg-[#26110A] border-[#FF5900] text-[#F4F4F2]'
                    : 'bg-[#1D1E1F] border-[var(--line)] text-[#8A8C8E] hover:text-[#F4F4F2]'
                }`}
              >
                <Music className="w-3.5 h-3.5" /> 合成器
              </button>
              <button
                onClick={props.onStartMic}
                className={`flex items-center justify-center gap-1 py-1.5 rounded-lg border text-[11px] transition cursor-pointer ${
                  props.audioMode === 'mic' && props.audioActive
                    ? 'bg-[#26110A] border-[#FF5900] text-[#F4F4F2]'
                    : 'bg-[#1D1E1F] border-[var(--line)] text-[#8A8C8E] hover:text-[#F4F4F2]'
                }`}
              >
                <Mic className="w-3.5 h-3.5" /> 麦克风
              </button>
              <button
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center justify-center gap-1 py-1.5 rounded-lg border bg-[#1D1E1F] border-[var(--line)] text-[#8A8C8E] hover:text-[#F4F4F2] text-[11px] transition cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" /> 本地音频
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) props.onUploadFile(f);
                  e.target.value = '';
                }}
              />
            </div>

            <div className="flex items-center gap-1.5">
              <button
                onClick={props.onToggleCamera}
                className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg border text-[11px] font-medium transition cursor-pointer ${
                  cameraOn
                    ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                    : 'bg-[#1D1E1F] border-[var(--line)] text-[#F4F4F2] hover:border-[#FF5900]'
                }`}
              >
                {cameraOn ? (
                  <>
                    <CameraOff className="w-3.5 h-3.5" /> 关闭现场摄像头
                  </>
                ) : (
                  <>
                    <Camera className="w-3.5 h-3.5 text-[#FF5900]" /> 开启现场人像镜头
                  </>
                )}
              </button>
              <button
                onClick={props.onToggleCameraPreview}
                disabled={!cameraOn}
                className="p-1.5 rounded-lg border border-[var(--line)] bg-[#1D1E1F] text-[#F4F4F2] disabled:opacity-35 cursor-pointer"
              >
                {props.showCameraPreview ? (
                  <Eye className="w-3.5 h-3.5" />
                ) : (
                  <EyeOff className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </section>

          <button
            onClick={props.onTriggerPulse}
            className="w-full flex items-center justify-center gap-2 py-2.5 rounded-full ww-cta text-xs font-semibold active:scale-[0.98] transition cursor-pointer"
          >
            <Zap className="w-4 h-4" />
            <span>手动强光脉冲 / BEAT (SPACE)</span>
          </button>
        </div>
      )}
    </aside>
  );
}
