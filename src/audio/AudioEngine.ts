import type { AudioSourceMode, LiveSignals } from '../types/signals';
import { fastWasmKernel } from '../engine/FastWasmKernel';
import { BuiltInSynth } from './BuiltInSynth';

export interface AudioStatusInfo {
  mode: AudioSourceMode;
  isActive: boolean;
  fileName: string | null;
  error: string | null;
}

/**
 * Real-time Web Audio API analysis engine.
 * Supports 3 switchable sources:
 * 1. Built-in procedural concert synth
 * 2. Microphone / live audio interface input (no monitor feedback)
 * 3. Local MP3/WAV/OGG file playback
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private inputGain: GainNode | null = null;
  private monitorGain: GainNode | null = null;

  private synth: BuiltInSynth | null = null;
  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;

  private audioEl: HTMLAudioElement | null = null;
  private fileSource: MediaElementAudioSourceNode | null = null;
  private fileObjectUrl: string | null = null;
  private fileName: string | null = null;

  private mode: AudioSourceMode = 'synth';
  private isActive = false;
  private gainValue = 1.2;
  private smoothingValue = 0.78;
  private lastError: string | null = null;

  // Adaptive Beat Detection state
  private readonly historySize = 45;
  private bassHistory: Float32Array = new Float32Array(45);
  private historyIdx = 0;
  private lastBeatTime = 0;
  private manualPulseLevel = 0;
  private beatIntensityLevel = 0;

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();

      this.inputGain = this.ctx.createGain();
      this.inputGain.gain.value = this.gainValue;

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.analyser.smoothingTimeConstant = this.smoothingValue;
      this.analyser.minDecibels = -88;
      this.analyser.maxDecibels = -12;

      this.monitorGain = this.ctx.createGain();
      this.monitorGain.gain.value = 1.0;

      this.inputGain.connect(this.analyser);
      this.analyser.connect(this.monitorGain);
      this.monitorGain.connect(this.ctx.destination);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public getStatus(): AudioStatusInfo {
    return {
      mode: this.mode,
      isActive: this.isActive,
      fileName: this.fileName,
      error: this.lastError,
    };
  }

  public setGain(gain: number): void {
    this.gainValue = gain;
    if (this.inputGain && this.ctx) {
      this.inputGain.gain.setTargetAtTime(gain, this.ctx.currentTime, 0.02);
    }
  }

  public setSmoothing(smoothing: number): void {
    this.smoothingValue = Math.max(0, Math.min(0.96, smoothing));
    if (this.analyser) {
      this.analyser.smoothingTimeConstant = this.smoothingValue;
    }
  }

  public triggerManualPulse(): void {
    this.manualPulseLevel = 1.0;
    this.beatIntensityLevel = 1.0;
  }

  private stopCurrentSource(): void {
    if (this.synth) {
      this.synth.stop();
    }
    if (this.micSource) {
      this.micSource.disconnect();
      this.micSource = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
    if (this.audioEl) {
      this.audioEl.pause();
    }
    this.isActive = false;
  }

  public async startSynth(): Promise<AudioStatusInfo> {
    this.lastError = null;
    this.stopCurrentSource();
    const ctx = this.ensureContext();
    await ctx.resume();

    if (this.monitorGain) {
      this.monitorGain.gain.setTargetAtTime(1.0, ctx.currentTime, 0.02);
    }
    if (!this.synth && this.inputGain) {
      this.synth = new BuiltInSynth(ctx, this.inputGain);
    }
    this.mode = 'synth';
    this.synth?.start();
    this.isActive = true;
    return this.getStatus();
  }

  public stopAll(): AudioStatusInfo {
    this.stopCurrentSource();
    return this.getStatus();
  }

  public async startMicrophone(): Promise<AudioStatusInfo> {
    this.lastError = null;
    this.stopCurrentSource();
    const ctx = this.ensureContext();
    await ctx.resume();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
        video: false,
      });

      this.micStream = stream;
      this.micSource = ctx.createMediaStreamSource(stream);

      // Mute monitor output to prevent live stage feedback / howling
      if (this.monitorGain) {
        this.monitorGain.gain.setTargetAtTime(0.0, ctx.currentTime, 0.01);
      }

      if (this.inputGain) {
        this.micSource.connect(this.inputGain);
      }
      this.mode = 'mic';
      this.isActive = true;
    } catch (err) {
      this.lastError =
        err instanceof Error
          ? `麦克风权限被拒绝或设备不可用：${err.message}`
          : '无法访问麦克风设备';
      this.isActive = false;
    }

    return this.getStatus();
  }

  public async loadAndPlayFile(file: File): Promise<AudioStatusInfo> {
    this.lastError = null;
    this.stopCurrentSource();
    const ctx = this.ensureContext();
    await ctx.resume();

    if (this.monitorGain) {
      this.monitorGain.gain.setTargetAtTime(1.0, ctx.currentTime, 0.02);
    }

    if (this.fileObjectUrl) {
      URL.revokeObjectURL(this.fileObjectUrl);
    }
    this.fileObjectUrl = URL.createObjectURL(file);
    this.fileName = file.name;

    if (!this.audioEl) {
      this.audioEl = new Audio();
      this.audioEl.loop = true;
      this.audioEl.crossOrigin = 'anonymous';
      this.fileSource = ctx.createMediaElementSource(this.audioEl);
      if (this.inputGain) {
        this.fileSource.connect(this.inputGain);
      }
    }

    this.audioEl.src = this.fileObjectUrl;
    this.audioEl.currentTime = 0;

    try {
      await this.audioEl.play();
      this.mode = 'file';
      this.isActive = true;
    } catch (err) {
      this.lastError =
        err instanceof Error ? `音频播放失败：${err.message}` : '音频播放失败';
      this.isActive = false;
    }

    return this.getStatus();
  }

  public async togglePlayback(): Promise<AudioStatusInfo> {
    if (this.mode === 'synth') {
      if (this.isActive) {
        return this.stopAll();
      }
      return this.startSynth();
    }

    if (this.mode === 'mic') {
      if (this.isActive) {
        return this.stopAll();
      }
      return this.startMicrophone();
    }

    if (this.mode === 'file' && this.audioEl && this.fileObjectUrl) {
      const ctx = this.ensureContext();
      await ctx.resume();
      if (this.monitorGain) {
        this.monitorGain.gain.setTargetAtTime(1.0, ctx.currentTime, 0.02);
      }
      if (this.audioEl.paused) {
        await this.audioEl.play();
        this.isActive = true;
      } else {
        this.audioEl.pause();
        this.isActive = false;
      }
    }

    return this.getStatus();
  }

  /**
   * Called every animation frame to populate LiveSignals in-place.
   */
  public update(signals: LiveSignals, deltaTime: number): void {
    // Decay pulses smoothly every frame
    const decayRate = Math.exp(-deltaTime * 6.5);
    this.beatIntensityLevel *= decayRate;
    if (this.beatIntensityLevel < 0.002) this.beatIntensityLevel = 0;

    const manualDecay = Math.exp(-deltaTime * 5.0);
    this.manualPulseLevel *= manualDecay;
    if (this.manualPulseLevel < 0.002) this.manualPulseLevel = 0;

    signals.beat = false;

    if (this.analyser && this.ctx && this.isActive) {
      this.analyser.getByteFrequencyData(signals.frequencyData);
      this.analyser.getByteTimeDomainData(signals.waveformData);

      const sampleRate = this.ctx.sampleRate;
      const binCount = this.analyser.frequencyBinCount;
      const hzPerBin = sampleRate / this.analyser.fftSize;

      const bassEnd = Math.min(binCount - 1, Math.max(2, Math.floor(250 / hzPerBin)));
      const midEnd = Math.min(binCount - 1, Math.max(bassEnd + 1, Math.floor(2000 / hzPerBin)));
      const trebleEnd = Math.min(binCount - 1, Math.max(midEnd + 1, Math.floor(14000 / hzPerBin)));

      const { bass: bassRaw, mid: midRaw, treble: trebleRaw } =
        fastWasmKernel.computeBands(signals.frequencyData, bassEnd, midEnd, trebleEnd);

      signals.bass = Math.min(1, Math.pow(bassRaw, 1.15) * 1.12);
      signals.mid = Math.min(1, midRaw * 1.18);
      signals.treble = Math.min(1, trebleRaw * 1.35);
      signals.energy = Math.min(
        1,
        signals.bass * 0.48 + signals.mid * 0.34 + signals.treble * 0.18
      );

      // Adaptive Beat Detection on bass energy
      let avgBass = 0;
      for (let i = 0; i < this.historySize; i++) {
        avgBass += this.bassHistory[i];
      }
      avgBass /= this.historySize;

      const now = performance.now();
      const cooldownMs = 185;
      if (
        signals.bass > 0.24 &&
        signals.bass > avgBass * 1.32 &&
        now - this.lastBeatTime > cooldownMs
      ) {
        signals.beat = true;
        this.beatIntensityLevel = 1.0;
        this.lastBeatTime = now;
      }

      this.bassHistory[this.historyIdx] = signals.bass;
      this.historyIdx = (this.historyIdx + 1) % this.historySize;
    } else {
      // When audio is not explicitly turned on, keep audio bands calm (0 flicker)
      // so the stage is 100% driven by Performer Motion by default!
      const idleDecay = Math.exp(-deltaTime * 6.0);
      signals.bass *= idleDecay;
      signals.mid *= idleDecay;
      signals.treble *= idleDecay;
      signals.energy *= idleDecay;
      for (let i = 0; i < signals.frequencyData.length; i++) {
        signals.frequencyData[i] = Math.floor(signals.frequencyData[i] * 0.88);
      }
    }

    signals.beatIntensity = Math.min(1, Math.max(this.beatIntensityLevel, this.manualPulseLevel));
    signals.manualPulse = this.manualPulseLevel;
  }

  public dispose(): void {
    this.stopCurrentSource();
    if (this.synth) {
      this.synth.dispose();
      this.synth = null;
    }
    if (this.fileSource) {
      this.fileSource.disconnect();
      this.fileSource = null;
    }
    if (this.fileObjectUrl) {
      URL.revokeObjectURL(this.fileObjectUrl);
      this.fileObjectUrl = null;
    }
    if (this.audioEl) {
      this.audioEl.src = '';
      this.audioEl = null;
    }
    if (this.inputGain) this.inputGain.disconnect();
    if (this.analyser) this.analyser.disconnect();
    if (this.monitorGain) this.monitorGain.disconnect();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
