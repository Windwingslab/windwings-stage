import { useEffect, useRef } from 'react';
import { HAND_CONNECTIONS, type VisionEngine } from '../vision/VisionEngine';
import type { CameraStatus } from '../types/signals';

interface CameraPreviewProps {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  visionRef: React.RefObject<VisionEngine | null>;
  cameraStatus: CameraStatus;
  visible: boolean;
  uiVisible: boolean;
}

/**
 * Bottom-left Picture-in-Picture camera preview with real-time MediaPipe hand skeleton overlay.
 * Keeps the underlying <video> element mounted even when visually hidden so tracking stays active.
 */
export function CameraPreview({
  videoRef,
  visionRef,
  cameraStatus,
  visible,
  uiVisible,
}: CameraPreviewProps) {
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const showWindow = uiVisible && visible && (cameraStatus === 'active' || cameraStatus === 'loading');

  useEffect(() => {
    if (!showWindow) return;
    const canvas = overlayRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const drawOverlay = () => {
      rafId = requestAnimationFrame(drawOverlay);
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      const landmarks = visionRef.current?.getLatestLandmarks();
      if (!landmarks || landmarks.length < 21) return;

      // Mirror X to align with mirrored video preview (Windwings Steel & Ember palette)
      ctx.strokeStyle = 'rgba(168, 187, 214, 0.85)';
      ctx.lineWidth = 1.4;
      for (const [a, b] of HAND_CONNECTIONS) {
        const p1 = landmarks[a];
        const p2 = landmarks[b];
        ctx.beginPath();
        ctx.moveTo((1 - p1.x) * w, p1.y * h);
        ctx.lineTo((1 - p2.x) * w, p2.y * h);
        ctx.stroke();
      }

      for (let i = 0; i < landmarks.length; i++) {
        const p = landmarks[i];
        const isTip = i === 4 || i === 8;
        ctx.beginPath();
        ctx.arc((1 - p.x) * w, p.y * h, isTip ? 3.2 : 1.8, 0, Math.PI * 2);
        ctx.fillStyle = isTip ? '#FF5900' : '#F4F4F2';
        ctx.fill();
      }
    };

    rafId = requestAnimationFrame(drawOverlay);
    return () => cancelAnimationFrame(rafId);
  }, [showWindow, visionRef]);

  return (
    <div
      className={`fixed bottom-3 left-3 z-20 transition-all duration-200 ${
        showWindow
          ? 'opacity-100 scale-100 pointer-events-auto'
          : 'opacity-0 scale-95 pointer-events-none'
      }`}
    >
      <div className="relative w-48 h-28 rounded-[6px] overflow-hidden bg-[#0f1011]/95 border border-[#23252a]">
        <video
          ref={videoRef}
          className="w-full h-full object-cover -scale-x-100 opacity-85"
          playsInline
          muted
        />
        <canvas
          ref={overlayRef}
          width={192}
          height={112}
          className="absolute inset-0 w-full h-full pointer-events-none"
        />
        <div className="absolute top-1.5 left-1.5 flex items-center gap-1.5 px-1.5 py-0.5 rounded-[3px] bg-[#171819]/85 border border-white/10 text-[9px] font-mono text-[#A8BBD6] uppercase tracking-wider">
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              cameraStatus === 'active' ? 'bg-[#FF5900]' : 'bg-[#8A8C8E]'
            }`}
          />
          {cameraStatus === 'loading' ? 'VISION INIT' : 'LIVE INPUT'}
        </div>
      </div>
    </div>
  );
}
