---
name: windwings-stage-cli
description: Agent-native CLI-Anything & fast-anything harness for WINDWINGS STAGE (风翮实时人像与节点视觉系统). Controls Notch-style Live Performer IMAG VFX, 3D node graphs, audio/camera sources, and 60 FPS hot-loop frame budget benchmarks.
---

# WINDWINGS STAGE · CLI-Anything Agent Skill

Follows **[HKUDS/CLI-Anything](https://github.com/HKUDS/CLI-Anything)** and **[EL4CTEO/fast-anything](https://github.com/EL4CTEO/fast-anything)** principles to make **风翮 WINDWINGS STAGE** 100% controllable by AI agents and terminal scripts with structured `--json` output.

## 1. Terminal CLI Usage (`bin/windwings-cli.mjs`)

```bash
# Inspect project status & Windwings brand tokens in JSON
node bin/windwings-cli.mjs status --json

# Run 600-frame fast-anything hot-loop benchmark (verifies <16.67ms 60 FPS budget)
node bin/windwings-cli.mjs bench --json

# List all 6 Master Concert IMAG & Notch 3D Cues
node bin/windwings-cli.mjs presets --json

# List all 8 Real-Time GPU Live Performer IMAG VFX styles
node bin/windwings-cli.mjs styles --json
```

## 2. In-Browser Agent API (`window.windwingsCLI`)

When controlling the running web application (or via the built-in `` ` `` CLI Terminal modal):

```js
// Inspect live FPS, p95 frame time, active IMAG style, and audio bands
window.windwingsCLI.exec('status --json');

// Run real-time frame budget benchmark
window.windwingsCLI.exec('bench --json');

// Switch First-Line Live Performer IMAG VFX style (8 GPU modes)
window.windwingsCLI.exec('imag style rutt-etra --json');
window.windwingsCLI.exec('imag style thermal --json');
window.windwingsCLI.exec('imag style halftone --json');
window.windwingsCLI.exec('imag style clone --json');

// Switch Performer Source (live camera or 3 virtual stage performers)
window.windwingsCLI.exec('imag source dancer --json');

// Switch Master Cue (1..6) or Windwings Brand Palette
window.windwingsCLI.exec('cue 1 --json');
window.windwingsCLI.exec('palette windwings --json');
```
