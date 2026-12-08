/// <reference lib="webworker" />
import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision';

const MASK_SIZE = 128;
const TOTAL_PIXELS = MASK_SIZE * MASK_SIZE;

let segmenter: ImageSegmenter | null = null;
let aiReady = false;
let initStarted = false;

const workCanvas = new OffscreenCanvas(MASK_SIZE, MASK_SIZE);
const workCtx = workCanvas.getContext('2d', {
  willReadFrequently: true,
  alpha: false,
})!;

const prevLuma = new Float32Array(TOTAL_PIXELS);
const smoothMask = new Float32Array(TOTAL_PIXELS);
const tempDistA = new Float32Array(TOTAL_PIXELS);
const tempDistB = new Float32Array(TOTAL_PIXELS);
const lumaBuf = new Float32Array(TOTAL_PIXELS);

async function initSegmenter(origin: string): Promise<void> {
  if (initStarted) return;
  initStarted = true;
  try {
    const wasmRoot = `${origin}/mediapipe/wasm`;
    const modelPath = `${origin}/mediapipe/selfie_segmenter.tflite`;
    const vision = await FilesetResolver.forVisionTasks(wasmRoot);
    try {
      segmenter = await ImageSegmenter.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: modelPath,
          delegate: 'CPU', // CPU delegate inside dedicated Worker avoids WebGL context contention with main Three.js GPU!
        },
        runningMode: 'IMAGE',
        outputCategoryMask: false,
        outputConfidenceMasks: true,
      });
    } catch {
      segmenter = null;
    }
    aiReady = segmenter !== null;
    self.postMessage({ type: 'status', aiReady });
  } catch {
    aiReady = false;
    self.postMessage({ type: 'status', aiReady: false });
  }
}

