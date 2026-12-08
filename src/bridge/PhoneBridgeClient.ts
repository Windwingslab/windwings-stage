import type { PerformerFXStyle } from '../scenes/PerformerMotionScene';

export interface RemotePhoneControl {
  seq: number;
  style: PerformerFXStyle | null;
  pointerX: number;
  pointerY: number;
  pinch: number;
  pulseSeq: number;
  active: boolean;
}

export interface PhoneFrameCallback {
  (
    bitmap: ImageBitmap | null,
    ageMs: number,
    control: RemotePhoneControl
  ): void;
}

/**
 * PhoneBridgeClient — Zero-Queue Drop-Head Video & Control Sync between Mobile Phone & Stage Window.
 * - Receiver: Polls `/api/phone-frame?after=<seq>` and decodes JPEG off-main-thread via `createImageBitmap(blob)`.
 * - Sender: Streams live frames from Phone Video File (`<video>`) or Phone Camera (`getUserMedia`)
 *   with strict single-in-flight backpressure so latency never accumulates.
 */
export class PhoneBridgeClient {
  private receiving = false;
  private lastFrameSeq = 0;
  private lastControlSeq = 0;
  private lastPulseSeq = 0;
  private timerId: number | null = null;
  private inFlightGet = false;
  private consecutiveEmptyPolls = 0;
  private apiBase = '';
  private isStaticRemoteHost = false;
  private localBridgeAvailable = false;
  private loopbackProbePromise: Promise<void> | null = null;

  // Sender state
  private sending = false;
  private inFlightPost = false;
  private sendTimerId: number | null = null;
  private captureCanvas: HTMLCanvasElement;
  private captureCtx: CanvasRenderingContext2D;
  private framesSent = 0;
  private lastSendLatencyMs = 0;

  constructor() {
    this.captureCanvas = document.createElement('canvas');
    this.captureCanvas.width = 256;
    this.captureCanvas.height = 192;
    this.captureCtx = this.captureCanvas.getContext('2d', {
      alpha: false,
      desynchronized: true,
    })!;
    this.isStaticRemoteHost =
      typeof window !== 'undefined' && window.location.hostname.endsWith('.github.io');
    this.loopbackProbePromise = this.probeLocalLoopback();
  }

  /**
   * If the desktop stage is opened via trycloudflare.com or github.io on the host Mac itself,
   * probing http://127.0.0.1:5175 lets the desktop pull phone frames directly from
   * local loopback in 0.2ms instead of routing through the internet!
   */
  private async probeLocalLoopback(): Promise<void> {
    if (
      typeof window === 'undefined' ||
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1' ||
      window.location.hostname.startsWith('192.168.') ||
      window.location.hostname.startsWith('172.') ||
      window.location.hostname.startsWith('10.')
    ) {
      this.apiBase = '';
      this.localBridgeAvailable = true;
      return;
    }
    try {
      const ctrl = new AbortController();
      const tid = window.setTimeout(() => ctrl.abort(), 600);
      const res = await fetch('http://127.0.0.1:5175/api/lan-info', {
        signal: ctrl.signal,
        cache: 'no-store',
      });
      window.clearTimeout(tid);
      if (res.ok) {
        this.apiBase = 'http://127.0.0.1:5175';
        this.localBridgeAvailable = true;
      }
    } catch {
      this.apiBase = '';
      this.localBridgeAvailable = false;
    }
  }

