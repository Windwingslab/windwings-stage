import { Columns2, Zap } from 'lucide-react';
import { STAGE_PRESETS } from '../graph/presets';

export interface StageCueDockProps {
  visible: boolean;
  activePresetId: string;
  abSplitActive: boolean;
  onSelectPreset: (presetId: string) => void;
  onToggleAbSplit: () => void;
  onTriggerPulse: () => void;
}

export function StageCueDock(props: StageCueDockProps) {
  if (!props.visible) {
    return null;
  }

  return (
    <div
      role="toolbar"
      aria-label="舞台场景切换与现场控制"
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1 px-1.5 py-1 rounded-[8px] bg-[#0f1011]/92 border border-[#23252a] opacity-55 hover:opacity-100 transition-opacity select-none"
    >
      <div className="flex items-center gap-0.5">
        {STAGE_PRESETS.map((preset, idx) => {
          const active = props.activePresetId === preset.id;
          const code = String(idx + 1).padStart(2, '0');
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => props.onSelectPreset(preset.id)}
              title={`${preset.name} · ${preset.subtitle} (${preset.keyHint})`}
              aria-pressed={active}
              className={`relative h-7 min-w-[28px] px-2 flex items-center justify-center rounded-[4px] font-mono text-[11px] tabular-nums border transition-colors cursor-pointer ${
                active
                  ? 'bg-[#18191a] text-[#f7f8f8] border-[#23252a]'
                  : 'border-transparent text-[#8a8f98] hover:text-[#d0d6e0] hover:bg-[#141516]'
              }`}
            >
              <span>{code}</span>
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute bottom-0 left-1.5 right-1.5 h-[1.5px] bg-[#FF5900]"
                />
              )}
            </button>
          );
        })}
      </div>

      <span className="w-px h-4 bg-[#23252a] mx-0.5" aria-hidden="true" />

      <button
        type="button"
        onClick={props.onToggleAbSplit}
        aria-pressed={props.abSplitActive}
        title="切换原画与特效 A/B 对比"
        className={`relative h-7 px-2.5 flex items-center gap-1.5 rounded-[4px] text-[11px] border transition-colors cursor-pointer whitespace-nowrap ${
          props.abSplitActive
            ? 'bg-[#18191a] text-[#f7f8f8] border-[#23252a]'
            : 'border-transparent text-[#8a8f98] hover:text-[#d0d6e0] hover:bg-[#141516]'
        }`}
      >
        <Columns2 className="w-3 h-3" />
        <span>A/B 对比</span>
        {props.abSplitActive && (
          <span
            aria-hidden="true"
            className="absolute bottom-0 left-2 right-2 h-[1.5px] bg-[#FF5900]"
          />
        )}
      </button>

      <button
        type="button"
        onClick={props.onTriggerPulse}
        title="触发节拍脉冲 (Space)"
        className="h-7 px-2.5 flex items-center gap-1 rounded-[4px] border border-transparent text-[11px] text-[#d0d6e0] hover:text-[#f7f8f8] hover:bg-[#141516] hover:border-[#23252a] active:bg-[#18191a] transition-colors cursor-pointer whitespace-nowrap"
      >
        <Zap className="w-3 h-3" />
        <span>脉冲</span>
      </button>
    </div>
  );
}
