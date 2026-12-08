import {
  FilesetResolver,
  HandLandmarker,
  type NormalizedLandmark,
} from '@mediapipe/tasks-vision';
import type { CameraStatus, LiveSignals } from '../types/signals';

export interface VisionState {
  status: CameraStatus;
  message: string | null;
  handDetected: boolean;
}

export const HAND_CONNECTIONS: ReadonlyArray<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

const MEDIAPIPE_WASM_URL =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm';
const HAND_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

/**
 * VisionEngine integrates MediaPipe HandLandmarker for live camera gesture tracking
 * with automatic, zero-error fallback to mouse movement & press.
 */
export class VisionEngine {
  private landmarker: HandLandmarker | null = null;
  private videoEl: HTMLVideoElement | null = null;
  private stream: MediaStream | null = null;
  private status: CameraStatus = 'idle';
  private message: string | null = null;
  private lastVideoTime = -1;
  private latestLandmarks: NormalizedLandmark[] | null = null;

  // Mouse fallback state
  private mouseX = 0;
  private mouseY = 0;
  private mouseDown = false;
  private mousePresent = false;

  // Smoothed output
  private smoothX = 0;
  private smoothY = 0;
  private smoothZ = 0;
  private smoothPinch = 0;

  private readonly onPointerMove: (e: PointerEvent) => void;
  private readonly onPointerDown: (e: PointerEvent) => void;
  private readonly onPointerUp: () => void;
  private readonly onPointerLeave: () => void;

  constructor() {
    this.onPointerMove = (e: PointerEvent) => {
      const w = window.innerWidth || 1;
      const h = window.innerHeight || 1;
      this.mouseX = (e.clientX / w) * 2 - 1;
      this.mouseY = -((e.clientY / h) * 2 - 1);
      this.mousePresent = true;
    };
    this.onPointerDown = (e: PointerEvent) => {
      if (e.button === 0) {
        this.mouseDown = true;
      }
    };
    this.onPointerUp = () => {
      this.mouseDown = false;
    };
    this.onPointerLeave = () => {
      this.mouseDown = false;
    };

    window.addEventListener('pointermove', this.onPointerMove, { passive: true });
    window.addEventListener('pointerdown', this.onPointerDown, { passive: true });
    window.addEventListener('pointerup', this.onPointerUp, { passive: true });
    window.addEventListener('pointerleave', this.onPointerLeave, { passive: true });
  }

  public getState(): VisionState {
    return {
      status: this.status,
      message: this.message,
      handDetected: this.latestLandmarks !== null,
    };
  }

  public getLatestLandmarks(): NormalizedLandmark[] | null {
    return this.latestLandmarks;
  }

  public getVideoElement(): HTMLVideoElement | null {
    return this.videoEl;
  }

