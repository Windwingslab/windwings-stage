import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(process.env.WINDWINGS_DIST_DIR || path.join(__dirname, '../dist'));
const PHONE_HTML_PATH = path.resolve(
  process.env.WINDWINGS_PHONE_HTML || path.join(__dirname, './phone-page.html')
);
const PORT = Number(process.env.WINDWINGS_PORT || 5175);

function getLanIPv4List() {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal && !net.address.startsWith('198.18.')) {
        ips.push(net.address);
      }
    }
  }
  return ips.length > 0 ? ips : ['192.168.1.129'];
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.tflite': 'application/octet-stream',
};

const cache = new Map();

function getAsset(filePath) {
  const mtime = fs.statSync(filePath).mtimeMs;
  const cached = cache.get(filePath);
  if (cached && cached.mtime === mtime) return cached;
  const raw = fs.readFileSync(filePath);
  const gz = zlib.gzipSync(raw, { level: 9 });
  const ext = path.extname(filePath);
  const entry = {
    mtime,
    raw,
    gz,
    mime: MIME_TYPES[ext] || 'application/octet-stream',
    immutable: filePath.includes('/assets/'),
  };
  cache.set(filePath, entry);
  return entry;
}

// In-Memory Zero-Queue Phone / OBS Video & Remote Control Relay State
let latestFrameBuffer = null;
let latestFrameSeq = 0;
let latestFrameTimestamp = 0;
let lastMobileUploadTs = 0;
let latestControl = {
  seq: 0,
  style: null,
  pointerX: 0,
  pointerY: 0,
  pinch: 0,
  pulseSeq: 0,
  active: false,
};

// Built-in OBS WebSocket v5 Bridge (ws://127.0.0.1:4455) -> Zero-Permission 30FPS Live Scene Pull
function startObsWebSocketBridge() {
  let ws = null;
  let pollTimer = null;
  let inFlight = false;
  let reqCounter = 0;

  const cleanup = () => {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    inFlight = false;
  };

  const connect = () => {
    cleanup();
    try {
      ws = new WebSocket('ws://127.0.0.1:4455');
    } catch {
      setTimeout(connect, 2000);
      return;
    }

    ws.addEventListener('message', (event) => {
      let msg;
      try {
        msg = JSON.parse(String(event.data));
      } catch {
        return;
      }

      // OpCode 0: Hello -> send OpCode 1: Identify
      if (msg.op === 0) {
        ws.send(JSON.stringify({ op: 1, d: { rpcVersion: 1, eventSubscriptions: 0 } }));
        return;
      }

      // OpCode 2: Identified -> begin 33ms (30 FPS synced to OBS) single-in-flight screenshot loop
      if (msg.op === 2) {
        console.log('[OBS Bridge] Connected to OBS WebSocket v5 on ws://127.0.0.1:4455 (30 FPS synced mode)');
        pollTimer = setInterval(() => {
          if (!ws || ws.readyState !== 1 || inFlight) return;
          // Give priority to direct /phone uploads if mobile sent a frame within last 3 seconds
          if (Date.now() - lastMobileUploadTs < 3000) return;

          inFlight = true;
          reqCounter++;
          ws.send(
            JSON.stringify({
              op: 6,
              d: {
                requestType: 'GetSourceScreenshot',
                requestId: `obs-${reqCounter}`,
                requestData: {
                  sourceName: '场景',
                  imageFormat: 'jpg',
                  imageWidth: 320,
                  imageHeight: 180,
                  imageCompressionQuality: 68,
                },
              },
            })
          );
        }, 33);
        return;
      }

      // OpCode 7: RequestResponse -> store latest JPEG buffer
      if (msg.op === 7) {
        inFlight = false;
        const b64Full = msg.d?.responseData?.imageData;
        if (msg.d?.requestStatus?.result && typeof b64Full === 'string') {
          const commaIdx = b64Full.indexOf(',');
          const rawB64 = commaIdx >= 0 ? b64Full.slice(commaIdx + 1) : b64Full;
          const buf = Buffer.from(rawB64, 'base64');
          if (buf.length > 800 && Date.now() - lastMobileUploadTs >= 3000) {
            latestFrameBuffer = buf;
            latestFrameSeq++;
            latestFrameTimestamp = Date.now();
            latestControl.active = true;
          }
        }
      }
    });

    ws.addEventListener('close', () => {
      cleanup();
      setTimeout(connect, 2000);
    });

    ws.addEventListener('error', () => {
      cleanup();
    });
  };

  connect();
}

