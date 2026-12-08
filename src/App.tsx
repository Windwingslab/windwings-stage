import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AudioEngine } from './audio/AudioEngine';
import { VisionEngine } from './vision/VisionEngine';
import { StageRenderer, type StageCameraPreset } from './scenes/StageRenderer';
import {
  PERFORMER_FX_STYLES,
  type MattingMode,
  type PerformerFXStyle,
} from './scenes/PerformerMotionScene';
import type { BodyEmitterPreset } from './scenes/BodyParticleEmitterScene';
import { GraphEngine } from './graph/GraphEngine';
import { createDefaultParams, NODE_REGISTRY } from './graph/registry';
import { getPresetById, STAGE_PRESETS } from './graph/presets';
import type {
  DeformerNodeType,
  EvaluatedStageFrame,
  NodeType,
  ParamBinding,
  ParamValue,
  StageGraph,
} from './graph/types';
import { FastFrameGovernor, type FrameTelemetry } from './engine/FastFrameGovernor';
import { PhoneBridgeClient } from './bridge/PhoneBridgeClient';
import { WindwingsCLI } from './cli/WindwingsCLI';
import { TopStudioBar, type WorkflowStep } from './components/TopStudioBar';
import { StageCueDock } from './components/StageCueDock';
import { WorkflowDrawer } from './components/WorkflowDrawer';
import { NodeGraphDrawer } from './components/NodeGraphDrawer';
import { CameraPreview } from './components/CameraPreview';
import { CLITerminalModal } from './components/CLITerminalModal';
import { PhoneCamModal } from './components/PhoneCamModal';
import { ConnectionSettingsModal } from './components/ConnectionSettingsModal';
import type {
  GizmoMode,
  Stage3DActor,
  StageModelKind,
  StageSceneTemplate,
  StudioLightingState,
} from './scenes/Stage3DManager';
import {
  createInitialSignals,
  type AudioSourceMode,
  type CameraStatus,
  type LiveSignals,
  type PaletteId,
} from './types/signals';

const STORAGE_KEY = 'windwings_stage_graph_v13';
const WORKFLOW_STEPS: WorkflowStep[] = ['scene', 'effects', 'nodes', 'output'];

const DEFAULT_STUDIO_LIGHTING: StudioLightingState = {
  iblIntensity: 1.0,
  ambientIntensity: 0.65,
  keyIntensity: 2.4,
  keyColor: '#FFF5EC',
  keyAzimuth: 38,
  keyElevation: 48,
  rimIntensity: 1.8,
  rimColor: '#A8BBD6',
  showGrid: true,
  bgHex: '#060608',
};

declare global {
  interface Window {
    windwingsCLI?: WindwingsCLI;
  }
}

function loadInitialGraph(): StageGraph {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as StageGraph;
      if (parsed && parsed.version === 2 && Array.isArray(parsed.nodes) && parsed.nodes.length > 0) {
        return parsed;
      }
    }
  } catch {
    // Ignore corrupted storage
  }
  return STAGE_PRESETS[0].build();
}

