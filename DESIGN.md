# 风翮 WINDWINGS STAGE — 设计系统规范（DESIGN.md）

> **中文摘要（Chinese Summary）**  
> 本设计系统融合 **Runway** 的电影级“隐形界面 / 零阴影画布优先（Canvas-First Invisible UI）”美学、**Linear** 的“四阶深色表面阶梯（Surface Ladder）+ 1px 极细发丝描边（Hairline）”精密工程感，以及 **风翮 WINDWINGS** 现场视觉工作台的单一高能信号色 **`#FF5900`**。  
> - **画布主权**：实时 3D 舞台与第一现场 IMAG 人像输出占据至少 **82%** 的视口面积；顶栏固定为单行 `48px`（`#030303` 半透毛玻璃），底部 Cue 停靠栏自动退隐（55% 不透明度，悬停恢复），所有参数收敛于单侧可折叠工作流抽屉（`01 信号接入` / `02 人像与特效` / `03 舞台与节点` / `04 现场输出`）。  
> - **零阴影深度体系**：完全禁用装饰性 `box-shadow` 与霓虹发光，严格依靠四阶深灰阶梯（`#010102` → `#0f1011` → `#141516` → `#18191a`）、半透明背景模糊（`backdrop-filter: blur(16px)`）及 `1px solid #23252a` 发丝边框建立空间层次。  
> - **克制几何与单一色彩**：全面采用 `8px / 6px / 4px` 精密圆角，杜绝药丸（Pill）泛滥；`#FF5900` 仅用于当前激活工作流指示、主确认操作与推子（Fader）焦点态；`#27a644` 专用于实时信号/设备在线状态点。

---

## 1. Visual Theme & Atmosphere

**WINDWINGS STAGE（风翮实时人像与节点视觉系统）** is a live performance VJ, IMAG portrait processing, and real-time 3D stage visual console. Its interface acts like a precision cinema monitor and hardware lighting console: the live WebGL/Three.js stage output IS the primary experience, while the UI retreats into disciplined, near-invisible dark chrome.

Fusing **Runway's** film-grade, zero-shadow invisible UI with **Linear's** technical dark-surface craft, every control surface feels milled from matte anodized aluminum and dark smoked glass. There are no decorative gradients, no ambient drop shadows, no neon glow around sliders, and no competing color accents. Motion and color belong exclusively to the stage canvas; the control chrome stays quiet, monochrome, razor-sharp, and immediately readable in dark live-venue conditions.

**Key Characteristics:**
- **Canvas-First Viewport (>82% Stage Dominance)**: Full-bleed `#000000` / `#010102` live canvas occupies the entire viewport; controls float sparingly with translucent smoked-glass surfaces (`rgba(15, 16, 17, 0.82)` or `0.34` for the node patchbay).
- **Zero-Shadow Elevation**: Depth is communicated solely through the four-step Linear dark surface ladder (`#010102` → `#0f1011` → `#141516` → `#18191a`) and `1px solid #23252a` hairlines—never CSS `box-shadow`.
- **Single Chromatic Signal (`#FF5900`)**: Windwings Signal Orange appears strictly on the active workflow step indicator, primary action buttons, and active/hovered fader thumbs.
- **Single Live Status Semantic (`#27a644`)**: Used exclusively for the live camera / phone / OBS signal online indicator dot.
- **Sharp Functional Geometry (`8px / 6px / 4px`)**: Subtly chamfered precision radii replace excessive `9999px` pill shapes.
- **Universal Technical Typography**: `Geist` paired with Chinese CJK system sans (`PingFang SC`, `HarmonyOS Sans SC`) for crisp bilingual labels, and `Geist Mono` (`tabular-nums`) for FPS telemetry, dB/parameter readouts, and node routing IDs.

---

## 2. Color Palette & Roles