const server = http.createServer((req, res) => {
  // CORS + Private Network Access headers for 0ms local loopback + LAN hotspot sync
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Client-Ts');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
  res.setHeader(
    'Access-Control-Expose-Headers',
    'X-Frame-Seq, X-Frame-Age-Ms, X-Control-Json'
  );

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const parsedUrl = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
  const urlPath = parsedUrl.pathname;

  // 0. GET /api/lan-info — Dynamically return current Mac Wi-Fi / Hotspot LAN IP
  if (urlPath === '/api/lan-info' && req.method === 'GET') {
    const ips = getLanIPv4List();
    const primaryIp = ips[0];
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(
      JSON.stringify({
        ok: true,
        ips,
        primaryIp,
        lanStageUrl: `http://${primaryIp}:5175/`,
        lanPhoneUrl: `http://${primaryIp}:5175/phone`,
        lanPhoneUrl5174: `http://${primaryIp}:5174/phone`,
      })
    );
    return;
  }

  // 1. POST /api/phone-frame — Receive latest binary JPEG frame from phone (video file or camera)
  if (urlPath === '/api/phone-frame' && req.method === 'POST') {
    const chunks = [];
    let totalLen = 0;
    req.on('data', (chunk) => {
      totalLen += chunk.length;
      if (totalLen <= 512 * 1024) {
        chunks.push(chunk);
      }
    });
    req.on('end', () => {
      if (chunks.length > 0 && totalLen <= 512 * 1024) {
        latestFrameBuffer = Buffer.concat(chunks, totalLen);
        latestFrameSeq++;
        latestFrameTimestamp = Date.now();
        lastMobileUploadTs = latestFrameTimestamp;
        latestControl.active = true;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, seq: latestFrameSeq }));
    });
    return;
  }

  // 2. GET /api/phone-frame — Ultra-low-latency latest-frame pull for Stage window
  if (urlPath === '/api/phone-frame' && req.method === 'GET') {
    const afterSeq = Number(parsedUrl.searchParams.get('after') || '0');
    const ageMs = Date.now() - latestFrameTimestamp;
    // Keep uploaded photo/video frame alive for 30 minutes until user explicitly stops
    const isLive = latestFrameBuffer !== null && ageMs < 1800000;

    if (!isLive) {
      latestControl.active = false;
      res.writeHead(204, {
        'X-Frame-Seq': String(latestFrameSeq),
        'X-Control-Json': JSON.stringify(latestControl),
      });
      res.end();
      return;
    }

    if (afterSeq === latestFrameSeq) {
      res.writeHead(204, {
        'X-Frame-Seq': String(latestFrameSeq),
        'X-Frame-Age-Ms': String(ageMs),
        'X-Control-Json': JSON.stringify(latestControl),
      });
      res.end();
      return;
    }

    res.writeHead(200, {
      'Content-Type': 'image/jpeg',
      'Content-Length': latestFrameBuffer.length,
      'Cache-Control': 'no-store',
      'X-Frame-Seq': String(latestFrameSeq),
      'X-Frame-Age-Ms': String(ageMs),
      'X-Control-Json': JSON.stringify(latestControl),
    });
    res.end(latestFrameBuffer);
    return;
  }

  // 3. POST /api/phone-control — Remote pointer / IMAG style / strobe control from phone
  if (urlPath === '/api/phone-control' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => {
      body += c;
    });
    req.on('end', () => {
      try {
        const data = JSON.parse(body);
        latestControl.seq++;
        if (typeof data.style === 'string') latestControl.style = data.style;
        if (typeof data.pointerX === 'number') latestControl.pointerX = data.pointerX;
        if (typeof data.pointerY === 'number') latestControl.pointerY = data.pointerY;
        if (typeof data.pinch === 'number') latestControl.pinch = data.pinch;
        if (data.pulse) latestControl.pulseSeq++;
        if (data.stop) {
          latestFrameBuffer = null;
          latestFrameTimestamp = 0;
          latestControl.active = false;
        }
      } catch {
        // Ignore malformed control payload
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, control: latestControl }));
    });
    return;
  }

  // 4. Instant 3KB Zero-Dependency Mobile Phone Page (?mode=phone or /phone)
  if (urlPath === '/phone' || parsedUrl.searchParams.get('mode') === 'phone') {
    const asset = getAsset(PHONE_HTML_PATH);
    const acceptEncoding = req.headers['accept-encoding'] || '';
    const headers = {
      'Content-Type': 'text/html; charset=utf-8',
      'Vary': 'Accept-Encoding',
      'Cache-Control': 'no-store',
    };
    if (acceptEncoding.includes('gzip')) {
      headers['Content-Encoding'] = 'gzip';
      headers['Content-Length'] = asset.gz.length;
      res.writeHead(200, headers);
      res.end(asset.gz);
    } else {
      headers['Content-Length'] = asset.raw.length;
      res.writeHead(200, headers);
      res.end(asset.raw);
    }
    return;
  }

  // 5. Static Gzipped Asset Serving
  let target = path.join(DIST_DIR, urlPath === '/' ? 'index.html' : urlPath);
  if (!target.startsWith(DIST_DIR) || !fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    target = path.join(DIST_DIR, 'index.html');
  }

  const asset = getAsset(target);
  const acceptEncoding = req.headers['accept-encoding'] || '';
  const headers = {
    'Content-Type': asset.mime,
    'Vary': 'Accept-Encoding',
    'Cache-Control': asset.immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
  };

  if (acceptEncoding.includes('gzip')) {
    headers['Content-Encoding'] = 'gzip';
    headers['Content-Length'] = asset.gz.length;
    res.writeHead(200, headers);
    res.end(asset.gz);
  } else {
    headers['Content-Length'] = asset.raw.length;
    res.writeHead(200, headers);
    res.end(asset.raw);
  }
});

server.listen(PORT, '0.0.0.0', () => {
  const ips = getLanIPv4List();
  console.log(`Windwings Stage Gzip + Phone Video Relay listening on http://0.0.0.0:${PORT} (LAN: ${ips.join(', ')})`);
  startObsWebSocketBridge();
});

const shutdown = () => {
  try {
    server.close();
  } catch {
    // Ignore close errors
  }
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
