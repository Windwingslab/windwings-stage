import type { FrameTelemetry } from '../engine/FastFrameGovernor';
import { STAGE_PRESETS } from '../graph/presets';
import type { NodeType, ParamValue, StageGraph } from '../graph/types';
import { PERFORMER_FX_STYLES, type PerformerFXStyle } from '../scenes/PerformerMotionScene';
import { PALETTE_LIST } from '../scenes/palettes';
import type { LiveSignals, PaletteId } from '../types/signals';

export interface CLIResult {
  ok: boolean;
  command: string;
  output: string;
  data?: unknown;
}

export interface WindwingsCLIHost {
  getGraph: () => StageGraph;
  getSignals: () => LiveSignals;
  getTelemetry: () => FrameTelemetry;
  selectPreset: (id: string) => void;
  selectPalette: (id: PaletteId) => void;
  setPerformerStyle: (style: PerformerFXStyle) => void;
  setPerformerSource: (source: string) => void;
  updateNodeParam: (nodeId: string, key: string, value: ParamValue) => void;
  toggleNode: (nodeId: string) => void;
  addNode: (type: NodeType) => void;
  startSynth: () => void;
  startMic: () => void;
  toggleAudio: () => void;
  toggleCamera: () => void;
  triggerPulse: () => void;
}

/**
 * Agent-Native CLI Harness inspired by HKUDS/CLI-Anything & EL4CTEO/fast-anything.
 * Exposes structured `--json` introspection, hot-loop benchmarking, and real-time
 * IMAG performer control both in-browser (`window.windwingsCLI`) and via terminal REPL.
 */
export class WindwingsCLI {
  private host: WindwingsCLIHost;

  constructor(host: WindwingsCLIHost) {
    this.host = host;
  }