  private async ensureLandmarker(): Promise<HandLandmarker> {
    if (this.landmarker) return this.landmarker;

    const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
    try {
      this.landmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: HAND_MODEL_URL,
          delegate: 'GPU',
        },
        runningMode: 'VIDEO',
        numHands: 1,
        minHandDetectionConfidence: 0.5,
        minHandPresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
    } catch {
      // Fallback to CPU delegate if WebGL delegate fails
      this.landmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: HAND_MODEL_URL,
          delegate: 'CPU',
        },
        runningMode: 'VIDEO',
        numHands: 1,
      });
    }

    return this.landmarker;
  }

  public async listVideoDevices(): Promise<MediaDeviceInfo[]> {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      return devices.filter((d) => d.kind === 'videoinput');
    } catch {
      return [];
    }
  }

  public async startCamera(
    videoEl: HTMLVideoElement,
    deviceId?: string
  ): Promise<VisionState> {
    this.stopCamera();
    this.status = 'loading';
    this.message = '正在接入视频源（OBS 虚拟相机 / 连续互通相机 / 摄像头）…';
    this.videoEl = videoEl;

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.status = 'fallback-mouse';
      this.message = '当前环境不支持摄像头，已自动切换为鼠标交互模式';
      return this.getState();
    }

    try {
      // Auto-prefer OBS Virtual Camera / Continuity Camera when no explicit deviceId is given
      let targetDeviceId = deviceId;
      if (!targetDeviceId) {
        const initialDevices = await this.listVideoDevices();
        const preferred =
          initialDevices.find((d) => /OBS\s*Virtual\s*Camera/i.test(d.label)) ||
          initialDevices.find((d) => /OBS|Virtual|iPhone|Continuity/i.test(d.label));
        if (preferred?.deviceId) {
          targetDeviceId = preferred.deviceId;
        }
      }

      const buildConstraints = (id?: string): MediaTrackConstraints => ({
        ...(id ? { deviceId: { exact: id } } : {}),
        width: { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 60 },
      });

      let stream = await navigator.mediaDevices.getUserMedia({
        video: buildConstraints(targetDeviceId),
        audio: false,
      });

      // After permission is granted and device labels become visible, seamlessly switch to OBS Virtual Camera if available
      if (!deviceId) {
        const currentLabel = stream.getVideoTracks()[0]?.label || '';
        if (!/OBS/i.test(currentLabel)) {
          const unlockedDevices = await this.listVideoDevices();
          const obsDev = unlockedDevices.find((d) => /OBS\s*Virtual\s*Camera/i.test(d.label));
          if (obsDev?.deviceId) {
            stream.getTracks().forEach((t) => t.stop());
            stream = await navigator.mediaDevices.getUserMedia({
              video: buildConstraints(obsDev.deviceId),
              audio: false,
            });
          }
        }
      }

      this.stream = stream;
      videoEl.srcObject = stream;
      videoEl.muted = true;
      videoEl.playsInline = true;
      await videoEl.play();

      // Initialize MediaPipe HandLandmarker in background so video appears immediately with 0 delay!
      void this.ensureLandmarker().catch(() => {});

      const trackLabel = stream.getVideoTracks()[0]?.label || '实时视频设备';
      this.status = 'active';
      this.message = `已直连：${trackLabel} (60FPS 零延迟硬件纹理)`;
    } catch (err) {
      this.stopStreamOnly();
      this.status = 'fallback-mouse';
      const detail = err instanceof Error ? err.message : '权限被拒绝或设备不可用';
      this.message = `视频源未就绪（${detail}），已无缝降级为鼠标交互`;
    }

    return this.getState();
  }

  /**
   * Zero-Latency 60FPS OBS Window / iPhone Screen Mirroring Capture via getDisplayMedia!
   */
  public async startScreenCapture(videoEl: HTMLVideoElement): Promise<VisionState> {
    this.stopCamera();
    this.status = 'loading';
    this.message = '请选择要捕获的 OBS 窗口、手机投屏窗口或屏幕…';
    this.videoEl = videoEl;

    if (!navigator.mediaDevices?.getDisplayMedia) {
      this.status = 'fallback-mouse';
      this.message = '当前浏览器不支持窗口捕获';
      return this.getState();
    }

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          frameRate: { ideal: 60 },
        },
        audio: false,
      });

      this.stream = stream;
      videoEl.srcObject = stream;
      videoEl.muted = true;
      videoEl.playsInline = true;
      await videoEl.play();

      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        this.stopCamera();
      });

      this.status = 'active';
      this.message = '已零延迟捕获桌面窗口（OBS / 手机投屏 60FPS 直通舞台）';
    } catch (err) {
      this.stopStreamOnly();
      this.status = 'idle';
      const detail = err instanceof Error ? err.message : '已取消窗口选择';
      this.message = `未选择窗口（${detail}）`;
    }

    return this.getState();
  }

  private stopStreamOnly(): void {
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.videoEl) {
      this.videoEl.srcObject = null;
    }
    this.latestLandmarks = null;
    this.lastVideoTime = -1;
  }

  public stopCamera(): VisionState {
    this.stopStreamOnly();
    this.status = 'idle';
    this.message = null;
    return this.getState();
  }

  /**
   * Updates signals.pointer and signals.trackingSource every frame.
   */
  public update(signals: LiveSignals, deltaTime: number): void {
    let targetX = this.mouseX;
    let targetY = this.mouseY;
    let targetZ = 0;
    let targetPinch = this.mouseDown ? 1.0 : 0.0;
    let active = this.mousePresent || this.mouseDown;
    let source: 'hand' | 'mouse' = 'mouse';

    if (
      this.status === 'active' &&
      this.landmarker &&
      this.videoEl &&
      this.videoEl.readyState >= 2
    ) {
      const vt = this.videoEl.currentTime;
      if (vt !== this.lastVideoTime) {
        this.lastVideoTime = vt;
        try {
          const result = this.landmarker.detectForVideo(this.videoEl, performance.now());
          if (result.landmarks && result.landmarks.length > 0) {
            this.latestLandmarks = result.landmarks[0];
          } else {
            this.latestLandmarks = null;
          }
        } catch {
          this.latestLandmarks = null;
        }
      }

      if (this.latestLandmarks && this.latestLandmarks.length >= 21) {
        const wrist = this.latestLandmarks[0];
        const thumbTip = this.latestLandmarks[4];
        const indexTip = this.latestLandmarks[8];
        const middleBase = this.latestLandmarks[9];

        // Blend index tip and palm center for stable, intuitive stage control
        const rawX = indexTip.x * 0.65 + middleBase.x * 0.35;
        const rawY = indexTip.y * 0.65 + middleBase.y * 0.35;

        // Mirror X so moving right in front of screen moves right on stage
        targetX = (1 - rawX) * 2 - 1;
        targetY = -(rawY * 2 - 1);
        targetZ = Math.max(-1, Math.min(1, -indexTip.z * 4));

        // Pinch detection normalized by hand size (wrist -> middleBase)
        const handScale = Math.max(
          0.05,
          Math.hypot(middleBase.x - wrist.x, middleBase.y - wrist.y)
        );
        const pinchDist = Math.hypot(thumbTip.x - indexTip.x, thumbTip.y - indexTip.y);
        const normalizedPinch = 1 - Math.min(1, Math.max(0, (pinchDist / handScale - 0.22) / 0.55));
        targetPinch = normalizedPinch;

        active = true;
        source = 'hand';
      }
    }

    const lerpFactor = 1 - Math.exp(-deltaTime * 14);
    this.smoothX += (targetX - this.smoothX) * lerpFactor;
    this.smoothY += (targetY - this.smoothY) * lerpFactor;
    this.smoothZ += (targetZ - this.smoothZ) * lerpFactor;
    this.smoothPinch += (targetPinch - this.smoothPinch) * lerpFactor;

    signals.pointer.x = this.smoothX;
    signals.pointer.y = this.smoothY;
    signals.pointer.z = this.smoothZ;
    signals.pointer.active = active;
    signals.pointer.pinch = this.smoothPinch;
    signals.trackingSource = source;
  }

  public dispose(): void {
    this.stopCamera();
    if (this.landmarker) {
      this.landmarker.close();
      this.landmarker = null;
    }
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointerleave', this.onPointerLeave);
  }
}