### Canvas & Four-Step Surface Ladder
| Token | CSS Variable | Hex / Value | Role |
|---|---|---|---|
| **Stage Void** | `--canvas-pure` | `#000000` | Pure black WebGL canvas void and cinema monitor backdrop |
| **Canvas** | `--canvas` | `#010102` | Base application root (`html`, `body`, `#root`) |
| **Bar Backdrop** | `--canvas-bar` | `#030303` | Top 48px studio bar (`rgba(3, 3, 3, 0.82)` + `blur(12px)`) |
| **Surface 1** | `--surface-1` | `#0f1011` | Primary floating panels & drawer (`rgba(15, 16, 17, 0.82)`, patchbay `0.34`) |
| **Surface 2** | `--surface-2` | `#141516` | Interactive cards, inactive preset cells, hovered rows, raised controls |
| **Surface 3** | `--surface-3` | `#18191a` | Active control segments, pressed tiles, nested sub-toolbars |

### Hairline Borders
| Token | CSS Variable | Hex | Role |
|---|---|---|---|
| **Hairline** | `--hairline` | `#23252a` | Standard `1px` panel, card, bar, and section divider border |
| **Hairline Strong** | `--hairline-strong` | `#34343a` | Focused input borders, hovered card edges, and 2px fader track |

### Text Hierarchy
| Token | CSS Variable | Hex | Role |
|---|---|---|---|
| **Ink** | `--ink` | `#f7f8f8` | Primary headlines, active tab text, numeric parameter values, slider thumb |
| **Ink Muted** | `--ink-muted` | `#d0d6e0` | Secondary readable labels, selected control descriptions |
| **Ink Subtle** | `--ink-subtle` | `#8a8f98` | Section eyebrows, inactive tabs, helper labels, metadata |
| **Ink Tertiary** | `--ink-tertiary` | `#62666d` | Disabled controls, keyboard shortcut hints, quiet telemetry units |

### Brand & Semantic Accents (Strictly Scoped)
| Token | CSS Variable | Hex | Role |
|---|---|---|---|
| **Windwings Accent** | `--accent` | `#FF5900` | **Single chromatic accent**: active workflow indicator, primary CTA fill, fader thumb hover/active/focus |
| **Accent Hover** | `--accent-hover` | `#FF7A2F` | Hovered state of primary `.ww-cta` buttons |
| **Signal Online** | `--ok` | `#27a644` | **Live status dot only**: OBS / Phone / Camera signal online indicator |

### Gradient System
- **None in UI chrome.** No atmospheric gradients, radial glows, or spotlight cards exist on panels or controls. All color and luminance gradients come strictly from the live stage shaders, lighting, and IMAG video feed.

---

## 3. Typography Rules

### Font Families
- **UI Sans (`--font-sans`)**: `'Geist', 'PingFang SC', 'HarmonyOS Sans SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans CJK SC', sans-serif`
- **Technical Mono (`--font-mono`)**: `'Geist Mono', ui-monospace, SFMono-Regular, Menlo, monospace`

### Hierarchy Table
| Role | Family | Size | Weight | Line Height | Letter Spacing | Usage |
|---|---|---|---|---|---|---|
| **Brand Wordmark** | Sans | `12px–13px` | `600` | `1.10` | `0.06em` | `风翮 WINDWINGS` top-bar mark |
| **Section Title** | Sans | `13px–14px` | `500–600` | `1.25` | `-0.01em` | Drawer step headings (`02 // 人像与特效`) |
| **Panel Control / Tab** | Sans | `12px` | `500` | `1.30` | `0` | Workflow step tabs, preset cells, buttons |
| **Body / Parameter Label** | Sans | `11px–12px` | `400–500` | `1.40` | `0` | Fader labels, actor list items, toggles |
| **Eyebrow / Section Tag** | Mono | `10px` | `500` | `1.20` | `0.10em` | Uppercase section dividers (`.ww-eyebrow`) |
| **Telemetry / Readout** | Mono | `10px–11px` | `400–500` | `1.20` | `0` | FPS, frame budget `ms`, slider values (`tabular-nums`) |

