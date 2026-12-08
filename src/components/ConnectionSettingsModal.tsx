import { useEffect, useRef } from 'react';
import {
  Camera,
  Eye,
  EyeOff,
  Film,
  Layers,
  Mic,
  MonitorUp,
  Music,
  Pause,
  Play,
  Settings,
  Smartphone,
  Upload,
  X,
} from 'lucide-react';
import { SpectrumCanvas } from './SpectrumCanvas';
import type {
  AudioSourceMode,
  CameraStatus,
  LiveSignals,
  PaletteId,
} from '../types/signals';

export interface ConnectionSettingsModalProps {
  open: boolean;
  onClose: () => void;

  // Video & Portrait Input
  phoneConnected: boolean;
  phoneLatencyMs: number;
  cameraStatus: CameraStatus;
  cameraMessage: string | null;
  showCameraPreview: boolean;
  hasCustomMedia: boolean;
  activePerformerSource: string;
  performerEnabled: boolean;
  onOpenPhoneModal: () => void;
  onToggleCamera: () => void;
  onStartScreenCapture: () => void;
  onUploadPerformerMedia: (file: File) => void;
  onSelectPerformerSource: (source: string) => void;
  onToggleCameraPreview: () => void;
  onTogglePerformerLayer: () => void;

  // Audio Spectrum Engine
  audioMode: AudioSourceMode;
  audioActive: boolean;
  audioFileName: string | null;
  audioError: string | null;
  signalsRef: React.RefObject<LiveSignals>;
  paletteId: PaletteId;
  onToggleAudioPlay: () => void;
  onStartSynth: () => void;
  onStartMic: () => void;
  onUploadAudio: (file: File) => void;
}

const DEMO_SOURCES: ReadonlyArray<{ id: string; label: string; hint: string }> = [
  { id: 'auto', label: '镜头 / 手机', hint: '自动实时流' },
  { id: 'vocalist', label: '主唱', hint: '演示角色' },
  { id: 'dancer', label: '街舞', hint: '演示角色' },
  { id: 'dj', label: 'DJ', hint: '演示角色' },
];

