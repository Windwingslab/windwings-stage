import { useRef } from 'react';
import {
  Camera,
  Columns2,
  Film,
  MonitorUp,
  PlayCircle,
  Smartphone,
} from 'lucide-react';
import {
  PERFORMER_FX_STYLES,
  type PerformerFXStyle,
} from '../scenes/PerformerMotionScene';
import type { CameraStatus } from '../types/signals';

interface LiveIMAGBarProps {
  activeStyle: PerformerFXStyle;
  activeSource: string;
  abSplitActive: boolean;
  autoTourActive: boolean;
  hasCustomMedia: boolean;
  phoneConnected: boolean;
  phoneLatencyMs: number;
  cameraStatus: CameraStatus;
  onSelectStyle: (style: PerformerFXStyle) => void;
  onSelectSource: (source: string) => void;
  onToggleAbSplit: () => void;
  onToggleAutoTour: () => void;
  onUploadPerformerMedia: (file: File) => void;
  onOpenPhoneModal: () => void;
  onStartScreenCapture: () => void;
  onToggleCamera: () => void;
}

const SOURCES = [
  { id: 'auto', label: '镜头/手机优先' },
  { id: 'vocalist', label: '主唱' },
  { id: 'dancer', label: '街舞' },
  { id: 'dj', label: 'DJ' },
];

/**
 * Second-tier precision Live Input Routing & IMAG Performer VFX Matrix Bar.
 * Places the Phone Linkage / Video Upload / Window Capture controls FIRST on the left
 * so they are always immediately visible regardless of window width.
 */