### Principles
- **Restrained Weights (`400–600`)**: Never use `700+` heavy bold on dark surfaces; clarity comes from contrast (`#f7f8f8` vs `#8a8f98`) and tight line-height (`1.10–1.40`).
- **Tabular Numerals**: Always apply `tabular-nums` on FPS readouts, latency (`ms`), and slider value readouts so numbers never jitter during 60fps updates.
- **Uppercase Mono Eyebrows**: Micro section labels use `10px` uppercase mono with `+0.10em` tracking to structure dense controls without extra boxes.

---

## 4. Component Stylings

### Top Studio Bar (`TopStudioBar`)
- **Height & Position**: Fixed `48px` (`h-12`), `top-0 left-0 right-0 z-30`.
- **Surface**: `rgba(3, 3, 3, 0.82)` with `backdrop-filter: blur(12px)`, `border-bottom: 1px solid #23252a`, **zero shadow**.
- **Left**: Minimal `2px × 14px` `#FF5900` vertical bar + `风翮 WINDWINGS` wordmark in `#f7f8f8`.
- **Center**: 4 workflow tabs (`01 信号接入`, `02 人像与特效`, `03 舞台与节点`, `04 现场输出`). Inactive text `#8a8f98`; active text `#f7f8f8` with a crisp `2px` `#FF5900` bottom indicator bar.
- **Right**: Live signal badge (`#27a644` dot when online, `#62666d` dot when offline), compact `FPS` mono readout, and quiet icon buttons (`4px` / `6px` radius, `1px` transparent-to-`#23252a` hover border).

### Contextual Workflow Drawer (`WorkflowDrawer` / `.ww-panel`)
- **Surface**: `rgba(15, 16, 17, 0.82)`, `backdrop-filter: blur(16px)`, `border: 1px solid #23252a`, **zero `box-shadow`**.
- **Radius**: `8px` outer panel radius.
- **Structure**: Houses only the active workflow step's controls (`320px–340px` compact width), keeping >82% of the viewport unobstructed.

### Floating Node Patchbay (`NodeGraphDrawer`)
- **Surface**: Ultra-transparent `rgba(15, 16, 17, 0.34)` with subtle blur so the live 3D/IMAG stage remains visible directly behind the node graph.
- **Geometry**: `8px` outer frame, `6px` node cards, `1px solid #23252a` hairlines, **zero `box-shadow`**.
- **Interaction**: Freely draggable header, corner-resizable, explicit close button, toggled via Step 03 (`舞台与节点`).

### Stage Cue Dock (`StageCueDock`)
- **Position**: Fixed bottom-center (`bottom-4 left-1/2 -translate-x-1/2 z-20`).
- **Surface**: `rgba(15, 16, 17, 0.75)` + `backdrop-filter: blur(12px)`, `border: 1px solid #23252a`, `8px` radius, **zero shadow**.
- **Passive Retreat**: `opacity: 0.55` at rest, transitioning to `opacity: 1` on hover so it disappears visually during performance.

### Hardware Fader Slider (`.vj-slider`)
- **Track**: `2px` height, `1px` radius, solid `#34343a` (`--hairline-strong`), **zero background glow**.
- **Thumb**: `6px × 13px` vertical fader cap, `1.5px` radius, `#f7f8f8` (`--ink`) fill with `1px solid #010102` border.
- **Hover / Active / Focus**: Thumb turns `#FF5900` (`--accent`) with **zero `box-shadow` glow**.

### Buttons & Toggle Tiles
- **Primary Action (`.ww-cta`)**: Background `#FF5900`, dark ink `#010102` at weight `600`, `6px` or `8px` radius (`#FF7A2F` on hover). Reserved strictly for primary confirm/trigger actions.
- **Secondary / Tile Control**: Background `#141516` (`--surface-2`), `1px solid #23252a`, text `#d0d6e0` (`#f7f8f8` on hover), `6px` radius.
- **Selected State**: Surface steps up to `#18191a` (`--surface-3`) with `1px solid #34343a` or a minimal `2px` `#FF5900` indicator mark—never flooded orange backgrounds on every tile.

