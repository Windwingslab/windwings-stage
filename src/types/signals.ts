export type SceneId =
  | 'nebula'
  | 'terrain'
  | 'core'
  | 'cloner'
  | 'performer'
  | 'body-emitter'
  | 'stage-rig';

export type PaletteId = 'windwings' | 'cyber' | 'lava' | 'aurora' | 'strobe';

export type AudioSourceMode = 'synth' | 'mic' | 'file';

export type CameraStatus =
  | 'idle'
  | 'loading'
  | 'active'
  | 'fallback-mouse'
  | 'error';

export type ModulationSource =
  | 'bass'
  | 'mid'
  | 'treble'
  | 'energy'
  | 'beat'
  | 'pointerX'
  | 'pointerY'
  | 'pinch'
  | 'lfo';

export const MODULATION_SOURCES: ReadonlyArray<{
  id: ModulationSource;
  label: string;
  shortLabel: string;
  color: string;
}> = [
  { id: 'bass', label: '低频 Bass', shortLabel: 'BASS', color: '#ff2a85' },
  { id: 'mid', label: '中频 Mid', shortLabel: 'MID', color: '#00f5ff' },
  { id: 'treble', label: '高频 Treble', shortLabel: 'HIGH', color: '#a855f7' },
  { id: 'energy', label: '总能量 Energy', shortLabel: 'ENGY', color: '#38bdf8' },
  { id: 'beat', label: '重拍脉冲 Beat', shortLabel: 'BEAT', color: '#fbbf24' },
  { id: 'pointerX', label: '手势/鼠标 X', shortLabel: 'PTR X', color: '#34d399' },
  { id: 'pointerY', label: '手势/鼠标 Y', shortLabel: 'PTR Y', color: '#2dd4bf' },
  { id: 'pinch', label: '捏合/按住 Pinch', shortLabel: 'PINCH', color: '#f472b6' },
  { id: 'lfo', label: 'LFO 振荡器', shortLabel: 'LFO', color: '#c084fc' },
];

export interface PointerSignal {
  /** Normalized X coordinate in [-1, 1] (mirrored for camera) */
  x: number;
  /** Normalized Y coordinate in [-1, 1] (+1 is top) */
  y: number;
  /** Normalized depth in [-1, 1] */
  z: number;
  /** True when mouse button is held or hand is actively tracked */
  active: boolean;
  /** 0.0 = open hand / hover, 1.0 = pinched / mouse pressed */
  pinch: number;
}

/**
 * Unified real-time signal bus shared across Audio, Vision, LFO,
 * Node Graph Evaluator, Three.js Multi-Layer Scenes, Studio/Live HUD,
 * and future hardware adapters (DMX / Art-Net / OSC / MIDI).
 */
export interface LiveSignals {
  bass: number;
  mid: number;
  treble: number;
  energy: number;
  beat: boolean;
  beatIntensity: number;
  manualPulse: number;
  /** Real-time LFO oscillator value in [0, 1] */
  lfo: number;
  frequencyData: Uint8Array<ArrayBuffer>;
  waveformData: Uint8Array<ArrayBuffer>;
  pointer: PointerSignal;
  trackingSource: 'hand' | 'mouse';
  time: number;
  deltaTime: number;
  fps: number;
}

export interface ControlParams {
  gain: number;
  smoothing: number;
  bloomStrength: number;
  speed: number;
  particleSize: number;
}

export const DEFAULT_CONTROL_PARAMS: ControlParams = {
  gain: 1.2,
  smoothing: 0.78,
  bloomStrength: 1.15,
  speed: 1.0,
  particleSize: 1.0,
};

export function createInitialSignals(fftBins = 512): LiveSignals {
  return {
    bass: 0,
    mid: 0,
    treble: 0,
    energy: 0,
    beat: false,
    beatIntensity: 0,
    manualPulse: 0,
    lfo: 0.5,
    frequencyData: new Uint8Array(new ArrayBuffer(fftBins)),
    waveformData: new Uint8Array(new ArrayBuffer(fftBins)),
    pointer: {
      x: 0,
      y: 0,
      z: 0,
      active: false,
      pinch: 0,
    },
    trackingSource: 'mouse',
    time: 0,
    deltaTime: 1 / 60,
    fps: 60,
  };
}

export function getSignalValue(signals: LiveSignals, source: ModulationSource): number {
  switch (source) {
    case 'bass':
      return signals.bass;
    case 'mid':
      return signals.mid;
    case 'treble':
      return signals.treble;
    case 'energy':
      return signals.energy;
    case 'beat':
      return signals.beatIntensity;
    case 'pointerX':
      return signals.pointer.x; // [-1, 1]
    case 'pointerY':
      return signals.pointer.y; // [-1, 1]
    case 'pinch':
      return signals.pointer.pinch;
    case 'lfo':
      return signals.lfo;
  }
}

export interface ExternalSignalAdapter {
  readonly name: string;
  connect(): Promise<void>;
  sync(signals: LiveSignals, params: ControlParams): void;
  dispose(): void;
}