export function App() {
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const signalsRef = useRef<LiveSignals>(createInitialSignals(512));
  const evaluatedFrameRef = useRef<EvaluatedStageFrame | null>(null);
  const stageRef = useRef<StageRenderer | null>(null);
  const audioRef = useRef<AudioEngine | null>(null);
  const visionRef = useRef<VisionEngine | null>(null);
  const graphEngineRef = useRef<GraphEngine>(new GraphEngine());
  const governorRef = useRef<FastFrameGovernor>(new FastFrameGovernor());
  const cliRef = useRef<WindwingsCLI | null>(null);

  const [graph, setGraph] = useState<StageGraph>(() => loadInitialGraph());
  const graphRef = useRef<StageGraph>(graph);
  graphRef.current = graph;

  const [selectedNodeId, setSelectedNodeId] = useState<string>(() => {
    const defNode = graph.nodes.find((n) => NODE_REGISTRY[n.type]?.category === 'deformer');
    const perf = graph.nodes.find((n) => n.type === 'gen-performer');
    const gen = graph.nodes.find((n) => NODE_REGISTRY[n.type]?.category === 'generator');
    return defNode?.id ?? perf?.id ?? gen?.id ?? graph.nodes[0]?.id ?? '';
  });

  const [activeStep, setActiveStep] = useState<WorkflowStep>('scene');
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [connectionModalOpen, setConnectionModalOpen] = useState(false);
  const [showPatchbay, setShowPatchbay] = useState(false);
  const [drawerCollapsed, setDrawerCollapsed] = useState(false);
  const [drawerHeight, setDrawerHeight] = useState(236);
  const [cliOpen, setCliOpen] = useState(false);
  const isStandalonePhoneMode = useMemo(
    () => new URLSearchParams(window.location.search).get('mode') === 'phone',
    []
  );
  const [phoneModalOpen, setPhoneModalOpen] = useState(() => isStandalonePhoneMode);
  const [phoneConnected, setPhoneConnected] = useState(false);
  const [phoneLatencyMs, setPhoneLatencyMs] = useState(0);
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [stageActors, setStageActors] = useState<Stage3DActor[]>([]);
  const [selectedActor, setSelectedActor] = useState<Stage3DActor | null>(null);
  const [gizmoMode, setGizmoMode] = useState<GizmoMode>('translate');
  const [studioLighting, setStudioLighting] = useState<StudioLightingState>(
    DEFAULT_STUDIO_LIGHTING
  );
  const phoneBridgeRef = useRef<PhoneBridgeClient | null>(null);
  const [autoTourActive, setAutoTourActive] = useState(false);
  const [hasCustomMedia, setHasCustomMedia] = useState(false);
  const customMediaUrlRef = useRef<string | null>(null);

  const [telemetry, setTelemetry] = useState<FrameTelemetry>({
    fps: 60,
    avgFrameMs: 1.8,
    p95FrameMs: 3.1,
    renderScale: 0.85,
    targetFps: 60,
    status: 'REALTIME',
  });

  const [audioMode, setAudioMode] = useState<AudioSourceMode>('synth');
  const [audioActive, setAudioActive] = useState(false);
  const [audioFileName, setAudioFileName] = useState<string | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);

  const [cameraStatus, setCameraStatus] = useState<CameraStatus>('idle');
  const [cameraMessage, setCameraMessage] = useState<string | null>(null);
  const [showCameraPreview, setShowCameraPreview] = useState(true);

  const [uiVisible, setUiVisible] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2400);
  }, []);

  const lastAppliedScaleRef = useRef<number | null>(null);
  const lastAppliedFpsRef = useRef<number | null>(null);

  // Debounced localStorage persistence
  useEffect(() => {
    const tid = window.setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(graph));
      } catch {
        // Ignore storage quota errors
      }
    }, 350);
    return () => window.clearTimeout(tid);
  }, [graph]);

  // Guarded renderScale & targetFps synchronization
  useEffect(() => {
    const audioNode = graph.nodes.find((n) => n.type === 'audio-analyzer');
    if (audioNode && audioRef.current) {
      audioRef.current.setGain(Number(audioNode.params.gain ?? 1.25));
      audioRef.current.setSmoothing(Number(audioNode.params.smoothing ?? 0.78));
    }
    const rootNode = graph.nodes.find((n) => n.type === 'stage-root');
    if (rootNode) {
      const targetFps = Number(rootNode.params.targetFps ?? 60);
      if (lastAppliedFpsRef.current !== targetFps) {
        lastAppliedFpsRef.current = targetFps;
        governorRef.current.setTargetFps(targetFps);
      }
      if (typeof rootNode.params.renderScale === 'number') {
        const nextScale = rootNode.params.renderScale;
        if (
          lastAppliedScaleRef.current === null ||
          Math.abs(lastAppliedScaleRef.current - nextScale) >= 0.005
        ) {
          lastAppliedScaleRef.current = nextScale;
          const applied = governorRef.current.setManualRenderScale(nextScale);
          stageRef.current?.setRenderScale(applied);
        }
      }
    }
  }, [graph]);

  // Initialize Three.js StageRenderer, AudioEngine, VisionEngine & 60 FPS governed hot loop (Desktop Stage Only)
  useEffect(() => {
    if (isStandalonePhoneMode) return;
    const container = stageContainerRef.current;
    if (!container) return;

    let stageInstance: StageRenderer | null = null;
    const syncStage3DUI = () => {
      if (!stageInstance) return;
      setStageActors(stageInstance.stage3D.getActors());
      setSelectedActor(stageInstance.stage3D.getSelectedActor());
      setGizmoMode(stageInstance.stage3D.getGizmoMode());
      setStudioLighting(stageInstance.stage3D.getLightingState());
    };

    const stage = new StageRenderer(container, syncStage3DUI);
    stageInstance = stage;
    if (graphRef.current.id === 'preset-plasma-sculpture') {
      stage.stage3D.loadTemplate('plasma-sculpture');
    }
    syncStage3DUI();
    stage.setVideoElement(videoRef.current);
    const audio = new AudioEngine();
    const vision = new VisionEngine();

    stageRef.current = stage;
    audioRef.current = audio;
    visionRef.current = vision;

    const audioNode = graphRef.current.nodes.find((n) => n.type === 'audio-analyzer');
    if (audioNode) {
      audio.setGain(Number(audioNode.params.gain ?? 1.25));
      audio.setSmoothing(Number(audioNode.params.smoothing ?? 0.78));
    }

    const onResize = () => stage.resize();
    window.addEventListener('resize', onResize);

    let rafId = 0;
    let lastTime = performance.now();
    let uiTickCount = 0;

    const loop = (now: number) => {
      rafId = requestAnimationFrame(loop);

      const targetFps = governorRef.current.getTargetFps();
      const elapsedMs = now - lastTime;
      if (targetFps < 58 && elapsedMs < 1000 / targetFps - 1.5) {
        return;
      }

      const frameStart = performance.now();

      const rawDt = elapsedMs / 1000;
      lastTime = now;
      const dt = Math.min(0.05, Math.max(0.001, rawDt));

      const signals = signalsRef.current;
      signals.deltaTime = dt;
      signals.time += dt;
      signals.fps = signals.fps * 0.92 + (1 / dt) * 0.08;

      audio.update(signals, dt);
      vision.update(signals, dt);

      const currentGraph = graphRef.current;
      const frame = graphEngineRef.current.evaluate(currentGraph, signals);
      evaluatedFrameRef.current = frame;

      stage.render(signals, frame, currentGraph.paletteId);

      // FastFrameGovernor hot-loop profiling & adaptive resolution scaling
      const execMs = performance.now() - frameStart;
      const gov = governorRef.current.recordFrameExecMs(execMs, signals.fps);
      if (gov.scaleChanged) {
        stage.setRenderScale(gov.newScale);
      }

      uiTickCount++;
      if (uiTickCount >= 30) {
        uiTickCount = 0;
        setTelemetry(governorRef.current.getTelemetry(signals.fps));
      }
    };

    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      stage.dispose();
      audio.dispose();
      vision.dispose();
      stageRef.current = null;
      audioRef.current = null;
      visionRef.current = null;
    };
  }, [isStandalonePhoneMode]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleSelectPreset = useCallback(
    (presetId: string) => {
      const next = getPresetById(presetId);
      setGraph(next);

      if (presetId === 'preset-empty-studio') {
        stageRef.current?.stage3D.clearAllActors();
      } else if (presetId === 'preset-plasma-sculpture') {
        stageRef.current?.stage3D.loadTemplate('plasma-sculpture');
      }

      const defNode = next.nodes.find((n) => NODE_REGISTRY[n.type]?.category === 'deformer');
      const perf = next.nodes.find((n) => n.type === 'gen-performer');
      const gen = next.nodes.find((n) => NODE_REGISTRY[n.type]?.category === 'generator');
      setSelectedNodeId(defNode?.id ?? perf?.id ?? gen?.id ?? next.nodes[0]?.id ?? '');
      showToast(`已载入工程：${next.name}`);
    },
    [showToast]
  );

  const handleLoadTemplate = useCallback(
    (template: StageSceneTemplate) => {
      if (template === 'empty') {
        stageRef.current?.stage3D.clearAllActors();
        showToast('已清空 3D 场景');
        return;
      }

      if (template === 'windwings-stage') {
        stageRef.current?.stage3D.loadTemplate('windwings-stage');
        showToast('已载入风翮建筑舞台模板');
        return;
      }

      // 'plasma-sculpture': load high-subdiv chrome sphere + studio lights AND ensure def-3d-plasma is active
      stageRef.current?.stage3D.loadTemplate('plasma-sculpture');
      setGraph((prev) => {
        const existing = prev.nodes.find((n) => n.type === 'def-3d-plasma');
        if (existing) {
          setSelectedNodeId(existing.id);
          return {
            ...prev,
            nodes: prev.nodes.map((n) =>
              n.id === existing.id ? { ...n, enabled: true } : n
            ),
          };
        }

        const newId = `def-3d-plasma-${Date.now().toString(36).slice(-4)}`;
        const newNode = {
          id: newId,
          type: 'def-3d-plasma' as const,
          label: NODE_REGISTRY['def-3d-plasma'].name,
          x: 456,
          y: 36,
          enabled: true,
          params: {
            ...createDefaultParams('def-3d-plasma'),
            numSpikesX: 4,
            numSpikesY: 4,
            numSpikesZ: 4,
            spikiness: 1.75,
            animationRate: 1.1,
            displacementAmount: 0.68,
            maxDisplacement: 2.0,
            falloffEnabled: false,
            showFalloffGizmo: false,
            targetScope: 'all-models',
          },
          bindings: {},
        };

        const rootNode = prev.nodes.find((n) => n.type === 'stage-root');
        const nextEdges = rootNode
          ? [
              ...prev.edges,
              {
                id: `e-${newId}-root`,
                fromNodeId: newId,
                toNodeId: rootNode.id,
                kind: 'render' as const,
              },
            ]
          : prev.edges;

        setSelectedNodeId(newId);
        return {
          ...prev,
          nodes: [...prev.nodes, newNode],
          edges: nextEdges,
        };
      });

      showToast('已载入 3D Plasma 雕塑示例（可前往 02 变形与特效 调节尖刺与衰减场）');
    },
    [showToast]
  );

  const handleSelectPalette = useCallback((paletteId: PaletteId) => {
    setGraph((prev) => ({ ...prev, paletteId }));
  }, []);

  const handleMoveNode = useCallback((id: string, x: number, y: number) => {
    setGraph((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => (n.id === id ? { ...n, x, y } : n)),
    }));
  }, []);

  const handleToggleNodeEnabled = useCallback((id: string) => {
    setGraph((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => (n.id === id ? { ...n, enabled: !n.enabled } : n)),
    }));
  }, []);

  const handleUpdateParam = useCallback((nodeId: string, key: string, value: ParamValue) => {
    setGraph((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) =>
        n.id === nodeId ? { ...n, params: { ...n.params, [key]: value } } : n
      ),
    }));
  }, []);

  const handleSetBinding = useCallback(
    (nodeId: string, key: string, binding: ParamBinding | null) => {
      setGraph((prev) => ({
        ...prev,
        nodes: prev.nodes.map((n) => {
          if (n.id !== nodeId) return n;
          const nextBindings = { ...n.bindings };
          if (binding) nextBindings[key] = binding;
          else delete nextBindings[key];
          return { ...n, bindings: nextBindings };
        }),
      }));
    },
    []
  );

  const handleAddNode = useCallback(
    (type: NodeType) => {
      const def = NODE_REGISTRY[type];
      const newId = `${type}-${Date.now().toString(36).slice(-4)}`;

      setGraph((prev) => {
        const sameCatCount = prev.nodes.filter(
          (n) => NODE_REGISTRY[n.type].category === def.category
        ).length;
        const baseX =
          def.category === 'input'
            ? 28
            : def.category === 'generator'
              ? 240
              : def.category === 'deformer'
                ? 460
                : def.category === 'postfx'
                  ? 680
                  : 920;
        const newNode = {
          id: newId,
          type,
          label: def.name,
          x: baseX + (sameCatCount % 2) * 36,
          y: 24 + sameCatCount * 86,
          enabled: true,
          params: createDefaultParams(type),
          bindings: {},
        };

        const rootNode = prev.nodes.find((n) => n.type === 'stage-root');
        const nextEdges = [...prev.edges];
        if (
          rootNode &&
          (def.category === 'generator' ||
            def.category === 'deformer' ||
            def.category === 'postfx')
        ) {
          nextEdges.push({
            id: `e-${newId}-root`,
            fromNodeId: newId,
            toNodeId: rootNode.id,
            kind: 'render',
          });
        }

        return {
          ...prev,
          nodes: [...prev.nodes, newNode],
          edges: nextEdges,
        };
      });

      setSelectedNodeId(newId);
      showToast(`已添加节点：${def.name}`);
    },
    [showToast]
  );

  const handleAddDeformer = useCallback(
    (type: DeformerNodeType) => {
      handleAddNode(type);
    },
    [handleAddNode]
  );

  const handleQuickAddDeformSphere = useCallback(() => {
    const actor = stageRef.current?.stage3D.addNewPrimitive('deform-sphere');
    if (actor) {
      stageRef.current?.stage3D.updateActor(actor.id, {
        position: [0, 0.2, 0],
        color: '#dce6f2',
        metalness: 0.96,
        roughness: 0.12,
      });
      showToast(`已添加高密液态球体：${actor.name}`);
    }
  }, [showToast]);

  // Instant Live IMAG Performer Style & Source switchers (auto-enable or create gen-performer node)
  const ensurePerformerAndSet = useCallback(
    (patch: Record<string, ParamValue>) => {
      setGraph((prev) => {
        const existing = prev.nodes.find((n) => n.type === 'gen-performer');
        if (existing) {
          setSelectedNodeId(existing.id);
          return {
            ...prev,
            nodes: prev.nodes.map((n) =>
              n.id === existing.id
                ? { ...n, enabled: true, params: { ...n.params, ...patch } }
                : n
            ),
          };
        }

        const newId = 'gen-performer';
        const newNode = {
          id: newId,
          type: 'gen-performer' as const,
          label: '第一现场人像特效',
          x: 256,
          y: 22,
          enabled: true,
          params: {
            ...createDefaultParams('gen-performer'),
            ...patch,
          },
          bindings: {
            edgeGlow: { source: 'bass' as const, amount: 0.65 },
            depthExtrude: { source: 'beat' as const, amount: 0.55 },
          },
        };
        const rootNode = prev.nodes.find((n) => n.type === 'stage-root');
        const nextEdges = rootNode
          ? [
              ...prev.edges,
              {
                id: `e-${newId}-root`,
                fromNodeId: newId,
                toNodeId: rootNode.id,
                kind: 'render' as const,
              },
            ]
          : prev.edges;

        setSelectedNodeId(newId);
        return {
          ...prev,
          nodes: [...prev.nodes, newNode],
          edges: nextEdges,
        };
      });
    },
    []
  );

  const handleTogglePerformerLayer = useCallback(() => {
    const existing = graphRef.current.nodes.find((n) => n.type === 'gen-performer');
    if (existing) {
      const nextEnabled = !existing.enabled;
      setGraph((prev) => ({
        ...prev,
        nodes: prev.nodes.map((n) =>
          n.id === existing.id ? { ...n, enabled: nextEnabled } : n
        ),
      }));
      showToast(nextEnabled ? '已开启人像 IMAG 图层' : '已关闭人像 IMAG 图层');
    } else {
      ensurePerformerAndSet({});
      showToast('已开启人像 IMAG 图层');
    }
  }, [ensurePerformerAndSet, showToast]);

  const handleSelectStep = useCallback((step: WorkflowStep) => {
    setActiveStep(step);
    setDrawerOpen(true);
    setShowPatchbay(step === 'nodes');
  }, []);

  const handleUpdatePerformerParam = useCallback(
    (key: string, val: ParamValue) => {
      ensurePerformerAndSet({ [key]: val });
    },
    [ensurePerformerAndSet]
  );

  const handleSelectPerformerStyle = useCallback(
    (style: PerformerFXStyle) => {
      ensurePerformerAndSet({ fxStyle: style });
    },
    [ensurePerformerAndSet]
  );

  const handleSelectPerformerSource = useCallback(
    (source: string) => {
      ensurePerformerAndSet({ sourceMode: source });
    },
    [ensurePerformerAndSet]
  );

  const handleChangeMattingMode = useCallback((mode: MattingMode) => {
    setGraph((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => {
        if (n.type === 'fx-depth-channel' || n.type === 'gen-performer') {
          return { ...n, enabled: true, params: { ...n.params, mattingMode: mode } };
        }
        return n;
      }),
    }));
  }, []);

  const handleChangeBgRemoval = useCallback((val: number) => {
    setGraph((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => {
        if (n.type === 'fx-depth-channel' || n.type === 'gen-performer') {
          return { ...n, params: { ...n.params, bgRemoval: val } };
        }
        return n;
      }),
    }));
  }, []);

  const handleChangeEmitterPreset = useCallback((preset: BodyEmitterPreset) => {
    setGraph((prev) => {
      const existing = prev.nodes.find((n) => n.type === 'gen-body-emitter');
      if (existing) {
        return {
          ...prev,
          nodes: prev.nodes.map((n) =>
            n.id === existing.id
              ? { ...n, enabled: true, params: { ...n.params, emitterPreset: preset } }
              : n
          ),
        };
      }
      const newId = 'gen-body-emitter';
      const newNode = {
        id: newId,
        type: 'gen-body-emitter' as const,
        label: '人体连续粒子发射器',
        x: 242,
        y: 108,
        enabled: true,
        params: {
          ...createDefaultParams('gen-body-emitter'),
          emitterPreset: preset,
        },
        bindings: {},
      };
      const rootNode = prev.nodes.find((n) => n.type === 'stage-root');
      const nextEdges = rootNode
        ? [
            ...prev.edges,
            {
              id: `e-${newId}-root`,
              fromNodeId: newId,
              toNodeId: rootNode.id,
              kind: 'render' as const,
            },
          ]
        : prev.edges;
      return {
        ...prev,
        nodes: [...prev.nodes, newNode],
        edges: nextEdges,
      };
    });
  }, []);

  const handleChangeEmitterRate = useCallback((rate: number) => {
    setGraph((prev) => {
      const existing = prev.nodes.find((n) => n.type === 'gen-body-emitter');
      if (existing) {
        return {
          ...prev,
          nodes: prev.nodes.map((n) =>
            n.id === existing.id
              ? { ...n, enabled: true, params: { ...n.params, emissionRate: rate } }
              : n
          ),
        };
      }
      const newId = 'gen-body-emitter';
      const newNode = {
        id: newId,
        type: 'gen-body-emitter' as const,
        label: '人体连续粒子发射器',
        x: 242,
        y: 108,
        enabled: true,
        params: {
          ...createDefaultParams('gen-body-emitter'),
          emissionRate: rate,
        },
        bindings: {},
      };
      const rootNode = prev.nodes.find((n) => n.type === 'stage-root');
      const nextEdges = rootNode
        ? [
            ...prev.edges,
            {
              id: `e-${newId}-root`,
              fromNodeId: newId,
              toNodeId: rootNode.id,
              kind: 'render' as const,
            },
          ]
        : prev.edges;
      return {
        ...prev,
        nodes: [...prev.nodes, newNode],
        edges: nextEdges,
      };
    });
  }, []);

  const handleUpdateRootParam = useCallback((key: string, val: number) => {
    setGraph((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) =>
        n.type === 'stage-root' ? { ...n, params: { ...n.params, [key]: val } } : n
      ),
    }));
  }, []);

  const handleToggleAbSplit = useCallback(() => {
    const perf = graphRef.current.nodes.find((n) => n.type === 'gen-performer');
    const cur = Number(perf?.params.abSplit ?? 0);
    const next = cur > 0.1 ? 0.0 : 0.48;
    ensurePerformerAndSet({ abSplit: next });
    showToast(next > 0 ? '已开启 A/B 原画与特效分屏对比' : '已关闭 A/B 分屏对比');
  }, [ensurePerformerAndSet, showToast]);

  const handleUploadPerformerMedia = useCallback(
    (file: File) => {
      if (customMediaUrlRef.current) {
        URL.revokeObjectURL(customMediaUrlRef.current);
      }
      const url = URL.createObjectURL(file);
      customMediaUrlRef.current = url;

      if (file.type.startsWith('video/')) {
        const vid = document.createElement('video');
        vid.src = url;
        vid.loop = true;
        vid.muted = true;
        vid.playsInline = true;
        void vid.play();
        stageRef.current?.setCustomMediaElement(vid);
      } else {
        const img = new Image();
        img.src = url;
        stageRef.current?.setCustomMediaElement(img);
      }

      setHasCustomMedia(true);
      ensurePerformerAndSet({ sourceMode: 'custom' });
      showToast(`已载入人像素材：${file.name}`);
    },
    [ensurePerformerAndSet, showToast]
  );

  // Auto-Tour timer cycling through all 8 Notch IMAG Performer styles every 4.2s
  useEffect(() => {
    if (!autoTourActive) return;
    let idx = PERFORMER_FX_STYLES.findIndex(
      (s) =>
        s.id ===
        (graphRef.current.nodes.find((n) => n.type === 'gen-performer')?.params.fxStyle ??
          'aura')
    );
    const timer = window.setInterval(() => {
      idx = (idx + 1) % PERFORMER_FX_STYLES.length;
      const nextStyle = PERFORMER_FX_STYLES[idx];
      if (nextStyle) {
        ensurePerformerAndSet({ fxStyle: nextStyle.id });
      }
    }, 4200);
    return () => window.clearInterval(timer);
  }, [autoTourActive, ensurePerformerAndSet]);

  const handleDeleteNode = useCallback((id: string) => {
    setGraph((prev) => {
      const target = prev.nodes.find((n) => n.id === id);
      if (!target || !NODE_REGISTRY[target.type].removable) return prev;
      return {
        ...prev,
        nodes: prev.nodes.filter((n) => n.id !== id),
        edges: prev.edges.filter((e) => e.fromNodeId !== id && e.toNodeId !== id),
      };
    });
    setSelectedNodeId((prev) => (prev === id ? 'root' : prev));
  }, []);

  const handleConnectNodes = useCallback((fromId: string, toId: string) => {
    setGraph((prev) => {
      const fromNode = prev.nodes.find((n) => n.id === fromId);
      if (!fromNode) return prev;
      const kind =
        NODE_REGISTRY[fromNode.type].category === 'input' ? 'modulation' : 'render';
      const exists = prev.edges.some(
        (e) => e.fromNodeId === fromId && e.toNodeId === toId && e.kind === kind
      );
      if (exists) return prev;
      return {
        ...prev,
        edges: [
          ...prev.edges,
          { id: `e-${fromId}-${toId}-${Date.now()}`, fromNodeId: fromId, toNodeId: toId, kind },
        ],
      };
    });
  }, []);

  const syncAudioStatus = useCallback((status: ReturnType<AudioEngine['getStatus']>) => {
    setAudioMode(status.mode);
    setAudioActive(status.isActive);
    setAudioFileName(status.fileName);
    setAudioError(status.error);
  }, []);

  const handleStartSynth = useCallback(async () => {
    if (!audioRef.current) return;
    syncAudioStatus(await audioRef.current.startSynth());
  }, [syncAudioStatus]);

  const handleStartMic = useCallback(async () => {
    if (!audioRef.current) return;
    syncAudioStatus(await audioRef.current.startMicrophone());
  }, [syncAudioStatus]);

  const handleUploadAudio = useCallback(
    async (file: File) => {
      if (!audioRef.current) return;
      syncAudioStatus(await audioRef.current.loadAndPlayFile(file));
    },
    [syncAudioStatus]
  );

  const handleToggleAudioPlay = useCallback(async () => {
    if (!audioRef.current) return;
    syncAudioStatus(await audioRef.current.togglePlayback());
  }, [syncAudioStatus]);

  const handleRefreshVideoDevices = useCallback(async () => {
    const vision = visionRef.current;
    if (!vision) return;
    const list = await vision.listVideoDevices();
    setVideoDevices(list);
  }, []);

  const switchExistingPerformerSourceIfEnabled = useCallback((sourceMode: string) => {
    const existing = graphRef.current.nodes.find(
      (n) => n.type === 'gen-performer' && n.enabled
    );
    if (!existing) return false;
    setGraph((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) =>
        n.id === existing.id
          ? { ...n, params: { ...n.params, sourceMode } }
          : n
      ),
    }));
    return true;
  }, []);

  const handleSelectCameraDevice = useCallback(
    async (deviceId?: string, silentAutoConnect = false) => {
      const vision = visionRef.current;
      const videoEl = videoRef.current;
      if (!vision || !videoEl) return;

      setCameraStatus('loading');
      setCameraMessage('正在直连视频设备 (OBS 虚拟相机 / 60FPS 零延迟)…');
      const next = await vision.startCamera(videoEl, deviceId);
      stageRef.current?.setVideoElement(videoEl);
      setCameraStatus(next.status);
      setCameraMessage(next.message);
      if (next.status === 'active') {
        stageRef.current?.setRemotePhoneBitmap(null);
        setPhoneConnected(false);
        void phoneBridgeRef.current?.sendControl({ stop: true });
        if (silentAutoConnect) {
          switchExistingPerformerSourceIfEnabled('auto');
        } else {
          ensurePerformerAndSet({ sourceMode: 'auto' });
          if (next.message) showToast(next.message);
        }
      } else if (phoneConnected) {
        setCameraStatus('active');
        setCameraMessage('已通过 OBS 零权限高速通道直连实时画面');
        if (silentAutoConnect) {
          switchExistingPerformerSourceIfEnabled('auto');
        } else {
          ensurePerformerAndSet({ sourceMode: 'auto' });
          showToast('已通过 OBS 零权限高速通道直连实时画面');
        }
      } else if (!silentAutoConnect && next.message) {
        showToast(next.message);
      }
      void handleRefreshVideoDevices();
    },
    [
      ensurePerformerAndSet,
      handleRefreshVideoDevices,
      phoneConnected,
      showToast,
      switchExistingPerformerSourceIfEnabled,
    ]
  );

  const handleStartScreenCapture = useCallback(async () => {
    const vision = visionRef.current;
    const videoEl = videoRef.current;
    if (!vision || !videoEl) return;

    const next = await vision.startScreenCapture(videoEl);
    stageRef.current?.setVideoElement(videoEl);
    setCameraStatus(next.status);
    setCameraMessage(next.message);
    if (next.status === 'active') {
      stageRef.current?.setRemotePhoneBitmap(null);
      setPhoneConnected(false);
      void phoneBridgeRef.current?.sendControl({ stop: true });
      ensurePerformerAndSet({ sourceMode: 'auto' });
    }
    if (next.message) showToast(next.message);
  }, [ensurePerformerAndSet, showToast]);

  const handleToggleCamera = useCallback(async () => {
    const vision = visionRef.current;
    const videoEl = videoRef.current;
    if (!vision || !videoEl) return;

    if (cameraStatus === 'active' || cameraStatus === 'loading') {
      const next = vision.stopCamera();
      setCameraStatus(next.status);
      setCameraMessage(next.message);
    } else {
      setCameraStatus('loading');
      setCameraMessage('正在直连 OBS 虚拟摄像机 / 实时人像管线…');
      const next = await vision.startCamera(videoEl);
      stageRef.current?.setVideoElement(videoEl);
      setCameraStatus(next.status);
      setCameraMessage(next.message);
      if (next.status === 'active') {
        stageRef.current?.setRemotePhoneBitmap(null);
        setPhoneConnected(false);
        void phoneBridgeRef.current?.sendControl({ stop: true });
        ensurePerformerAndSet({ sourceMode: 'auto' });
        if (next.message) showToast(next.message);
      } else if (phoneConnected) {
        setCameraStatus('active');
        setCameraMessage('已通过 OBS 零权限高速通道直连实时画面');
        ensurePerformerAndSet({ sourceMode: 'auto' });
        showToast('已通过 OBS 零权限高速通道直连实时画面');
      } else if (next.message) {
        showToast(next.message);
      }
    }
  }, [cameraStatus, ensurePerformerAndSet, phoneConnected, showToast]);

  // Auto-connect OBS Virtual Camera silently on page load (never injects performer into empty scene)
  useEffect(() => {
    if (isStandalonePhoneMode) return;
    let cancelled = false;
    const tryAutoConnectOBS = async () => {
      if (!navigator.mediaDevices?.enumerateDevices) return;
      try {
        const devs = await navigator.mediaDevices.enumerateDevices();
        if (cancelled) return;
        const obsDev = devs.find(
          (d) => d.kind === 'videoinput' && /OBS/i.test(d.label)
        );
        if (obsDev && obsDev.deviceId) {
          await handleSelectCameraDevice(obsDev.deviceId, true);
        }
      } catch {
        // Ignore auto-connect error if permission not yet granted
      }
    };
    const timer = window.setTimeout(() => void tryAutoConnectOBS(), 450);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isStandalonePhoneMode]);

  const handleTriggerPulse = useCallback(() => {
    audioRef.current?.triggerManualPulse();
  }, []);

  // Bind CLI-Anything global harness (`window.windwingsCLI`)
  useEffect(() => {
    const cli = new WindwingsCLI({
      getGraph: () => graphRef.current,
      getSignals: () => signalsRef.current,
      getTelemetry: () => governorRef.current.getTelemetry(signalsRef.current.fps),
      selectPreset: handleSelectPreset,
      selectPalette: handleSelectPalette,
      setPerformerStyle: handleSelectPerformerStyle,
      setPerformerSource: handleSelectPerformerSource,
      updateNodeParam: handleUpdateParam,
      toggleNode: handleToggleNodeEnabled,
      addNode: handleAddNode,
      startSynth: () => void handleStartSynth(),
      startMic: () => void handleStartMic(),
      toggleAudio: () => void handleToggleAudioPlay(),
      toggleCamera: () => void handleToggleCamera(),
      triggerPulse: handleTriggerPulse,
    });
    cliRef.current = cli;
    window.windwingsCLI = cli;
    return () => {
      delete window.windwingsCLI;
    };
  }, [
    handleAddNode,
    handleSelectPalette,
    handleSelectPerformerSource,
    handleSelectPerformerStyle,
    handleSelectPreset,
    handleStartMic,
    handleStartSynth,
    handleToggleAudioPlay,
    handleToggleCamera,
    handleToggleNodeEnabled,
    handleTriggerPulse,
    handleUpdateParam,
  ]);

  const handleExportJson = useCallback(() => {
    const blob = new Blob([JSON.stringify(graphRef.current, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${graphRef.current.id || 'windwings-stage'}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('已导出工程 JSON 文件');
  }, [showToast]);

  const handleImportJson = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const parsed = JSON.parse(text) as StageGraph;
        if (!parsed || !Array.isArray(parsed.nodes)) {
          throw new Error('无效的工程结构');
        }
        setGraph(parsed);
        setSelectedNodeId(parsed.nodes[0]?.id ?? '');
        showToast(`已导入工程：${parsed.name || file.name}`);
      } catch {
        showToast('工程导入失败：JSON 格式无效');
      }
    },
    [showToast]
  );

  const handleToggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen denial
    }
  }, []);

  // Start PhoneBridgeClient receiver; update green dot cleanly, NEVER auto-inject gen-performer into empty studio!
  useEffect(() => {
    const bridge = new PhoneBridgeClient();
    phoneBridgeRef.current = bridge;

    if (isStandalonePhoneMode) {
      return () => {
        bridge.stopSender(false);
      };
    }

    let announcedConnection = false;
    let lastPhoneConnected = false;
    let lastLatencyUiUpdate = 0;
    let lastDisplayedLatency = -1;
    bridge.startReceiver(
      (bitmap, ageMs, control) => {
        if (bitmap) {
          stageRef.current?.setRemotePhoneBitmap(bitmap);
          if (!lastPhoneConnected) {
            lastPhoneConnected = true;
            setPhoneConnected(true);
          }
          const now = performance.now();
          const clampedAge = Math.min(999, Math.max(4, Math.round(ageMs)));
          if (
            now - lastLatencyUiUpdate >= 500 &&
            Math.abs(clampedAge - lastDisplayedLatency) >= 2
          ) {
            lastLatencyUiUpdate = now;
            lastDisplayedLatency = clampedAge;
            setPhoneLatencyMs(clampedAge);
          }
          if (!announcedConnection) {
            announcedConnection = true;
            const switched = switchExistingPerformerSourceIfEnabled('phone');
            if (switched) {
              showToast('手机无线图传在线，已自动切换至手机人像源');
            }
          }
          if (Math.abs(control.pointerX) > 0.001 || Math.abs(control.pointerY) > 0.001) {
            signalsRef.current.pointer.x = control.pointerX;
            signalsRef.current.pointer.y = control.pointerY;
            signalsRef.current.pointer.active = true;
          }
        } else {
          stageRef.current?.setRemotePhoneBitmap(null);
          if (lastPhoneConnected) {
            lastPhoneConnected = false;
            setPhoneConnected(false);
          }
          announcedConnection = false;
        }
      },
      (remoteStyle) => {
        handleSelectPerformerStyle(remoteStyle);
      },
      () => {
        handleTriggerPulse();
      }
    );

    return () => {
      bridge.stopReceiver();
      bridge.stopSender(false);
    };
  }, [
    handleSelectPerformerStyle,
    handleTriggerPulse,
    isStandalonePhoneMode,
    showToast,
    switchExistingPerformerSourceIfEnabled,
  ]);

  // Global hotkeys: 1-6 presets, Alt+1/2/3/4 workflow steps, Tab cycle steps, W/E/R gizmo, ` CLI, H UI, F Fullscreen, Space Pulse
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.altKey) {
        if (e.code === 'Digit1' || e.key === '1') {
          e.preventDefault();
          handleSelectStep('scene');
          return;
        }
        if (e.code === 'Digit2' || e.key === '2') {
          e.preventDefault();
          handleSelectStep('effects');
          return;
        }
        if (e.code === 'Digit3' || e.key === '3') {
          e.preventDefault();
          handleSelectStep('nodes');
          return;
        }
        if (e.code === 'Digit4' || e.key === '4') {
          e.preventDefault();
          handleSelectStep('output');
          return;
        }
      }

      if (!e.altKey && !e.metaKey && !e.ctrlKey && e.key >= '1' && e.key <= '6') {
        const idx = Number(e.key) - 1;
        const preset = STAGE_PRESETS[idx];
        if (preset) handleSelectPreset(preset.id);
      } else if (e.key === 'w' || e.key === 'W') {
        stageRef.current?.stage3D.setGizmoMode('translate');
      } else if (e.key === 'e' || e.key === 'E') {
        stageRef.current?.stage3D.setGizmoMode('rotate');
      } else if (e.key === 'r' || e.key === 'R') {
        stageRef.current?.stage3D.setGizmoMode('scale');
      } else if (e.key === 'Escape') {
        if (connectionModalOpen) {
          setConnectionModalOpen(false);
        } else {
          stageRef.current?.stage3D.selectActor(null);
        }
      } else if (e.key === 'Tab') {
        e.preventDefault();
        if (e.shiftKey) {
          setDrawerOpen((v) => !v);
        } else {
          const idx = WORKFLOW_STEPS.indexOf(activeStep);
          const nextStep = WORKFLOW_STEPS[(idx + 1) % WORKFLOW_STEPS.length];
          handleSelectStep(nextStep);
        }
      } else if (e.key === '`' || (e.key === 'k' && (e.metaKey || e.ctrlKey))) {
        e.preventDefault();
        setCliOpen((v) => !v);
      } else if (e.key === 'h' || e.key === 'H') {
        setUiVisible((v) => !v);
      } else if (e.key === 'f' || e.key === 'F') {
        void handleToggleFullscreen();
      } else if (e.code === 'Space') {
        e.preventDefault();
        handleTriggerPulse();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeStep,
    connectionModalOpen,
    handleSelectPreset,
    handleSelectStep,
    handleToggleFullscreen,
    handleTriggerPulse,
  ]);

  const selectedNode = useMemo(
    () => graph.nodes.find((n) => n.id === selectedNodeId) ?? graph.nodes[0] ?? null,
    [graph.nodes, selectedNodeId]
  );

  const deformerNodes = useMemo(
    () => graph.nodes.filter((n) => NODE_REGISTRY[n.type]?.category === 'deformer'),
    [graph.nodes]
  );

  const performerNode = useMemo(
    () => graph.nodes.find((n) => n.type === 'gen-performer') ?? null,
    [graph.nodes]
  );
  const depthNode = useMemo(
    () => graph.nodes.find((n) => n.type === 'fx-depth-channel') ?? null,
    [graph.nodes]
  );
  const emitterNode = useMemo(
    () => graph.nodes.find((n) => n.type === 'gen-body-emitter') ?? null,
    [graph.nodes]
  );
  const rootNode = useMemo(
    () => graph.nodes.find((n) => n.type === 'stage-root') ?? null,
    [graph.nodes]
  );

  const performerEnabled = Boolean(performerNode?.enabled);
  const activePerformerStyle = (performerNode?.params.fxStyle ?? 'aura') as PerformerFXStyle;
  const activePerformerSource = String(performerNode?.params.sourceMode ?? 'auto');
  const activeMattingMode = String(
    depthNode?.params.mattingMode ?? performerNode?.params.mattingMode ?? 'ai-cutout'
  ) as MattingMode;
  const activeBgRemoval = Number(
    depthNode?.params.bgRemoval ?? performerNode?.params.bgRemoval ?? 0.95
  );
  const activeEmitterPreset = String(
    emitterNode?.params.emitterPreset ?? 'ember-stream'
  ) as BodyEmitterPreset;
  const activeEmitterRate = Number(emitterNode?.params.emissionRate ?? 1.15);
  const activeGlobalDensity = Number(rootNode?.params.globalParticleDensity ?? 1.0);
  const activeRenderScale = Number(rootNode?.params.renderScale ?? telemetry.renderScale);
  const activeTargetFps = Number(rootNode?.params.targetFps ?? telemetry.targetFps);
  const abSplitActive = Number(performerNode?.params.abSplit ?? 0) > 0.1;

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    if (file.type.startsWith('audio/')) {
      void handleUploadAudio(file);
    } else if (file.type.startsWith('video/') || file.type.startsWith('image/')) {
      handleUploadPerformerMedia(file);
    } else if (/\.(glb|gltf)$/i.test(file.name)) {
      if (stageRef.current) {
        void stageRef.current.stage3D.importGLTFFile(file).then((a) => {
          showToast(`已导入 3D 模型：${a.name}`);
        });
      }
    } else if (file.name.endsWith('.json')) {
      void handleImportJson(file);
    }
  };

  // Mobile Phone Companion Mode (?mode=phone)
  if (isStandalonePhoneMode) {
    return (
      <PhoneCamModal
        open={true}
        standalonePhonePage={true}
        bridge={phoneBridgeRef.current}
        phoneConnected={phoneConnected}
        phoneLatencyMs={phoneLatencyMs}
        activeStyle={activePerformerStyle}
        videoDevices={videoDevices}
        onRefreshDevices={() => {}}
        onSelectCameraDevice={() => {}}
        onStartScreenCapture={() => {}}
        onClose={() => {}}
      />
    );
  }

  return (
    <div
      className="relative w-screen h-screen overflow-hidden bg-[#030303]"
      onDragOver={(e) => {
        e.preventDefault();
        if (!isDraggingFile) setIsDraggingFile(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDraggingFile(false);
      }}
      onDrop={handleDrop}
    >
      {/* Fullscreen Three.js Multi-Layer WebGL Stage Canvas */}
      <div ref={stageContainerRef} className="fixed inset-0 z-0" />

      {/* Drag & Drop Overlay */}
      {isDraggingFile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#030303]/85 border-2 border-dashed border-[#FF5900] pointer-events-none">
          <div className="px-6 py-4 rounded-[8px] bg-[#0f1011] border border-[#FF5900] text-[#f7f8f8] text-sm font-medium">
            松开鼠标即可加载 3D 模型（.GLB/.GLTF）、音频（MP3/WAV）、人像素材或工程（JSON）
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toast && uiVisible && (
        <div className="fixed top-[60px] left-1/2 -translate-x-1/2 z-40 px-3 py-1 rounded-[6px] bg-[#0f1011]/95 border border-[#23252a] text-[11px] font-mono text-[#f7f8f8] pointer-events-none">
          {toast}
        </div>
      )}

      {/* Bottom-Left Camera PIP Preview */}
      <CameraPreview
        videoRef={videoRef}
        visionRef={visionRef}
        cameraStatus={cameraStatus}
        visible={showCameraPreview}
        uiVisible={uiVisible}
      />

      {uiVisible && (
        <>
          <TopStudioBar
            activeStep={activeStep}
            drawerOpen={drawerOpen}
            isFullscreen={isFullscreen}
            phoneConnected={phoneConnected}
            phoneLatencyMs={phoneLatencyMs}
            cameraStatus={cameraStatus}
            audioActive={audioActive}
            telemetry={telemetry}
            onSelectStep={handleSelectStep}
            onOpenConnectionSettings={() => setConnectionModalOpen(true)}
            onToggleDrawer={() => setDrawerOpen((v) => !v)}
            onToggleUiVisible={() => setUiVisible(false)}
            onToggleFullscreen={() => void handleToggleFullscreen()}
          />

          <StageCueDock
            visible={uiVisible && !showPatchbay}
            activePresetId={graph.id}
            abSplitActive={abSplitActive}
            onSelectPreset={handleSelectPreset}
            onToggleAbSplit={handleToggleAbSplit}
            onTriggerPulse={handleTriggerPulse}
          />

          <WorkflowDrawer
            activeStep={activeStep}
            drawerOpen={drawerOpen}
            onToggleDrawer={() => setDrawerOpen((v) => !v)}
            stageActors={stageActors}
            selectedActor={selectedActor}
            gizmoMode={gizmoMode}
            studioLighting={studioLighting}
            onSelectActor={(id) => stageRef.current?.stage3D.selectActor(id)}
            onChangeGizmoMode={(m) => stageRef.current?.stage3D.setGizmoMode(m)}
            onAddPrimitive={(kind: StageModelKind) => {
              const a = stageRef.current?.stage3D.addNewPrimitive(kind);
              if (a) showToast(`已添加 3D 对象：${a.name}`);
            }}
            onImportGLTF={(file) => {
              if (!stageRef.current) return;
              void stageRef.current.stage3D
                .importGLTFFile(file)
                .then((a) => showToast(`已导入 3D 模型：${a.name}`))
                .catch(() => showToast('3D 模型解析失败，请确认是有效的 .glb/.gltf 文件'));
            }}
            onUpdateActor={(id, patch) => stageRef.current?.stage3D.updateActor(id, patch)}
            onDuplicateActor={(id) => {
              const cloned = stageRef.current?.stage3D.duplicateActor(id);
              if (cloned) showToast(`已复制对象：${cloned.name}`);
            }}
            onDeleteActor={(id) => stageRef.current?.stage3D.deleteActor(id)}
            onLoadTemplate={handleLoadTemplate}
            onUpdateLighting={(patch) => stageRef.current?.stage3D.updateLighting(patch)}
            onSetCameraPreset={(preset: StageCameraPreset) =>
              stageRef.current?.setCameraPreset(preset)
            }
            deformerNodes={deformerNodes}
            selectedNodeId={selectedNode?.id ?? ''}
            onAddDeformer={handleAddDeformer}
            onQuickAddDeformSphere={handleQuickAddDeformSphere}
            performerEnabled={performerEnabled}
            onTogglePerformerLayer={handleTogglePerformerLayer}
            onOpenConnectionSettings={() => setConnectionModalOpen(true)}
            mattingMode={activeMattingMode}
            bgRemoval={activeBgRemoval}
            activePerformerStyle={activePerformerStyle}
            performerParams={performerNode?.params ?? {}}
            abSplitActive={abSplitActive}
            autoTourActive={autoTourActive}
            emitterPreset={activeEmitterPreset}
            globalDensity={activeGlobalDensity}
            emitterRate={activeEmitterRate}
            onChangeMattingMode={handleChangeMattingMode}
            onChangeBgRemoval={handleChangeBgRemoval}
            onSelectPerformerStyle={handleSelectPerformerStyle}
            onUpdatePerformerParam={handleUpdatePerformerParam}
            onToggleAbSplit={handleToggleAbSplit}
            onToggleAutoTour={() => setAutoTourActive((v) => !v)}
            onChangeEmitterPreset={handleChangeEmitterPreset}
            onChangeGlobalDensity={(v) => handleUpdateRootParam('globalParticleDensity', v)}
            onChangeEmitterRate={handleChangeEmitterRate}
            showPatchbay={showPatchbay}
            onTogglePatchbay={() => setShowPatchbay((v) => !v)}
            nodes={graph.nodes}
            selectedNode={selectedNode}
            evaluatedFrameRef={evaluatedFrameRef}
            onSelectNode={setSelectedNodeId}
            onUpdateParam={handleUpdateParam}
            onSetBinding={handleSetBinding}
            onToggleNodeEnabled={handleToggleNodeEnabled}
            onDeleteNode={handleDeleteNode}
            telemetry={telemetry}
            renderScale={activeRenderScale}
            targetFps={activeTargetFps}
            activePresetId={graph.id}
            paletteId={graph.paletteId}
            signalsRef={signalsRef}
            onChangeTargetFps={(v) => handleUpdateRootParam('targetFps', v)}
            onChangeRenderScale={(v) => handleUpdateRootParam('renderScale', v)}
            onSelectPreset={handleSelectPreset}
            onSelectPalette={handleSelectPalette}
            onExportJson={handleExportJson}
            onImportJson={(f) => void handleImportJson(f)}
            onResetCamera={() => stageRef.current?.setCameraPreset('reset')}
            onOpenCLI={() => setCliOpen(true)}
            onToggleUiVisible={() => setUiVisible(false)}
          />

          {showPatchbay && (
            <NodeGraphDrawer
              graph={graph}
              selectedNodeId={selectedNode?.id ?? ''}
              collapsed={drawerCollapsed}
              height={drawerHeight}
              onSelectNode={setSelectedNodeId}
              onMoveNode={handleMoveNode}
              onToggleNodeEnabled={handleToggleNodeEnabled}
              onAddNode={handleAddNode}
              onDeleteNode={handleDeleteNode}
              onConnectNodes={handleConnectNodes}
              onToggleCollapsed={() => setDrawerCollapsed((v) => !v)}
              onResizeHeight={setDrawerHeight}
              onClose={() => setShowPatchbay(false)}
            />
          )}

          <ConnectionSettingsModal
            open={connectionModalOpen}
            onClose={() => setConnectionModalOpen(false)}
            phoneConnected={phoneConnected}
            phoneLatencyMs={phoneLatencyMs}
            cameraStatus={cameraStatus}
            cameraMessage={cameraMessage}
            showCameraPreview={showCameraPreview}
            hasCustomMedia={hasCustomMedia}
            activePerformerSource={activePerformerSource}
            performerEnabled={performerEnabled}
            onOpenPhoneModal={() => setPhoneModalOpen(true)}
            onToggleCamera={() => void handleToggleCamera()}
            onStartScreenCapture={() => void handleStartScreenCapture()}
            onUploadPerformerMedia={handleUploadPerformerMedia}
            onSelectPerformerSource={handleSelectPerformerSource}
            onToggleCameraPreview={() => setShowCameraPreview((v) => !v)}
            onTogglePerformerLayer={handleTogglePerformerLayer}
            audioMode={audioMode}
            audioActive={audioActive}
            audioFileName={audioFileName}
            audioError={audioError}
            signalsRef={signalsRef}
            paletteId={graph.paletteId}
            onToggleAudioPlay={() => void handleToggleAudioPlay()}
            onStartSynth={() => void handleStartSynth()}
            onStartMic={() => void handleStartMic()}
            onUploadAudio={(f) => void handleUploadAudio(f)}
          />

          <CLITerminalModal
            open={cliOpen}
            cli={cliRef.current}
            onClose={() => setCliOpen(false)}
          />

          <PhoneCamModal
            open={phoneModalOpen}
            bridge={phoneBridgeRef.current}
            phoneConnected={phoneConnected}
            phoneLatencyMs={phoneLatencyMs}
            activeStyle={activePerformerStyle}
            videoDevices={videoDevices}
            onRefreshDevices={() => void handleRefreshVideoDevices()}
            onSelectCameraDevice={(id) => void handleSelectCameraDevice(id, false)}
            onStartScreenCapture={() => void handleStartScreenCapture()}
            onClose={() => setPhoneModalOpen(false)}
          />
        </>
      )}
    </div>
  );
}

export default App;