---

## 5. Layout Principles

### Spacing System
- **Base Unit**: `4px`
- **Scale**: `4px` (`xxs`) · `8px` (`xs`) · `12px` (`sm`) · `16px` (`md`) · `24px` (`lg`) · `32px` (`xl`)
- **Panel Padding**: `12px` (`p-3`) to `16px` (`p-4`) inside dense VJ drawers; `8px–10px` gaps between parameter rows.
- **Bar Clearance**: `48px` top bar (`top-0`); floating drawers start at `top-[60px]` (`12px` air gap below top bar) and stop `16px` above bottom edge.

### Border Radius Scale (No Pill Overload)
| Token | Value | Use |
|---|---|---|
| **Micro** | `1.5px` | Hardware fader thumb cap |
| **Sharp** | `4px` | Small icon buttons, badge tags, compact keycap hints |
| **Subtle** | `6px` | Control tiles, preset buttons, node cards, modal inner inputs |
| **Container** | `8px` | Floating drawers, `StageCueDock`, `NodeGraphDrawer`, modal shells |
| **Status Dot Only** | `9999px` | Strictly reserved for `6px` online status dots (`#27a644`) and thin scrollbar thumbs |

### Viewport & Whitespace Philosophy
- **>82% Live Canvas Rule**: On default load (`02 人像与特效`), only the `48px` top bar, one compact contextual drawer, and the low-opacity bottom cue dock appear. No simultaneous left + right + top + bottom multi-panel clutter.
- **Performance Hide (`H` Key)**: Pressing `H` hides 100% of chrome for pure big-screen / LED wall output.

---

## 6. Depth & Elevation

| Level | Treatment | Use |
|---|---|---|
| **Level 0 — Stage Void** | `#000000` / `#010102`, no border, no shadow | Live WebGL/3D canvas & root background |
| **Level 1 — Smoked Glass Chrome** | `rgba(15, 16, 17, 0.82)` (or `0.34` patchbay) + `blur(16px)` + `1px solid #23252a`, **zero shadow** | `WorkflowDrawer`, `StageCueDock`, `NodeGraphDrawer` |
| **Level 2 — Raised Control** | `#141516` (`--surface-2`) + `1px solid #23252a`, **zero shadow** | Parameter groups, preset grid cells, secondary buttons |
| **Level 3 — Active / Nested Surface** | `#18191a` (`--surface-3`) + `1px solid #34343a`, **zero shadow** | Active segments, nested toolbars, modal headers |
| **Level 4 — Focus Ring** | `1px solid #FF5900` border or thumb highlight, **zero blur/glow** | Active workflow step indicator, focused fader thumb |

**Shadow Rule**: **Zero decorative `box-shadow` across the entire application.** Depth is achieved purely via luminance stepping (`#010102` → `#0f1011` → `#141516` → `#18191a`), `backdrop-filter` translucency, and `1px` `#23252a` hairlines.

---

## 7. Do's and Don'ts

### Do
- Keep the live stage canvas visible across **>82%** of the viewport in default studio mode.
- Use `1px solid #23252a` hairlines and the 4-step surface ladder (`#010102` → `#0f1011` → `#141516` → `#18191a`) for all visual separation.
- Reserve `#FF5900` strictly for the active workflow indicator, primary action (`.ww-cta`), and active/hovered fader thumbs.
- Reserve `#27a644` strictly for live signal online status dots.
- Use `8px / 6px / 4px` functional radii across panels, cards, and buttons.
- Use `tabular-nums` monospace (`Geist Mono`) for FPS, latency, and slider parameter readouts.