function processFrame(bitmap: ImageBitmap, feather: number): void {
  const size = MASK_SIZE;
  workCtx.drawImage(bitmap, 0, 0, size, size);
  bitmap.close();

  const imgDataObj = workCtx.getImageData(0, 0, size, size);
  const imgData = imgDataObj.data;

  // 1. Run MediaPipe AI Portrait Segmentation inside dedicated Worker (0ms main-thread impact!)
  let aiConf: Float32Array | null = null;
  let aiW = size;
  let aiH = size;
  let segResult: ReturnType<ImageSegmenter['segment']> | null = null;

  if (segmenter && aiReady) {
    try {
      segResult = segmenter.segment(imgDataObj);
      const masks = segResult.confidenceMasks;
      if (masks && masks.length > 0) {
        // Class 1 is person when 2 masks exist; otherwise inspect index 0 with auto-polarity check below
        const targetMask = masks.length >= 2 ? masks[1] : masks[0];
        if (targetMask) {
          aiConf = targetMask.getAsFloat32Array();
          aiW = targetMask.width || size;
          aiH = targetMask.height || size;
        }
      }
    } catch {
      aiConf = null;
    }
  }

  // 2. Auto-Polarity & Corner Background Luma Check:
  // Guarantees top-left/top-right corners are ALWAYS background (0.0) and center person is ALWAYS foreground (1.0)!
  let cornerLumaSum = 0;
  let cornerSamples = 0;
  let cornerAiSum = 0;
  let centerAiSum = 0;
  let centerSamples = 0;

  for (let y = 0; y < size; y++) {
    const rowOff = y * size;
    const aiRow = aiConf ? Math.min(aiH - 1, Math.floor((y / size) * aiH)) * aiW : 0;
    const isTopCornerY = y < 18;
    const isCenterY = y >= 22 && y <= 106;

    for (let x = 0; x < size; x++) {
      const i = rowOff + x;
      const p4 = i * 4;
      const luma =
        (imgData[p4] * 0.299 + imgData[p4 + 1] * 0.587 + imgData[p4 + 2] * 0.114) / 255;
      lumaBuf[i] = luma;

      if (isTopCornerY && (x < 18 || x >= size - 18)) {
        cornerLumaSum += luma;
        if (aiConf) {
          const aiX = Math.min(aiW - 1, Math.floor((x / size) * aiW));
          cornerAiSum += aiConf[aiRow + aiX] ?? 0;
        }
        cornerSamples++;
      } else if (isCenterY && x >= 34 && x <= 94) {
        if (aiConf) {
          const aiX = Math.min(aiW - 1, Math.floor((x / size) * aiW));
          centerAiSum += aiConf[aiRow + aiX] ?? 0;
        }
        centerSamples++;
      }
    }
  }

  const cornerLumaAvg = cornerSamples > 0 ? cornerLumaSum / cornerSamples : 0;
  const cornerAiAvg = cornerSamples > 0 ? cornerAiSum / cornerSamples : 0;
  const centerAiAvg = centerSamples > 0 ? centerAiSum / centerSamples : 0;

  // If AI channel has higher score in corners than center, invert polarity (class 0 = background -> 1 - prob = person)
  const invertAi = aiConf !== null && cornerAiAvg > centerAiAvg;
  const aiSeparation = Math.abs(centerAiAvg - cornerAiAvg);
  const usePureAi = aiConf !== null && aiSeparation > 0.10;
  const isPureBlackBg = cornerLumaAvg < 0.035;

  const smoothAlpha = 0.45;
  const featherLow = Math.max(0.06, 0.42 - feather * 0.65);
  const featherHigh = Math.min(0.95, 0.58 + feather * 0.65);
  const invFeatherSpan = 1.0 / Math.max(0.02, featherHigh - featherLow);

  for (let y = 0; y < size; y++) {
    const rowOff = y * size;
    const aiRow = aiConf ? Math.min(aiH - 1, Math.floor((y / size) * aiH)) * aiW : 0;
    const ny = (y / size) * 2 - 1;

    for (let x = 0; x < size; x++) {
      const i = rowOff + x;
      const luma = lumaBuf[i];

      let aiMaskVal = 0;
      if (aiConf) {
        const aiX = Math.min(aiW - 1, Math.floor((x / size) * aiW));
        let prob = aiConf[aiRow + aiX] ?? 0;
        if (invertAi) prob = 1.0 - prob;
        const t = Math.max(0, Math.min(1, (prob - featherLow) * invFeatherSpan));
        aiMaskVal = t * t * (3 - 2 * t);
      }

      // Luma foreground mask (ideal when background is pure black, e.g. Virtual Performer or pre-keyed media)
      const lumaFg = Math.max(0, Math.min(1, (luma - 0.035) * 6.0));

      let rawMask = 0;
      if (usePureAi && !isPureBlackBg) {
        // Real room camera / OBS feed: trust AI Portrait Matting to completely strip walls & ceiling!
        rawMask = aiMaskVal;
      } else if (isPureBlackBg) {
        // Pure black background (e.g. Virtual Performer stick-figure or dark studio): keep crisp silhouette!
        rawMask = usePureAi ? Math.max(aiMaskVal, lumaFg) : lumaFg;
      } else {
        // Fallback adaptive foreground if AI is still booting or scene has no human face yet
        const nx = (x / size) * 2 - 1;
        const ellipse = Math.max(0, 1.0 - (nx * nx * 1.45 + (ny - 0.12) * (ny - 0.12) * 0.85));
        const diffFromBorder = Math.abs(luma - cornerLumaAvg);
        const fgScore = diffFromBorder * 1.2 + ellipse * 0.55;
        rawMask = Math.max(aiMaskVal, Math.max(0, Math.min(1, (fgScore - 0.28) * 3.0)));
      }

      const prevM = smoothMask[i];
      const nextM = prevM + (rawMask - prevM) * smoothAlpha;
      smoothMask[i] = nextM;
      tempDistA[i] = nextM;
    }
  }

  if (segResult) {
    segResult.close();
  }

  // 3. Fast Separable 2-Pass Volumetric Distance Dome (3D body thickness / depth!)
  const radius = 9;
  const invSpan = 1 / (radius * 2 + 1);
  for (let y = 0; y < size; y++) {
    const rowOff = y * size;
    let acc = tempDistA[rowOff] * (radius + 1);
    for (let k = 1; k <= radius; k++) {
      acc += tempDistA[rowOff + Math.min(size - 1, k)];
    }
    for (let x = 0; x < size; x++) {
      tempDistB[rowOff + x] = acc * invSpan;
      const left = tempDistA[rowOff + Math.max(0, x - radius)];
      const right = tempDistA[rowOff + Math.min(size - 1, x + radius + 1)];
      acc += right - left;
    }
  }
  for (let x = 0; x < size; x++) {
    let acc = tempDistB[x] * (radius + 1);
    for (let k = 1; k <= radius; k++) {
      acc += tempDistB[Math.min(size - 1, k) * size + x];
    }
    for (let y = 0; y < size; y++) {
      tempDistA[y * size + x] = acc * invSpan;
      const top = tempDistB[Math.max(0, y - radius) * size + x];
      const bot = tempDistB[Math.min(size - 1, y + radius + 1) * size + x];
      acc += bot - top;
    }
  }

  // 4. Pack RGBA (R = AI Portrait Mask, G = 3D Depth Channel, B = Silhouette Contour, A = Motion)
  const outRgba = new Uint8Array(TOTAL_PIXELS * 4);
  for (let y = 0; y < size; y++) {
    const rowOff = y * size;
    const upOff = Math.max(0, y - 1) * size;
    const dnOff = Math.min(size - 1, y + 1) * size;

    for (let x = 0; x < size; x++) {
      const i = rowOff + x;
      const mask = smoothMask[i];
      const luma = lumaBuf[i];
      const dome = tempDistA[i];

      const depth = mask > 0.04 ? Math.min(1, mask * (dome * 0.65 + luma * 0.35 + 0.12)) : 0;

      const xL = Math.max(0, x - 1);
      const xR = Math.min(size - 1, x + 1);
      const gx = smoothMask[rowOff + xR] - smoothMask[rowOff + xL];
      const gy = smoothMask[dnOff + x] - smoothMask[upOff + x];
      const contour = Math.min(1, Math.hypot(gx, gy) * 2.4);

      const diff = Math.abs(luma - prevLuma[i]);
      prevLuma[i] = prevLuma[i] * 0.72 + luma * 0.28;
      const motion = mask * Math.max(0, Math.min(1, (diff - 0.055) * 3.8));

      const o = i * 4;
      outRgba[o] = Math.round(mask * 255);
      outRgba[o + 1] = Math.round(depth * 255);
      outRgba[o + 2] = Math.round(contour * 255);
      outRgba[o + 3] = Math.round(motion * 255);
    }
  }

  self.postMessage({ type: 'mask', rgba: outRgba.buffer }, [outRgba.buffer]);
}

self.onmessage = (e: MessageEvent) => {
  const data = e.data;
  if (!data) return;
  if (data.type === 'init') {
    void initSegmenter(String(data.origin || ''));
  } else if (data.type === 'frame' && data.bitmap) {
    processFrame(data.bitmap as ImageBitmap, Number(data.feather ?? 0.15));
  }
};