  public exec(rawCommand: string): CLIResult {
    const cmdLine = rawCommand.trim();
    if (!cmdLine) {
      return { ok: true, command: '', output: '' };
    }

    const tokens = cmdLine.split(/\s+/);
    const asJson = tokens.includes('--json');
    const args = tokens.filter((t) => t !== '--json');
    const verb = (args[0] ?? '').toLowerCase();

    const formatReturn = (ok: boolean, summary: string, data?: unknown): CLIResult => ({
      ok,
      command: cmdLine,
      output: asJson ? JSON.stringify({ ok, summary, data }, null, 2) : summary,
      data,
    });

    switch (verb) {
      case 'help': {
        const helpData = {
          brand: '风翮 / windwings — WINDWINGS STAGE CLI-Anything Harness',
          commands: [
            'status [--json]                     查看实时帧率、延迟、音频与节点状态',
            'bench [--json]                      运行 fast-anything 热循环帧预算基准检测',
            'imag style <aura|rutt-etra|pointcloud|clone|thermal|halftone|slitscan|wireframe>',
            'imag source <auto|vocalist|dancer|dj>',
            'cue <1..6> [--json]                 切换 6 套现场大师工程预设',
            'palette <windwings|cyber|lava|aurora|strobe>',
            'node list [--json]                  列出当前节点图所有节点与调制状态',
            'node toggle <nodeId>                启用/旁路指定节点',
            'node set <nodeId> <param> <value>   实时修改任意节点参数',
            'audio <synth|mic|toggle>            切换或启停实时音频引擎',
            'camera toggle                       开启/关闭摄像头手势与人像采集',
            'pulse                               触发一次舞台重拍强光脉冲',
          ],
        };
        return formatReturn(true, helpData.commands.join('\n'), helpData);
      }

      case 'status': {
        const g = this.host.getGraph();
        const s = this.host.getSignals();
        const t = this.host.getTelemetry();
        const perfNode = g.nodes.find((n) => n.type === 'gen-performer');
        const data = {
          brand: '风翮 / windwings',
          preset: { id: g.id, name: g.name, palette: g.paletteId },
          realtime: t,
          imag: perfNode
            ? {
                enabled: perfNode.enabled,
                fxStyle: perfNode.params.fxStyle,
                sourceMode: perfNode.params.sourceMode,
                originalMix: perfNode.params.originalMix,
                keyThreshold: perfNode.params.keyThreshold,
              }
            : null,
          signals: {
            bass: +s.bass.toFixed(3),
            mid: +s.mid.toFixed(3),
            treble: +s.treble.toFixed(3),
            energy: +s.energy.toFixed(3),
            beat: s.beat,
            trackingSource: s.trackingSource,
          },
          activeNodes: g.nodes.filter((n) => n.enabled).map((n) => n.id),
        };
        return formatReturn(
          true,
          `[WINDWINGS STAGE] ${t.status} ${t.fps} FPS (avg ${t.avgFrameMs}ms, p95 ${t.p95FrameMs}ms, scale ${t.renderScale}x) | 预设: ${g.name} | 人像特效: ${perfNode?.params.fxStyle ?? 'off'}`,
          data
        );
      }

      case 'bench': {
        const t = this.host.getTelemetry();
        const budgetMs = 16.67;
        const headroomPct = Math.max(0, +(((budgetMs - t.p95FrameMs) / budgetMs) * 100).toFixed(1));
        const report = {
          engine: 'fast-anything zero-readback GPU double-buffer pipeline',
          targetBudgetMs: budgetMs,
          avgFrameMs: t.avgFrameMs,
          p95FrameMs: t.p95FrameMs,
          fps: t.fps,
          renderScale: t.renderScale,
          headroomPercent: headroomPct,
          cpuPixelReadback: false,
          verdict: t.p95FrameMs <= budgetMs ? 'PASS_REALTIME_60FPS' : 'ADAPTIVE_SCALING_ACTIVE',
        };
        return formatReturn(
          true,
          `[FAST-BENCH] Verdict: ${report.verdict} | Avg: ${t.avgFrameMs}ms | P95: ${t.p95FrameMs}ms / 16.67ms (余量 ${headroomPct}%) | 零 CPU 像素回读`,
          report
        );
      }

      case 'cue': {
        const target = args[1];
        if (!target) return formatReturn(false, '用法: cue <1..6>');
        const idx = Number(target) - 1;
        const preset =
          STAGE_PRESETS[idx] ?? STAGE_PRESETS.find((p) => p.id === target);
        if (!preset) return formatReturn(false, `未找到预设: ${target}`);
        this.host.selectPreset(preset.id);
        return formatReturn(true, `已切换至工程预设 [${preset.keyHint}] ${preset.name}`, {
          presetId: preset.id,
          name: preset.name,
        });
      }

      case 'imag': {
        const sub = (args[1] ?? '').toLowerCase();
        const val = (args[2] ?? '').toLowerCase();
        if (sub === 'style') {
          const valid = PERFORMER_FX_STYLES.find((s) => s.id === val);
          if (!valid) {
            return formatReturn(
              false,
              `支持的人像特效风格: ${PERFORMER_FX_STYLES.map((s) => s.id).join(', ')}`
            );
          }
          this.host.setPerformerStyle(valid.id);
          return formatReturn(true, `已切换第一现场人像特效 -> ${valid.label} (${valid.id})`, valid);
        }
        if (sub === 'source') {
          if (!['auto', 'vocalist', 'dancer', 'dj'].includes(val)) {
            return formatReturn(false, '支持的人像源: auto | vocalist | dancer | dj');
          }
          this.host.setPerformerSource(val);
          return formatReturn(true, `已切换现场人像信号源 -> ${val}`, { sourceMode: val });
        }
        return formatReturn(false, '用法: imag style <风格> 或 imag source <auto|vocalist|dancer|dj>');
      }

      case 'palette': {
        const pId = (args[1] ?? '').toLowerCase() as PaletteId;
        const found = PALETTE_LIST.find((p) => p.id === pId);
        if (!found) {
          return formatReturn(
            false,
            `支持的舞台配色: ${PALETTE_LIST.map((p) => p.id).join(', ')}`
          );
        }
        this.host.selectPalette(found.id);
        return formatReturn(true, `已切换舞台配色 -> ${found.name} (${found.id})`, found);
      }

      case 'node': {
        const sub = (args[1] ?? '').toLowerCase();
        const g = this.host.getGraph();
        if (sub === 'list') {
          const nodes = g.nodes.map((n) => ({
            id: n.id,
            type: n.type,
            label: n.label,
            enabled: n.enabled,
            params: n.params,
            bindings: n.bindings,
          }));
          return formatReturn(
            true,
            nodes.map((n) => `${n.enabled ? '●' : '○'} ${n.id} (${n.label})`).join('\n'),
            nodes
          );
        }
        if (sub === 'toggle' && args[2]) {
          this.host.toggleNode(args[2]);
          return formatReturn(true, `已切换节点状态: ${args[2]}`, { nodeId: args[2] });
        }
        if (sub === 'set' && args[2] && args[3] && args[4] !== undefined) {
          const rawVal = args[4];
          const num = Number(rawVal);
          const finalVal: ParamValue = Number.isNaN(num) ? rawVal : num;
          this.host.updateNodeParam(args[2], args[3], finalVal);
          return formatReturn(true, `已更新节点 ${args[2]}.${args[3]} = ${finalVal}`, {
            nodeId: args[2],
            key: args[3],
            value: finalVal,
          });
        }
        return formatReturn(false, '用法: node list | node toggle <id> | node set <id> <key> <val>');
      }

      case 'audio': {
        const sub = (args[1] ?? 'toggle').toLowerCase();
        if (sub === 'synth') this.host.startSynth();
        else if (sub === 'mic') this.host.startMic();
        else this.host.toggleAudio();
        return formatReturn(true, `已执行音频指令: audio ${sub}`, { action: sub });
      }

      case 'camera': {
        this.host.toggleCamera();
        return formatReturn(true, '已切换摄像头采集状态');
      }

      case 'pulse': {
        this.host.triggerPulse();
        return formatReturn(true, '已触发舞台强光脉冲 (BEAT PULSE)');
      }

      default:
        return formatReturn(
          false,
          `未知指令 "${verb}"。输入 "help" 查看所有可用 CLI-Anything 指令。`
        );
    }
  }
}
