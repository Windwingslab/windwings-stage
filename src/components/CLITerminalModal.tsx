import { useState } from 'react';
import { Terminal, X, Play } from 'lucide-react';
import type { CLIResult, WindwingsCLI } from '../cli/WindwingsCLI';

interface CLITerminalModalProps {
  open: boolean;
  cli: WindwingsCLI | null;
  onClose: () => void;
}

const QUICK_COMMANDS = [
  'status --json',
  'bench --json',
  'imag style aura',
  'imag style rutt-etra',
  'imag style thermal',
  'imag style halftone',
  'imag style clone',
  'imag source dancer',
  'palette windwings',
  'node list --json',
];

export function CLITerminalModal({ open, cli, onClose }: CLITerminalModalProps) {
  const [input, setInput] = useState('');
  const [history, setHistory] = useState<CLIResult[]>(() =>
    cli ? [cli.exec('bench --json'), cli.exec('status')] : []
  );

  if (!open || !cli) return null;

  const runCmd = (cmd: string) => {
    const res = cli.exec(cmd);
    setHistory((prev) => [...prev.slice(-18), res]);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl rounded-2xl bg-[#171819] border border-[var(--line-2)] overflow-hidden flex flex-col max-h-[80vh]">
        {/* Header */}
        <div className="px-4 py-3 bg-[#1D1E1F] border-b border-[var(--line)] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-[#FF5900]" />
            <span className="text-xs font-semibold tracking-wider text-[#F4F4F2]">
              WINDWINGS CLI-ANYTHING · 实时指令与性能探针终端
            </span>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-full text-[#8A8C8E] hover:text-[#F4F4F2] border border-transparent hover:border-[var(--line-2)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Quick Command Pills */}
        <div className="px-4 py-2 bg-[#171819] border-b border-[var(--line)] flex flex-wrap gap-1.5">
          {QUICK_COMMANDS.map((cmd) => (
            <button
              key={cmd}
              onClick={() => runCmd(cmd)}
              className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#1D1E1F] hover:bg-[#FF5900] text-[#A8BBD6] hover:text-[#171819] border border-[var(--line)] text-[10px] font-mono transition cursor-pointer"
            >
              <Play className="w-2.5 h-2.5" />
              <span>{cmd}</span>
            </button>
          ))}
        </div>

        {/* Output Log */}
        <div className="flex-1 p-4 overflow-y-auto vj-scroll font-mono text-xs space-y-3 bg-[#121314]">
          {history.map((item, idx) => (
            <div key={idx} className="space-y-1">
              <div className="text-[#FF5900] flex items-center gap-1.5">
                <span>windwings&gt;</span>
                <span className="text-[#F4F4F2]">{item.command}</span>
              </div>
              <pre
                className={`whitespace-pre-wrap text-[11px] leading-relaxed pl-3 border-l-2 ${
                  item.ok
                    ? 'text-[#A8BBD6] border-[#FF5900]/60'
                    : 'text-rose-400 border-rose-500'
                }`}
              >
                {item.output}
              </pre>
            </div>
          ))}
        </div>

        {/* Input Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!input.trim()) return;
            runCmd(input);
            setInput('');
          }}
          className="px-4 py-2.5 bg-[#1D1E1F] border-t border-[var(--line)] flex items-center gap-2"
        >
          <span className="font-mono text-xs text-[#FF5900]">windwings&gt;</span>
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="输入 CLI-Anything 指令，例如: imag style rutt-etra 或 bench --json (输入 help 查看全部)"
            className="flex-1 bg-transparent text-xs font-mono text-[#F4F4F2] placeholder-[#8A8C8E] focus:outline-none"
            autoFocus
          />
          <button
            type="submit"
            className="px-3 py-1 rounded-full ww-cta text-[11px] font-mono cursor-pointer"
          >
            执行
          </button>
        </form>
      </div>
    </div>
  );
}