export function LiveIMAGBar(props: LiveIMAGBarProps) {
  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const cameraOn = props.cameraStatus === 'active' || props.cameraStatus === 'loading';

  return (
    <div
      style={{
        background: 'rgba(15, 16, 18, 0.58)',
        backdropFilter: 'blur(10px)',
        WebkitBackdropFilter: 'blur(10px)',
      }}
      className="fixed top-[38px] left-0 right-0 z-20 h-[36px] px-3 flex items-center justify-between gap-2 border-b border-white/[0.08] select-none"
    >
      {/* Left Priority Group: Phone Linkage, Video/Photo Upload, 0ms Window Capture & Camera */}
      <div className="flex items-center gap-1.5 shrink-0">
        {/* Primary Entry: Phone Wireless Linkage & Video Upload Modal */}
        <button
          onClick={props.onOpenPhoneModal}
          title="打开手机无线联动页面、上传手机视频/图片或连接 OBS"
          className={`h-[24px] px-2.5 flex items-center gap-1.5 rounded-[4px] text-[11px] border transition cursor-pointer ${
            props.phoneConnected
              ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300 font-semibold'
              : 'bg-[#FF5900] border-[#FF5900] text-[#171819] font-semibold hover:bg-[#FF7A2F]'
          }`}
        >
          <Smartphone className="w-3.5 h-3.5" />
          <span>
            {props.phoneConnected
              ? `手机联动中 · ${props.phoneLatencyMs}ms`
              : '手机联动 / 传手机视频'}
          </span>
        </button>

        {/* Import Local Video / Portrait Image */}
        <button
          onClick={() => mediaInputRef.current?.click()}
          title="导入本地人像视频 (.mp4/.mov) 或人像图片 (.jpg/.png)"
          className="h-[24px] px-2 flex items-center gap-1 rounded-[4px] bg-[#111214] border border-white/[0.12] hover:border-[#FF5900]/60 text-[11px] text-[#F4F4F2] transition cursor-pointer"
        >
          <Film className="w-3 h-3 text-[#FF5900]" />
          <span>上传人像视频/图</span>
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

        {/* 0ms Window / OBS Capture */}
        <button
          onClick={props.onStartScreenCapture}
          title="零延迟 60FPS 捕获本机 OBS 窗口或手机镜像投屏窗口"
          className="h-[24px] px-2 flex items-center gap-1 rounded-[4px] bg-[#111214] border border-white/[0.10] hover:border-[#FF5900]/60 text-[11px] text-[#A8BBD6] hover:text-[#F4F4F2] transition cursor-pointer"
        >
          <MonitorUp className="w-3 h-3 text-[#FF5900]" />
          <span>抓OBS/投屏窗口</span>
          <span className="font-mono text-[9px] text-[#FF5900]">0ms</span>
        </button>

        {/* Local Camera / OBS Virtual Camera 1-Click Direct Connect */}
        <button
          onClick={props.onToggleCamera}
          title={
            cameraOn
              ? '点击断开当前 OBS 虚拟摄像机 / 本机镜头'
              : '一键直连 OBS Virtual Camera 虚拟摄像机或本机摄像头 (0ms 60FPS)'
          }
          className={`h-[24px] px-2.5 flex items-center gap-1.5 rounded-[4px] text-[11px] font-medium border transition cursor-pointer ${
            cameraOn
              ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300 font-semibold'
              : 'bg-[#FF5900]/16 border-[#FF5900]/70 text-[#FFD8BE] hover:bg-[#FF5900] hover:text-[#171819]'
          }`}
        >
          <Camera className="w-3.5 h-3.5" />
          <span>{cameraOn ? 'OBS 镜头实况中 (点此断开)' : '直连 OBS 虚拟镜头'}</span>
        </button>

        {/* Source Switcher */}
        <div className="hidden xl:flex items-center h-[24px] p-0.5 rounded-[4px] bg-[#111214] border border-white/[0.08]">
          {SOURCES.map((src) => {
            const active = props.activeSource === src.id;
            return (
              <button
                key={src.id}
                onClick={() => props.onSelectSource(src.id)}
                className={`px-1.5 h-[18px] rounded-[2px] text-[10px] transition cursor-pointer ${
                  active
                    ? 'bg-[#1D1E1F] text-[#FF5900] border border-[#FF5900]/40 font-medium'
                    : 'text-[#8A8C8E] hover:text-[#F4F4F2]'
                }`}
              >
                {src.label}
              </button>
            );
          })}
          {props.hasCustomMedia && (
            <button
              onClick={() => props.onSelectSource('custom')}
              className={`px-1.5 h-[18px] rounded-[2px] text-[10px] transition cursor-pointer ${
                props.activeSource === 'custom'
                  ? 'bg-[#1D1E1F] text-[#FF5900] border border-[#FF5900]/40 font-medium'
                  : 'text-[#8A8C8E] hover:text-[#F4F4F2]'
              }`}
            >
              已传素材
            </button>
          )}
        </div>
      </div>

      {/* Right Scrollable Group: 8 Instant IMAG Performer VFX Style Matrix Keys */}
      <div className="flex items-center gap-1 overflow-x-auto vj-scroll min-w-0 flex-1 justify-end h-full pl-2 border-l border-white/[0.08]">
        {PERFORMER_FX_STYLES.map((style, idx) => {
          const active = props.activeStyle === style.id;
          const num = String(idx + 1).padStart(2, '0');
          return (
            <button
              key={style.id}
              onClick={() => props.onSelectStyle(style.id)}
              className={`h-[24px] px-2 flex items-center gap-1 rounded-[3px] text-[11px] transition cursor-pointer whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-[#FF5900]/16 text-[#F4F4F2] border border-[#FF5900]/60 font-medium'
                  : 'bg-white/[0.02] text-[#8A8C8E] border border-white/[0.06] hover:border-white/[0.15] hover:text-[#F4F4F2]'
              }`}
            >
              <span
                className={`font-mono text-[9px] ${
                  active ? 'text-[#FF5900]' : 'text-[#8A8C8E]/70'
                }`}
              >
                {num}
              </span>
              <span>{style.shortLabel}</span>
            </button>
          );
        })}

        <button
          onClick={props.onToggleAutoTour}
          title="自动轮播巡演 8 种人像后期风格"
          className={`h-[24px] px-2 flex items-center gap-1 rounded-[3px] text-[10px] font-mono border transition cursor-pointer whitespace-nowrap shrink-0 ${
            props.autoTourActive
              ? 'bg-[#FF5900]/16 border-[#FF5900]/60 text-[#FF5900]'
              : 'bg-transparent border-white/[0.07] text-[#8A8C8E] hover:text-[#F4F4F2]'
          }`}
        >
          <PlayCircle className="w-2.5 h-2.5" />
          <span>{props.autoTourActive ? '巡演中' : 'AUTO'}</span>
        </button>

        <button
          onClick={props.onToggleAbSplit}
          title="左原画 / 右后期特效 A/B 分屏对比"
          className={`h-[24px] px-2 flex items-center gap-1 rounded-[3px] text-[10px] font-mono border transition cursor-pointer whitespace-nowrap shrink-0 ${
            props.abSplitActive
              ? 'bg-[#FF5900]/16 border-[#FF5900]/60 text-[#FF5900]'
              : 'bg-transparent border-white/[0.07] text-[#8A8C8E] hover:text-[#F4F4F2]'
          }`}
        >
          <Columns2 className="w-2.5 h-2.5" />
          <span>A/B</span>
        </button>
      </div>
    </div>
  );
}