  public startReceiver(
    onUpdate: PhoneFrameCallback,
    onRemoteStyle?: (style: PerformerFXStyle) => void,
    onRemotePulse?: () => void
  ): void {
    if (this.receiving) return;
    this.receiving = true;

    const poll = async () => {
      if (!this.receiving) return;
      if (this.loopbackProbePromise) {
        await this.loopbackProbePromise;
        this.loopbackProbePromise = null;
      }
      if (!this.receiving) return;
      // On GitHub Pages static hosting without a local Mac bridge running, skip /api polling cleanly (zero 404 console noise)
      if (this.isStaticRemoteHost && !this.localBridgeAvailable) {
        return;
      }
      if (this.inFlightGet) {
        this.timerId = window.setTimeout(poll, 25);
        return;
      }

      this.inFlightGet = true;
      try {
        const res = await fetch(`${this.apiBase}/api/phone-frame?after=${this.lastFrameSeq}`, {
          cache: 'no-store',
        });

        const ctrlHeader = res.headers.get('X-Control-Json');
        let control: RemotePhoneControl = {
          seq: 0,
          style: null,
          pointerX: 0,
          pointerY: 0,
          pinch: 0,
          pulseSeq: 0,
          active: false,
        };
        if (ctrlHeader) {
          try {
            control = JSON.parse(ctrlHeader) as RemotePhoneControl;
          } catch {
            // Ignore header parse errors
          }
        }

        if (control.seq !== this.lastControlSeq) {
          this.lastControlSeq = control.seq;
          if (control.style && onRemoteStyle) {
            onRemoteStyle(control.style);
          }
        }
        if (control.pulseSeq !== this.lastPulseSeq) {
          this.lastPulseSeq = control.pulseSeq;
          if (control.pulseSeq > 0 && onRemotePulse) {
            onRemotePulse();
          }
        }

        if (res.status === 200) {
          this.consecutiveEmptyPolls = 0;
          const seq = Number(res.headers.get('X-Frame-Seq') || '0');
          const ageMs = Number(res.headers.get('X-Frame-Age-Ms') || '18');
          this.lastFrameSeq = seq;
          const blob = await res.blob();
          // Hardware off-thread image decode (0ms main-thread block!)
          const bitmap = await createImageBitmap(blob);
          onUpdate(bitmap, ageMs, control);
        } else {
          this.consecutiveEmptyPolls++;
          if (!control.active) {
            onUpdate(null, 0, control);
          }
        }
      } catch {
        this.consecutiveEmptyPolls++;
        // Network hiccup, retry smoothly
      } finally {
        this.inFlightGet = false;
        if (this.receiving) {
          // Match OBS native 30FPS (33ms) when actively streaming, back off cleanly to 420ms when idle
          const delay = this.lastFrameSeq > 0 && this.consecutiveEmptyPolls < 4 ? 33 : 420;
          this.timerId = window.setTimeout(poll, delay);
        }
      }
    };

    void poll();
  }

  public stopReceiver(): void {
    this.receiving = false;
    if (this.timerId !== null) {
      window.clearTimeout(this.timerId);
      this.timerId = null;
    }
  }

  /**
   * Starts streaming a <video>, <img>, or <canvas> element (Phone Video File, Phone Photo/Image, or Phone Camera stream)
   * from the phone to the desktop Stage window at ~28 FPS with drop-head zero queueing.
   */
  public startSender(
    sourceEl: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
    onStats?: (stats: { framesSent: number; rttMs: number }) => void
  ): void {
    this.stopSender(false);
    this.sending = true;
    this.framesSent = 0;

    const isVideo = sourceEl instanceof HTMLVideoElement;

    const tick = () => {
      if (!this.sending) return;
      // For static image/canvas, send at ~4 FPS heartbeat so receiver stays live; for video/camera send at ~25 FPS
      this.sendTimerId = window.setTimeout(tick, isVideo ? 40 : 260);

      // Drop-Head Zero-Queue Rule: if previous frame is still uploading, skip immediately so 0 lag accumulates!
      if (this.inFlightPost) return;
      if (isVideo) {
        if (sourceEl.readyState < 2 && sourceEl.videoWidth === 0) {
          return;
        }
      } else if (sourceEl instanceof HTMLImageElement) {
        if (!sourceEl.complete || sourceEl.naturalWidth === 0) {
          return;
        }
      }

      const w = this.captureCanvas.width;
      const h = this.captureCanvas.height;
      try {
        this.captureCtx.fillStyle = '#000000';
        this.captureCtx.fillRect(0, 0, w, h);
        this.captureCtx.drawImage(sourceEl, 0, 0, w, h);
      } catch {
        return;
      }

      this.inFlightPost = true;
      const t0 = performance.now();

      this.captureCanvas.toBlob(
        async (blob) => {
          if (!blob || !this.sending) {
            this.inFlightPost = false;
            return;
          }
          try {
            await fetch(`${this.apiBase}/api/phone-frame`, {
              method: 'POST',
              headers: { 'Content-Type': 'image/jpeg' },
              body: blob,
            });
            this.framesSent++;
            this.lastSendLatencyMs = Math.round(performance.now() - t0);
            onStats?.({
              framesSent: this.framesSent,
              rttMs: this.lastSendLatencyMs,
            });
          } catch {
            // Ignore transient upload error
          } finally {
            this.inFlightPost = false;
          }
        },
        'image/jpeg',
        0.75
      );
    };

    tick();
  }

  public stopSender(notifyServer = true): void {
    this.sending = false;
    this.inFlightPost = false;
    if (this.sendTimerId !== null) {
      window.clearTimeout(this.sendTimerId);
      this.sendTimerId = null;
    }
    if (notifyServer) {
      void this.sendControl({ stop: true });
    }
  }

  public async sendControl(payload: {
    style?: PerformerFXStyle;
    pointerX?: number;
    pointerY?: number;
    pinch?: number;
    pulse?: boolean;
    stop?: boolean;
  }): Promise<void> {
    try {
      await fetch('/api/phone-control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    } catch {
      // Ignore transient control error
    }
  }
}