### Don't
- **Don't use `box-shadow`** on panels, cards, docks, modals, or sliders (no `shadow-xl`, `shadow-2xl`, or neon `box-shadow` glows).
- **Don't scatter `#FF5900`** across secondary badges, inactive borders, or multi-panel backgrounds.
- **Don't introduce secondary chromatic accents** (no cyan/purple/pink decorative UI badges alongside `#FF5900`).
- **Don't overuse `rounded-full` pills** on rectangular buttons, tabs, or preset tiles.
- **Don't stack multiple sidebars simultaneously** on initial load (never show separate left outliner + right inspector + multi-row top bar at once).
- **Don't use heavy `font-bold` (700+)** on dark UI labels.

---

## 8. Responsive Behavior

### Breakpoints & Studio Ergonomics
| Viewport | Width | Behavior |
|---|---|---|
| **Stage Wall / Ultra-Wide** | `≥1440px` | Full `48px` top bar, single contextual drawer (`336px`), `StageCueDock` centered at bottom, >82% live canvas |
| **Laptop Studio** | `1024px–1439px` | Compact `48px` top bar, contextual drawer (`312px–328px`), scrollable `vj-scroll` interior |
| **Compact / Tablet** | `768px–1023px` | Top bar workflow labels tighten; drawer collapsible to 100% canvas view |
| **Mobile Companion** | `<768px` | Simplified signal/preset trigger layout; drawer becomes overlay sheet |

### Touch & Pointer Targets
- Top workflow tabs occupy full `48px` bar height for effortless click/tap switching.
- Control tiles maintain `≥32px` compact desktop height (`≥40px` on touch modals like `PhoneCamModal`).
- Fader tracks remain easy to scrub (`cursor: ew-resize`) with crisp horizontal precision.

---

## 9. Agent Prompt Guide

### Quick Token Reference
- **Canvas**: `--canvas: #010102` (Stage void `#000000`, Top bar `#030303`)
- **Surfaces**: `--surface-1: #0f1011` · `--surface-2: #141516` · `--surface-3: #18191a`
- **Hairlines**: `--hairline: #23252a` · `--hairline-strong: #34343a`
- **Text**: `--ink: #f7f8f8` · `--ink-muted: #d0d6e0` · `--ink-subtle: #8a8f98` · `--ink-tertiary: #62666d`
- **Accents**: `--accent: #FF5900` (hover `#FF7A2F`) · `--ok: #27a644`
- **Radii**: `8px` panels/docks · `6px` cards/tiles/buttons · `4px` icon buttons/tags
- **Shadows**: `none` everywhere

### Example Component Prompts
- **Top Studio Bar**: *"Build a 48px fixed top bar with `bg-[#030303]/82 backdrop-blur-md border-b border-[#23252a]` and zero shadow. Left: `2px × 14px` `#FF5900` bar + `风翮 WINDWINGS` in `#f7f8f8`. Center: 4 workflow tabs with `#8a8f98` inactive text and a `2px` `#FF5900` bottom active indicator. Right: `#27a644` live dot badge, `tabular-nums` FPS readout, and quiet `4px`-radius icon buttons."*
- **Contextual Drawer**: *"Create a right-side contextual drawer using `.ww-panel` (`rgba(15,16,17,0.82)`, `backdrop-filter: blur(16px)`, `1px solid #23252a`, `8px` radius, zero `box-shadow`). Group controls into `10px` uppercase `.ww-eyebrow` sections with `6px`-radius `#141516` tiles and `.vj-slider` faders."*
- **Node Patchbay**: *"Style the floating draggable node graph with `rgba(15,16,17,0.34)` ultra-transparent backdrop, `8px` outer frame, `6px` node cards, `1px solid #23252a` borders, and zero shadows so the stage canvas shows through."*

### Iteration Checklist
1. Verify **zero `box-shadow`** on all panels, cards, docks, and sliders.
2. Confirm `#FF5900` is used **only** for active workflow state, primary CTA, and fader focus.
3. Confirm `#27a644` is used **only** for live signal online status.
4. Check `8px / 6px / 4px` radii—replace stray `rounded-full` buttons with `rounded-[6px]` or `rounded-[4px]`.
5. Measure unobstructed stage canvas area (>82% in default view).