export function ConnectionSettingsModal(props: ConnectionSettingsModalProps) {
  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!props.open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        props.onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [props.open, props.onClose]);

  if (!props.open) return null;

  const cameraOn = props.cameraStatus === 'active' || props.cameraStatus === 'loading';
  const online = props.phoneConnected || props.cameraStatus === 'active';

  const statusText = props.phoneConnected
    ? `手机无线图传在线 · ${props.phoneLatencyMs}ms`
    : props.cameraStatus === 'active'
      ? 'OBS / 本机摄像机在线'
      : props.cameraStatus === 'loading'
        ? '正在连接实时视频设备...'
        : '未连接实时视频信号（可使用演示人像或上传素材）';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="连接设置"
      onClick={(e) => {
        if (e.target === e.currentTarget) props.onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 select-none"
    >
      <div className="w-full max-w-[560px] max-h-[86vh] flex flex-col rounded-[8px] bg-[#0f1011] border border-[#23252a] overflow-hidden">
        {/* Modal Header */}
        <div className="h-11 px-4 bg-[#141516] border-b border-[#23252a] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-[2px] h-3.5 bg-[#FF5900] shrink-0" aria-hidden="true" />
            <Settings className="w-3.5 h-3.5 text-[#8a8f98] shrink-0" />
            <span className="text-[13px] font-medium text-[#f7f8f8] truncate">
              连接设置
            </span>
            <span className="font-mono text-[10px] tracking-[0.1em] text-[#8a8f98] uppercase">
              // I/O SIGNAL BUS
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="h-6 px-2 rounded-[4px] bg-[#0f1011] border border-[#23252a] flex items-center gap-1.5 text-[10px] font-mono text-[#d0d6e0]">
              <span
                className="w-1.5 h-1.5 rounded-full"
                style={{ backgroundColor: online ? '#27a644' : '#62666d' }}
              />
              <span>{online ? 'LIVE' : 'STANDBY'}</span>
            </span>
            <button
              type="button"
              onClick={props.onClose}
              title="关闭 (Esc)"
              aria-label="关闭连接设置"
              className="w-7 h-7 flex items-center justify-center rounded-[4px] text-[#8a8f98] hover:text-[#f7f8f8] hover:bg-[#18191a] border border-transparent hover:border-[#23252a] transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto vj-scroll p-4 space-y-4">
          {/* Section 1: Video & Portrait Input */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] tracking-[0.1em] text-[#8a8f98] uppercase">
                01 // 视频与人像接入 · VIDEO &amp; IMAG INPUT
              </span>
              <button
                type="button"
                onClick={props.onToggleCameraPreview}
                title={props.showCameraPreview ? '隐藏左下角画中画小窗' : '显示左下角画中画小窗'}
                className={`h-6 px-2 rounded-[4px] border text-[10px] flex items-center gap-1.5 transition-colors cursor-pointer ${
                  props.showCameraPreview
                    ? 'bg-[#18191a] border-[#34343a] text-[#f7f8f8]'
                    : 'bg-[#141516] border-[#23252a] text-[#8a8f98] hover:text-[#d0d6e0]'
                }`}
              >
                {props.showCameraPreview ? (
                  <Eye className="w-3 h-3 text-[#d0d6e0]" />
                ) : (
                  <EyeOff className="w-3 h-3 text-[#62666d]" />
                )}
                <span>画中画小窗</span>
              </button>
            </div>

            {/* Live Video Status & Quick Performer IMAG Layer Toggle */}
            <div className="p-3 rounded-[6px] bg-[#141516] border border-[#23252a] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{
                      backgroundColor: online
                        ? '#27a644'
                        : props.cameraStatus === 'loading'
                          ? '#FF5900'
                          : '#62666d',
                    }}
                  />
                  <span className="text-[12px] font-medium text-[#f7f8f8] truncate">
                    {statusText}
                  </span>
                </div>
              </div>

              <p className="text-[11px] text-[#8a8f98] leading-relaxed">
                {props.cameraMessage ??
                  '接入 OBS 虚拟摄像机、局域网手机无线图传、0ms 窗口捕捉或本地视频素材，并按需开启人像 IMAG 叠加图层。'}
              </p>

              {/* Quick IMAG Performer Layer Toggle */}
              <div className="flex items-center justify-between gap-3 px-2.5 py-2 rounded-[6px] bg-[#0f1011] border border-[#23252a]">
                <div className="flex items-center gap-2 min-w-0">
                  <Layers
                    className={`w-3.5 h-3.5 shrink-0 ${
                      props.performerEnabled ? 'text-[#FF5900]' : 'text-[#62666d]'
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="text-[11px] font-medium text-[#f7f8f8]">
                      人像 IMAG 图层
                    </div>
                    <div className="text-[10px] text-[#8a8f98] truncate">
                      {props.performerEnabled
                        ? '已开启实时人像抠像与大屏叠加层'
                        : '当前关闭（保持纯净 3D 场景工作台）'}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={props.performerEnabled}
                  onClick={props.onTogglePerformerLayer}
                  className={`h-6 px-2.5 rounded-[4px] border text-[10px] font-mono transition-colors cursor-pointer shrink-0 ${
                    props.performerEnabled
                      ? 'bg-[#FF5900] border-[#FF5900] text-[#010102] font-semibold'
                      : 'bg-[#18191a] border-[#23252a] hover:border-[#34343a] text-[#d0d6e0]'
                  }`}
                >
                  {props.performerEnabled ? '已开启' : '一键开启'}
                </button>
              </div>

              {/* 2x2 Signal Source Actions */}
              <div className="grid grid-cols-2 gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={props.onToggleCamera}
                  className={`h-8 px-2.5 rounded-[6px] border text-[11px] flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    cameraOn
                      ? 'bg-[#18191a] border-[#27a644]/70 text-[#f7f8f8]'
                      : 'bg-[#18191a] border-[#23252a] hover:border-[#34343a] text-[#d0d6e0] hover:text-[#f7f8f8]'
                  }`}
                >
                  <Camera
                    className={`w-3.5 h-3.5 shrink-0 ${
                      cameraOn ? 'text-[#27a644]' : 'text-[#8a8f98]'
                    }`}
                  />
                  <span className="truncate">
                    {cameraOn ? '断开 OBS / 摄像机' : 'OBS / 本机摄像机直连'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    props.onClose();
                    props.onOpenPhoneModal();
                  }}
                  className="h-8 px-2.5 rounded-[6px] ww-cta text-[11px] flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Smartphone className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">手机无线图传与二维码</span>
                </button>

                <button
                  type="button"
                  onClick={props.onStartScreenCapture}
                  className="h-8 px-2.5 rounded-[6px] bg-[#18191a] border border-[#23252a] hover:border-[#34343a] text-[#d0d6e0] hover:text-[#f7f8f8] text-[11px] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <MonitorUp className="w-3.5 h-3.5 text-[#8a8f98] shrink-0" />
                  <span className="truncate">捕捉 OBS / 屏幕窗口</span>
                </button>

                <button
                  type="button"
                  onClick={() => mediaInputRef.current?.click()}
                  className="h-8 px-2.5 rounded-[6px] bg-[#18191a] border border-[#23252a] hover:border-[#34343a] text-[#d0d6e0] hover:text-[#f7f8f8] text-[11px] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Film className="w-3.5 h-3.5 text-[#8a8f98] shrink-0" />
                  <span className="truncate">上传人像视频 / 图片</span>
                </button>
                <input
                  ref={mediaInputRef}
                  type="file"
                  accept="video/*,image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) props.onUploadPerformerMedia(f);
                    e.target.value = '';
                  }}
                />
              </div>
            </div>

            {/* Performer Demo Role Switcher */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] tracking-[0.08em] text-[#8a8f98] uppercase">
                  演示人像角色切换 // PERFORMER SOURCE
                </span>
                {props.hasCustomMedia && (
                  <button
                    type="button"
                    onClick={() => props.onSelectPerformerSource('custom')}
                    className={`h-5 px-2 rounded-[4px] border text-[10px] transition-colors cursor-pointer ${
                      props.activePerformerSource === 'custom'
                        ? 'bg-[#18191a] border-[#FF5900] text-[#f7f8f8]'
                        : 'bg-[#141516] border-[#23252a] text-[#8a8f98] hover:text-[#d0d6e0]'
                    }`}
                  >
                    已上传素材
                  </button>
                )}
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {DEMO_SOURCES.map((src) => {
                  const active = props.activePerformerSource === src.id;
                  return (
                    <button
                      type="button"
                      key={src.id}
                      onClick={() => props.onSelectPerformerSource(src.id)}
                      className={`h-8 px-2 rounded-[6px] border text-[11px] transition-colors cursor-pointer truncate ${
                        active
                          ? 'bg-[#18191a] border-[#FF5900] text-[#f7f8f8] font-medium'
                          : 'bg-[#141516] border-[#23252a] text-[#8a8f98] hover:text-[#d0d6e0] hover:border-[#34343a]'
                      }`}
                    >
                      {src.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Divider */}
          <div className="h-px bg-[#23252a]" />

          {/* Section 2: Audio Spectrum Engine */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] tracking-[0.1em] text-[#8a8f98] uppercase">
                02 // 音频频谱驱动 · AUDIO SPECTRUM ENGINE
              </span>
              <button
                type="button"
                onClick={props.onToggleAudioPlay}
                className={`h-6 px-2.5 rounded-[4px] border text-[10px] font-mono flex items-center gap-1 transition-colors cursor-pointer ${
                  props.audioActive
                    ? 'bg-[#FF5900] border-[#FF5900] text-[#010102] font-semibold'
                    : 'bg-[#18191a] border-[#23252a] hover:border-[#34343a] text-[#d0d6e0] hover:text-[#f7f8f8]'
                }`}
              >
                {props.audioActive ? (
                  <Pause className="w-2.5 h-2.5" />
                ) : (
                  <Play className="w-2.5 h-2.5" />
                )}
                <span>{props.audioActive ? '暂停' : '播放'}</span>
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={props.onStartSynth}
                className={`h-8 px-2 rounded-[6px] border text-[11px] flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  props.audioMode === 'synth' && props.audioActive
                    ? 'bg-[#18191a] border-[#FF5900] text-[#f7f8f8] font-medium'
                    : 'bg-[#141516] border-[#23252a] text-[#8a8f98] hover:text-[#d0d6e0] hover:border-[#34343a]'
                }`}
              >
                <Music className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">内置节拍合成器</span>
              </button>

              <button
                type="button"
                onClick={props.onStartMic}
                className={`h-8 px-2 rounded-[6px] border text-[11px] flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  props.audioMode === 'mic' && props.audioActive
                    ? 'bg-[#18191a] border-[#FF5900] text-[#f7f8f8] font-medium'
                    : 'bg-[#141516] border-[#23252a] text-[#8a8f98] hover:text-[#d0d6e0] hover:border-[#34343a]'
                }`}
              >
                <Mic className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">麦克风输入</span>
              </button>

              <button
                type="button"
                onClick={() => audioInputRef.current?.click()}
                className={`h-8 px-2 rounded-[6px] border text-[11px] flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  props.audioMode === 'file' && props.audioActive
                    ? 'bg-[#18191a] border-[#FF5900] text-[#f7f8f8] font-medium'
                    : 'bg-[#141516] border-[#23252a] text-[#8a8f98] hover:text-[#d0d6e0] hover:border-[#34343a]'
                }`}
              >
                <Upload className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">上传 MP3 / WAV</span>
              </button>
              <input
                ref={audioInputRef}
                type="file"
                accept="audio/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) props.onUploadAudio(f);
                  e.target.value = '';
                }}
              />
            </div>

            {/* Audio Status Hint */}
            <div className="px-2.5 py-1.5 rounded-[4px] bg-[#141516] border border-[#23252a] text-[10px] font-mono text-[#8a8f98] flex items-center justify-between gap-2">
              {props.audioError ? (
                <span className="text-[#FF5900] truncate">{props.audioError}</span>
              ) : props.audioFileName ? (
                <span className="truncate text-[#d0d6e0]">FILE: {props.audioFileName}</span>
              ) : (
                <span className="truncate">
                  {props.audioActive
                    ? `ACTIVE // ${props.audioMode.toUpperCase()} FFT 实时调制已就绪`
                    : 'STANDBY // 启动音频源即可通过 MOD 实时驱动变形器与舞台参数'}
                </span>
              )}
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ backgroundColor: props.audioActive ? '#27a644' : '#62666d' }}
              />
            </div>

            <div className="rounded-[6px] overflow-hidden border border-[#23252a]">
              <SpectrumCanvas signalsRef={props.signalsRef} paletteId={props.paletteId} />
            </div>
          </section>
        </div>

        {/* Modal Footer */}
        <div className="px-4 py-2.5 bg-[#141516] border-t border-[#23252a] flex items-center justify-between shrink-0">
          <span className="font-mono text-[10px] text-[#62666d]">
            WINDWINGS I/O // REALTIME MODULATION &amp; IMAG
          </span>
          <button
            type="button"
            onClick={props.onClose}
            className="h-7 px-3 rounded-[4px] bg-[#18191a] hover:bg-[#23252a] border border-[#23252a] text-[11px] text-[#f7f8f8] transition-colors cursor-pointer"
          >
            完成
          </button>
        </div>
      </div>
    </div>
  );
}
