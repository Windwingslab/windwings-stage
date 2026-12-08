/**
 * Built-in procedural concert test synthesizer (128 BPM).
 * Generates punchy kick, snare, hi-hat, sub-bass, and cyber arpeggio
 * using pure Web Audio API nodes so the visual engine can be demonstrated
 * immediately without external audio files.
 */
export class BuiltInSynth {
  private ctx: AudioContext;
  private output: GainNode;
  private noiseBuffer: AudioBuffer;
  private timerId: number | null = null;
  private isPlaying = false;
  private bpm = 128;
  private currentStep = 0;
  private nextNoteTime = 0;

  // Minor pentatonic bass & arp frequencies (F minor cyber vibe)
  private readonly bassNotes = [
    43.65, 43.65, 43.65, 51.91,
    43.65, 43.65, 58.27, 65.41,
    38.89, 38.89, 38.89, 43.65,
    34.65, 34.65, 43.65, 51.91,
  ];
  private readonly arpNotes = [
    349.23, 415.3, 523.25, 622.25,
    698.46, 622.25, 523.25, 415.3,
    311.13, 392.0, 466.16, 587.33,
    523.25, 466.16, 392.0, 349.23,
  ];

  constructor(ctx: AudioContext, destination: AudioNode) {
    this.ctx = ctx;
    this.output = ctx.createGain();
    this.output.gain.value = 0.72;
    this.output.connect(destination);
    this.noiseBuffer = this.createNoiseBuffer();
  }

  private createNoiseBuffer(): AudioBuffer {
    const bufferSize = this.ctx.sampleRate * 0.5;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  public start(): void {
    if (this.isPlaying) return;
    this.isPlaying = true;
    this.currentStep = 0;
    this.nextNoteTime = this.ctx.currentTime + 0.05;
    this.timerId = window.setInterval(() => this.scheduler(), 25);
  }

  public stop(): void {
    this.isPlaying = false;
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  public getIsPlaying(): boolean {
    return this.isPlaying;
  }

  public getBpm(): number {
    return this.bpm;
  }

  public setBpm(bpm: number): void {
    this.bpm = Math.max(80, Math.min(180, bpm));
  }

  private scheduler(): void {
    if (!this.isPlaying) return;
    const lookahead = 0.1;
    while (this.nextNoteTime < this.ctx.currentTime + lookahead) {
      this.scheduleStep(this.currentStep, this.nextNoteTime);
      const secondsPerBeat = 60.0 / this.bpm;
      this.nextNoteTime += 0.25 * secondsPerBeat; // 16th notes
      this.currentStep = (this.currentStep + 1) % 16;
    }
  }

  private scheduleStep(step: number, time: number): void {
    // 4-on-the-floor Kick (steps 0, 4, 8, 12)
    if (step % 4 === 0) {
      this.triggerKick(time);
    }

    // Snare / Clap on beats 2 & 4 (steps 4, 12)
    if (step === 4 || step === 12) {
      this.triggerSnare(time);
    }

    // Crisp Hi-Hat on off-beats & syncopation
    if (step % 2 === 1 || step === 14) {
      this.triggerHiHat(time, step % 4 === 2 ? 0.22 : 0.12);
    }

    // Driving Bass on off-beats and downbeats
    if (step % 2 === 0 || step === 15) {
      this.triggerBass(time, this.bassNotes[step]);
    }

    // Cyber Arpeggio for rich Mid & Treble energy
    if (step % 2 === 0 || step % 3 === 0) {
      this.triggerArp(time, this.arpNotes[step]);
    }
  }

  private triggerKick(time: number): void {
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(155, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.09);
    osc.frequency.exponentialRampToValueAtTime(28, time + 0.28);

    gain.gain.setValueAtTime(1.05, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.32);

    osc.connect(gain);
    gain.connect(this.output);
    osc.start(time);
    osc.stop(time + 0.34);
  }

  private triggerSnare(time: number): void {
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1800, time);
    filter.Q.value = 0.8;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.45, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.16);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.output);
    noise.start(time);
    noise.stop(time + 0.18);
  }

  private triggerHiHat(time: number, accent: number): void {
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(7500, time);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(accent, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.055);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.output);
    noise.start(time);
    noise.stop(time + 0.06);
  }

  private triggerBass(time: number, freq: number): void {
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, time);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, time);
    filter.frequency.exponentialRampToValueAtTime(120, time + 0.18);
    filter.Q.value = 3.5;

    gain.gain.setValueAtTime(0.32, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.2);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.output);
    osc.start(time);
    osc.stop(time + 0.22);
  }

  private triggerArp(time: number, freq: number): void {
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, time);

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freq * 2.2, time);
    filter.Q.value = 2.0;

    gain.gain.setValueAtTime(0.16, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.14);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.output);
    osc.start(time);
    osc.stop(time + 0.16);
  }

  public dispose(): void {
    this.stop();
    this.output.disconnect();
  }
}
