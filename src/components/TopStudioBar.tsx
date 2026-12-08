import { EyeOff, Maximize, Minimize, PanelRight, Settings } from 'lucide-react';
import type { FrameTelemetry } from '../engine/FastFrameGovernor';
import type { CameraStatus } from '../types/signals';

export type WorkflowStep = 'scene' | 'effects' | 'nodes' | 'output';
export type WorkspaceMode = 'studio' | 'live';

export interface TopStudioBarProps {
  activeStep: WorkflowStep;
  drawerOpen: boolean;
  isFullscreen: boolean;
  phoneConnected: boolean;
  phoneLatencyMs: number;
  cameraStatus: CameraStatus;
  audioActive: boolean;
  telemetry: FrameTelemetry;
  onSelectStep: (step: WorkflowStep) => void;
  onOpenConnectionSettings: () => void;
  onToggleDrawer: () => void;
  onToggleUiVisible: () => void;
  onToggleFullscreen: () => void;
}

const WORKFLOW_STEPS: ReadonlyArray<{
  id: WorkflowStep;
  code: string;
  label: string;
}> = [
  { id: 'scene', code: '01', label: '场景布局' },
  { id: 'effects', code: '02', label: '变形与特效' },
  { id: 'nodes', code: '03', label: '节点连线' },
  { id: 'output', code: '04', label: '现场输出' },
];

export function TopStudioBar(props: TopStudioBarProps) {
  const signalOnline = props.phoneConnected || props.cameraStatus === 'active';
  const connectionTitle = props.phoneConnected
    ? `手机无线图传在线 (${props.phoneLatencyMs}ms) · ${
        props.audioActive ? '音频驱动中' : '音频待机'
      } · 点击打开连接设置`
    : props.cameraStatus === 'active'
      ? `OBS / 本机摄像机在线 · ${
          props.audioActive ? '音频驱动中' : '音频待机'
        } · 点击打开连接设置`
      : `信号与音频连接设置 · ${props.audioActive ? '音频驱动中' : '未连实时视频'}`;

  const fpsTitle = `渲染帧率 ${props.telemetry.fps} FPS (${props.telemetry.avgFrameMs}ms) · ${
    props.audioActive ? '音频驱动中' : '音频待机'
  } · 点击前往现场输出`;

  return (
    <header className="fixed top-0 left-0 right-0 z-30 h-12 px-4 flex items-center justify-between gap-4 bg-[#030303]/96 border-b border-[#23252a] select-none">
      {/* Left: Minimal Windwings Wordmark */}
      <div className="flex items-center gap-2.5 shrink-0">
        <span className="w-[2px] h-[14px] bg-[#FF5900]" aria-hidden="true" />
        <div className="flex items-baseline gap-1.5">
          <span className="text-[13px] font-medium tracking-tight text-[#f7f8f8]">
            风翮
          </span>
          <span className="font-mono text-[10px] tracking-[0.16em] text-[#8a8f98]">
            WINDWINGS
          </span>
        </div>
      </div>

      {/* Center: 4 Calm Workflow Step Tabs */}
      <nav
        aria-label="工作流步骤"
        className="flex items-center gap-1 h-full overflow-x-auto"
      >
        {WORKFLOW_STEPS.map((step) => {
          const active = props.activeStep === step.id;
          return (
            <button
              key={step.id}
              type="button"
              onClick={() => props.onSelectStep(step.id)}
              className={`relative h-full px-3 flex items-center gap-1.5 text-[12px] transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'text-[#f7f8f8] font-medium'
                  : 'text-[#8a8f98] hover:text-[#d0d6e0]'
              }`}
            >
              <span
                className={`font-mono text-[10px] tabular-nums ${
                  active ? 'text-[#d0d6e0]' : 'text-[#62666d]'
                }`}
              >
                {step.code}
              </span>
              <span>{step.label}</span>
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute bottom-0 left-2 right-2 h-[2px] bg-[#FF5900]"
                />
              )}
            </button>
          );
        })}
      </nav>

      {/* Right: Connection Settings Button, FPS Readout & 3 Quiet Icon Buttons */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={props.onOpenConnectionSettings}
          title={connectionTitle}
          className="h-7 px-2.5 flex items-center gap-1.5 rounded-[6px] bg-[#0f1011] hover:bg-[#141516] border border-[#23252a] hover:border-[#34343a] text-[11px] text-[#d0d6e0] hover:text-[#f7f8f8] transition-colors cursor-pointer whitespace-nowrap"
        >
          <Settings className="w-3 h-3 text-[#8a8f98]" />
          <span
            aria-hidden="true"
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
              signalOnline ? 'bg-[#27a644]' : 'bg-[#62666d]'
            }`}
          />
          <span>连接设置</span>
        </button>

        <button
          type="button"
          onClick={() => props.onSelectStep('output')}
          title={fpsTitle}
          data-audio-active={props.audioActive}
          className="hidden sm:flex h-7 px-2.5 items-center rounded-[6px] bg-[#0f1011] hover:bg-[#141516] border border-[#23252a] hover:border-[#34343a] font-mono text-[11px] tabular-nums text-[#8a8f98] hover:text-[#f7f8f8] transition-colors cursor-pointer whitespace-nowrap"
        >
          {props.telemetry.fps} FPS
        </button>

        <div className="flex items-center gap-0.5 pl-0.5">
          <button
            type="button"
            onClick={props.onToggleDrawer}
            title={props.drawerOpen ? '收起参数面板 (Shift+Tab)' : '展开参数面板 (Shift+Tab)'}
            aria-label={props.drawerOpen ? '收起参数面板' : '展开参数面板'}
            aria-pressed={props.drawerOpen}
            className={`h-7 w-7 flex items-center justify-center rounded-[6px] border transition-colors cursor-pointer ${
              props.drawerOpen
                ? 'bg-[#18191a] border-[#23252a] text-[#f7f8f8]'
                : 'border-transparent text-[#8a8f98] hover:text-[#f7f8f8] hover:bg-[#141516] hover:border-[#23252a]'
            }`}
          >
            <PanelRight className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={props.onToggleUiVisible}
            title="纯净舞台输出 (H)"
            aria-label="纯净舞台输出 (H)"
            className="h-7 w-7 flex items-center justify-center rounded-[6px] border border-transparent text-[#8a8f98] hover:text-[#f7f8f8] hover:bg-[#141516] hover:border-[#23252a] transition-colors cursor-pointer"
          >
            <EyeOff className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={props.onToggleFullscreen}
            title={props.isFullscreen ? '退出全屏 (F)' : '全屏显示 (F)'}
            aria-label={props.isFullscreen ? '退出全屏 (F)' : '全屏显示 (F)'}
            className="h-7 w-7 flex items-center justify-center rounded-[6px] border border-transparent text-[#8a8f98] hover:text-[#f7f8f8] hover:bg-[#141516] hover:border-[#23252a] transition-colors cursor-pointer"
          >
            {props.isFullscreen ? (
              <Minimize className="w-3.5 h-3.5" />
            ) : (
              <Maximize className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
