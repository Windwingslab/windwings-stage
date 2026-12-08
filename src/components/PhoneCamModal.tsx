import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Copy,
  Film,
  Image as ImageIcon,
  MonitorUp,
  QrCode,
  Radio,
  RefreshCw,
  Smartphone,
  Sparkles,
  StopCircle,
  Video,
  X,
  Zap,
} from 'lucide-react';
import { PhoneBridgeClient } from '../bridge/PhoneBridgeClient';
import {
  PERFORMER_FX_STYLES,
  type PerformerFXStyle,
} from '../scenes/PerformerMotionScene';
import { buildQRMatrix } from '../utils/qrSvg';

const DEFAULT_VDO_STREAM_ID = 'wwstage9527';

function QRCodeSvg({ value, size = 148 }: { value: string; size?: number }) {
  const matrix = useMemo(() => buildQRMatrix(value), [value]);
  const quiet = 2;
  const total = matrix.size + quiet * 2;
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${total} ${total}`}
      shapeRendering="crispEdges"
      className="block rounded-[4px] bg-white"
    >
      <rect width={total} height={total} fill="#FFFFFF" />
      {matrix.modules.map((row, r) =>
        row.map((dark, c) =>
          dark ? (
            <rect
              key={`${r}-${c}`}
              x={c + quiet}
              y={r + quiet}
              width={1}
              height={1}
              fill="#111214"
            />
          ) : null
        )
      )}
    </svg>
  );
}

interface PhoneCamModalProps {
  open: boolean;
  standalonePhonePage?: boolean;
  bridge: PhoneBridgeClient | null;
  phoneConnected: boolean;
  phoneLatencyMs: number;
  activeStyle: PerformerFXStyle;
  videoDevices: MediaDeviceInfo[];
  onRefreshDevices: () => void;
  onSelectCameraDevice: (deviceId?: string) => void;
  onStartScreenCapture: () => void;
  onClose: () => void;
}

export function PhoneCamModal(props: PhoneCamModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const albumInputRef = useRef<HTMLInputElement | null>(null);
  const snapPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const snapVideoInputRef = useRef<HTMLInputElement | null>(null);
  const fallbackBridgeRef = useRef<PhoneBridgeClient | null>(null);
  const synthAnimRef = useRef<number | null>(null);

  if (!fallbackBridgeRef.current) {
    fallbackBridgeRef.current = new PhoneBridgeClient();
  }
  const activeBridge = props.bridge ?? fallbackBridgeRef.current;

  const [isSending, setIsSending] = useState(false);
  const [sendSource, setSendSource] = useState<
    'none' | 'video-file' | 'image-file' | 'camera' | 'test-avatar'
  >('none');
  const [fileName, setFileName] = useState<string | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [localSelectedStyle, setLocalSelectedStyle] = useState<PerformerFXStyle>(
    props.activeStyle
  );
  const [stats, setStats] = useState({ framesSent: 0, rttMs: 0 });
  const [copied, setCopied] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lanUrl, setLanUrl] = useState('http://192.168.1.129:5175/phone');
  const [lanUrl5174, setLanUrl5174] = useState('http://192.168.1.129:5174/phone');
  const [vdoFacing, setVdoFacing] = useState<'front' | 'environment'>('front');
  const [vdoCopied, setVdoCopied] = useState(false);

  const vdoPushUrl = `https://vdo.ninja/?push=${DEFAULT_VDO_STREAM_ID}&webcam&autostart&facing=${vdoFacing}&noaudio&quality=1&fps=60`;
  const vdoObsViewUrl = `https://vdo.ninja/?view=${DEFAULT_VDO_STREAM_ID}&solo&cleanoutput&transparent&autoplay&noaudio&bitrate=6000&codec=h264&buffer=0`;

  const streamRef = useRef<MediaStream | null>(null);
  const fileUrlRef = useRef<string | null>(null);

  const senderUrl = `${window.location.origin}/phone`;

  const stopLocalCapture = (notify = true) => {
    activeBridge.stopSender(notify);
    if (synthAnimRef.current !== null) {
      window.clearInterval(synthAnimRef.current);
      synthAnimRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.srcObject = null;
      videoRef.current.removeAttribute('src');
    }
    setIsSending(false);
    setSendSource('none');
    setImagePreviewUrl(null);
    if (notify) {
      setStatusBanner('已停止手机画面推流');
    }
  };

  useEffect(() => {
    setLocalSelectedStyle(props.activeStyle);
  }, [props.activeStyle]);

  useEffect(() => {
    if (props.open) {
      if (!props.standalonePhonePage) {
        props.onRefreshDevices();
      }
      fetch('/api/lan-info')
        .then((r) => r.json())
        .then((d: { lanPhoneUrl?: string; lanPhoneUrl5174?: string }) => {
          if (d?.lanPhoneUrl) setLanUrl(d.lanPhoneUrl);
          if (d?.lanPhoneUrl5174) setLanUrl5174(d.lanPhoneUrl5174);
        })
        .catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.open]);

  useEffect(() => {
    return () => {
      stopLocalCapture(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!props.open) return null;

  const handlePickPhoneMedia = async (file: File) => {
    setErrorMsg(null);
    setStatusBanner(`正在加载 ${file.name} 并推送到电脑舞台…`);
    stopLocalCapture(false);

    if (fileUrlRef.current) {
      URL.revokeObjectURL(fileUrlRef.current);
    }
    const url = URL.createObjectURL(file);
    fileUrlRef.current = url;
    setFileName(file.name);

    const isImage =
      file.type.startsWith('image/') ||
      /\.(jpg|jpeg|png|webp|gif|heic|heif|bmp)$/i.test(file.name);

    if (isImage) {
      const img = new Image();
      img.onload = () => {
        setImagePreviewUrl(url);
        setSendSource('image-file');
        setIsSending(true);
        setStatusBanner(`✅ 已将人像图片「${file.name}」同步至电脑 3D 舞台！`);
        activeBridge.startSender(img, setStats);
      };
      img.onerror = () => {
        setErrorMsg('该图片格式浏览器无法直接解码，请换一张 JPG/PNG 照片或视频');
      };
      img.src = url;
      return;
    }

    // Video file (.mp4 / .mov / .webm)
    const vid = videoRef.current;
    if (!vid) return;

    vid.srcObject = null;
    vid.muted = true;
    vid.defaultMuted = true;
    vid.loop = true;
    vid.playsInline = true;
    vid.setAttribute('playsinline', 'true');
    vid.setAttribute('webkit-playsinline', 'true');
    vid.src = url;
    vid.load();

    const beginStreamingVideo = () => {
      setSendSource('video-file');
      setIsSending(true);
      setStatusBanner(`✅ 正在实时同步手机视频「${file.name}」到电脑舞台！`);
      activeBridge.startSender(vid, setStats);
    };

    vid.onloadeddata = () => {
      beginStreamingVideo();
      vid.play().catch(() => {
        // Even if iOS requires an extra tap on play, startSender already sends the loaded first frame!
      });
    };

    try {
      await vid.play();
      beginStreamingVideo();
    } catch {
      // Wait for onloadeddata or user tap on video play button
    }
  };

  // 1-Click Synthetic Dynamic Portrait Test Stream (works immediately without picking any file!)
  const handleStartTestAvatarStream = () => {
    setErrorMsg(null);
    stopLocalCapture(false);

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 192;
    const ctx = canvas.getContext('2d')!;
    let t = 0;

    const drawFrame = () => {
      t += 0.08;
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, 256, 192);

      const cx = 128 + Math.sin(t * 1.7) * 28;
      const cy = 62 + Math.cos(t * 2.3) * 10;

      // Glowing aura backdrop
      const grad = ctx.createRadialGradient(cx, cy + 25, 8, cx, cy + 25, 88);
      grad.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
      grad.addColorStop(0.45, 'rgba(255, 89, 0, 0.75)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 256, 192);

      // Head & shoulders portrait silhouette
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(cx, cy, 24, 0, Math.PI * 2);
      ctx.fill();

      ctx.beginPath();
      ctx.roundRect(cx - 46, cy + 28, 92, 85, 26);
      ctx.fill();

      // Raising arms animation
      ctx.strokeStyle = '#FFD8BE';
      ctx.lineWidth = 12;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - 42, cy + 44);
      ctx.lineTo(cx - 74, cy + 10 + Math.sin(t * 3.2) * 28);
      ctx.moveTo(cx + 42, cy + 44);
      ctx.lineTo(cx + 74, cy + 10 - Math.sin(t * 3.2) * 28);
      ctx.stroke();
    };

    drawFrame();
    synthAnimRef.current = window.setInterval(drawFrame, 40);
    setFileName('手机动态人像测试源');
    setSendSource('test-avatar');
    setIsSending(true);
    setStatusBanner('✅ 正在从手机向电脑实时推送动态测试人像（请看电脑舞台中央）！');
    activeBridge.startSender(canvas, setStats);
  };

  const handlePointerTouchPad = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / (rect.width || 1)) * 2 - 1;
    const y = -(((e.clientY - rect.top) / (rect.height || 1)) * 2 - 1);
    void activeBridge.sendControl({
      pointerX: +x.toFixed(3),
      pointerY: +y.toFixed(3),
    });
  };

  return (
    <div
      className={
        props.standalonePhonePage
          ? 'fixed inset-0 z-50 bg-[#171819] text-[#F4F4F2] overflow-y-auto'
          : 'fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3'
      }
    >
      <div
        className={
          props.standalonePhonePage
            ? 'w-full min-h-screen bg-[#171819] flex flex-col'
            : 'w-full max-w-2xl rounded-2xl bg-[#171819] border border-[var(--line-2)] overflow-hidden flex flex-col max-h-[92vh]'
        }
      >
        {/* Header */}
        <div className="px-4 py-3 bg-[#1D1E1F] border-b border-[var(--line)] flex items-center justify-between sticky top-0 z-20">
          <div className="flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-[#FF5900]" />
            <span className="text-xs font-semibold tracking-wider text-[#F4F4F2]">
              {props.standalonePhonePage
                ? '风翮 WINDWINGS · 手机人像图片/视频无线推送台'
                : '风翮 WINDWINGS · OBS 虚拟相机 / 窗口直抓 (0ms) & 手机无线接入中心'}
            </span>
          </div>
          {!props.standalonePhonePage && (
            <button
              onClick={props.onClose}
              className="p-1.5 rounded-full text-[#8A8C8E] hover:text-[#F4F4F2] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="p-4 overflow-y-auto vj-scroll space-y-4">
          {/* Live Status Banner */}
          {(isSending || statusBanner) && (
            <div className="p-3 rounded-xl bg-emerald-950/70 border border-emerald-500/50 flex items-center justify-between gap-2">
              <div className="text-xs text-emerald-200 font-medium">
                {statusBanner || `正在向电脑舞台实时同步${fileName ? ` (${fileName})` : ''}…`}
                {isSending && (
                  <span className="ml-2 font-mono text-[11px] text-emerald-300">
                    [已同步 {stats.framesSent} 帧 · 局域网耗时 {stats.rttMs}ms]
                  </span>
                )}
              </div>
              {isSending && (
                <button
                  onClick={() => stopLocalCapture(true)}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-rose-500/25 border border-rose-400 text-rose-200 text-xs font-semibold shrink-0 cursor-pointer"
                >
                  <StopCircle className="w-3.5 h-3.5" />
                  <span>停止同步</span>
                </button>
              )}
            </div>
          )}

          {/* VDO.Ninja 60FPS Wireless Phone -> OBS QR Code Card (Primary Recommended Path!) */}
          {!props.standalonePhonePage && (
            <div className="p-3.5 rounded-[6px] bg-[#121315] border border-[#FF5900]/70 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded-[3px] bg-[#FF5900] text-[#171819] text-[10px] font-mono font-bold">
                    60FPS 无线首选 · 已自动写入 OBS
                  </span>
                  <span className="text-xs font-semibold text-[#F4F4F2] flex items-center gap-1.5">
                    <QrCode className="w-3.5 h-3.5 text-[#FF5900]" />
                    <span>VDO.Ninja 手机扫码直连 OBS（免 USB 线 / 免装 App）</span>
                  </span>
                </div>

                {/* Front / Rear Camera QR Toggle */}
                <div className="flex items-center p-0.5 rounded-[4px] bg-[#171819] border border-white/[0.10]">
                  <button
                    type="button"
                    onClick={() => setVdoFacing('front')}
                    className={`px-2 py-0.5 rounded-[3px] text-[10px] font-medium transition cursor-pointer ${
                      vdoFacing === 'front'
                        ? 'bg-[#FF5900] text-[#171819] font-semibold'
                        : 'text-[#8A8C8E] hover:text-[#F4F4F2]'
                    }`}
                  >
                    前置自拍 (默认)
                  </button>
                  <button
                    type="button"
                    onClick={() => setVdoFacing('environment')}
                    className={`px-2 py-0.5 rounded-[3px] text-[10px] font-medium transition cursor-pointer ${
                      vdoFacing === 'environment'
                        ? 'bg-[#FF5900] text-[#171819] font-semibold'
                        : 'text-[#8A8C8E] hover:text-[#F4F4F2]'
                    }`}
                  >
                    后置高清镜头
                  </button>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-3.5 items-center sm:items-stretch">
                {/* Crisp Offline Scannable QR Code */}
                <div className="p-2 rounded-[6px] bg-white shrink-0 flex flex-col items-center justify-center shadow-lg">
                  <QRCodeSvg value={vdoPushUrl} size={146} />
                  <div className="mt-1 text-[9px] font-mono font-bold text-[#171819] tracking-wider">
                    {vdoFacing === 'front' ? 'SCAN · 前置自拍 60FPS' : 'SCAN · 后置镜头 60FPS'}
                  </div>
                </div>

                {/* 3-Step Instant Flow + OBS Actions */}
                <div className="flex-1 min-w-0 flex flex-col justify-between space-y-2.5">
                  <div className="text-[11px] text-[#F4F4F2]/90 leading-relaxed space-y-1">
                    <div>
                      <span className="font-mono text-[#FF5900] font-bold">STEP 1</span>{' '}
                      用手机自带相机扫描左侧二维码 → 打开 Safari → 点击允许摄像头权限，你的 60FPS 画面会立刻出现在电脑的{' '}
                      <span className="text-[#FF5900] font-semibold">OBS 窗口</span> 里。
                    </div>
                    <div>
                      <span className="font-mono text-[#FF5900] font-bold">STEP 2</span>{' '}
                      点击下方按钮把 OBS 画面 0ms 接入风翮舞台（两种方式任选：点左侧「抓 OBS 窗口」1 秒即通，或在 OBS 右下角点「启动虚拟摄像机」后点右侧枚举选中 <span className="font-mono text-[#A8BBD6]">OBS Virtual Camera</span>）。
                    </div>
                  </div>

                  {/* Direct 0ms OBS -> Stage Action Buttons */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        props.onStartScreenCapture();
                        props.onClose();
                      }}
                      className="flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-[4px] bg-[#FF5900] hover:bg-[#FF7A2F] text-[#171819] text-[11px] font-semibold transition cursor-pointer"
                    >
                      <MonitorUp className="w-3.5 h-3.5" />
                      <span>零延迟抓取 OBS 窗口 (0ms)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        props.onSelectCameraDevice(undefined);
                        props.onClose();
                      }}
                      className="flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-[4px] bg-[#1D1E1F] border border-white/[0.14] hover:border-[#FF5900] text-[#F4F4F2] text-[11px] font-medium transition cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5 text-[#FF5900]" />
                      <span>直连 OBS 虚拟摄像机</span>
                    </button>
                  </div>

                  {/* Copyable Phone Push URL & OBS View URL */}
                  <div className="p-2 rounded-[4px] bg-[#171819] border border-white/[0.08] flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[9px] font-mono text-[#8A8C8E]">
                        手机扫码链接 (房间号: {DEFAULT_VDO_STREAM_ID}) · OBS 接收源已自动配置完毕
                      </div>
                      <div className="text-[10px] font-mono text-[#A8BBD6] truncate select-all">
                        {vdoPushUrl}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(vdoPushUrl);
                        setVdoCopied(true);
                        window.setTimeout(() => setVdoCopied(false), 1800);
                      }}
                      className="px-2 py-1 rounded-[3px] bg-[#1D1E1F] border border-white/[0.12] text-[10px] text-[#F4F4F2] shrink-0 cursor-pointer"
                    >
                      {vdoCopied ? '已复制' : '复制手机链接'}
                    </button>
                  </div>
                  <div className="hidden">{vdoObsViewUrl}</div>
                </div>
              </div>
            </div>
          )}

          {/* Direct Phone Linkage URLs (Always visible at top of modal so user can open on phone or copy in 1 click!) */}
          <div className="p-3 rounded-[6px] bg-[#121315] border border-[#FF5900]/50 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#F4F4F2]">
                手机无线联动入口网址（3KB 极速免加载版 · 手机浏览器秒开）
              </span>
              <a
                href="/phone"
                target="_blank"
                rel="noreferrer"
                className="px-2.5 py-1 rounded-[4px] bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.12] text-[10px] font-mono text-[#A8BBD6] hover:text-[#F4F4F2] transition"
              >
                新标签页打开手机端界面 ↗
              </a>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="p-2 rounded-[4px] bg-[#171819] border border-white/[0.08] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[10px] text-[#FF5900] font-medium">
                    同热点零延迟地址 (推荐 5175 极速直连)
                  </div>
                  <div className="text-[11px] font-mono text-[#F4F4F2] truncate select-all">
                    {lanUrl}
                  </div>
                  <div className="text-[9px] font-mono text-[#8A8C8E] truncate select-all">
                    备用: {lanUrl5174}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(lanUrl);
                    setCopied(true);
                    window.setTimeout(() => setCopied(false), 1800);
                  }}
                  className="px-2 py-1 rounded-[3px] bg-[#1D1E1F] border border-white/[0.12] text-[10px] text-[#F4F4F2] shrink-0 cursor-pointer"
                >
                  {copied ? '已复制' : '复制'}
                </button>
              </div>

              <div className="p-2 rounded-[4px] bg-[#171819] border border-white/[0.08] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[10px] text-[#A8BBD6] font-medium">
                    公网 HTTPS 手机联动地址 (跨网/防路由器隔离)
                  </div>
                  <div className="text-[11px] font-mono text-[#F4F4F2] truncate select-all">
                    {senderUrl}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(senderUrl);
                    setStatusBanner(`已复制手机联动网址：${senderUrl}`);
                  }}
                  className="px-2 py-1 rounded-[3px] bg-[#1D1E1F] border border-white/[0.12] text-[10px] text-[#F4F4F2] shrink-0 cursor-pointer"
                >
                  复制
                </button>
              </div>
            </div>

            {/* 3-Point Mobile Connection Troubleshooting Tip */}
            <div className="pt-1.5 border-t border-white/[0.06] text-[10px] text-[#8A8C8E] leading-relaxed space-y-0.5">
              <div>
                <span className="text-[#FF5900] font-mono">1.</span> 手机请复制后粘贴到系统自带{' '}
                <span className="text-[#F4F4F2]">Safari / Chrome</span> 浏览器地址栏打开（不要在微信聊天里直接点，微信会拦截局域网和外部域名）。
              </div>
              <div>
                <span className="text-[#FF5900] font-mono">2.</span> 打开{' '}
                <span className="font-mono text-[#F4F4F2]">192.168.1.129</span> 局域网地址时，请先暂时关闭手机上的{' '}
                <span className="text-[#F4F4F2]">VPN / 代理软件</span>（否则局域网 IP 会被代理劫持）。
              </div>
              <div>
                <span className="text-[#FF5900] font-mono">3.</span> 若当前 Wi-Fi 路由器开启了设备隔离导致{' '}
                <span className="font-mono">192.168.1.129</span> 不通，请改连手机个人热点，或直接使用右侧的{' '}
                <span className="font-mono text-[#A8BBD6]">https://...trycloudflare.com/phone</span> 公网地址。
              </div>
            </div>
          </div>

          {/* SECTION B (Shown FIRST on Mobile Phone!): Mobile Album Photo/Video & Native Camera Capture */}
          <div className="p-4 rounded-xl bg-[#1D1E1F] border border-[#FF5900]/60 space-y-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded-full bg-[#FF5900] text-[#171819] text-[10px] font-bold">
                  同热点毫秒级直传
                </span>
                <span className="text-xs font-semibold text-[#F4F4F2]">
                  第一步：点击下方任意按钮，把你的人像图片或视频送进电脑舞台
                </span>
              </div>
            </div>

            {/* Hidden Native File Inputs (100% compatible with HTTP LAN IP on iOS Safari & Android Chrome!) */}
            <input
              ref={albumInputRef}
              type="file"
              accept="image/*,video/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handlePickPhoneMedia(f);
                e.target.value = '';
              }}
            />
            <input
              ref={snapPhotoInputRef}
              type="file"
              accept="image/*"
              capture="user"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handlePickPhoneMedia(f);
                e.target.value = '';
              }}
            />
            <input
              ref={snapVideoInputRef}
              type="file"
              accept="video/*"
              capture="user"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handlePickPhoneMedia(f);
                e.target.value = '';
              }}
            />

            {/* Big Mobile-Friendly Action Buttons */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => albumInputRef.current?.click()}
                className="flex items-center justify-center gap-2 py-3 px-4 rounded-[5px] bg-[#FF5900] active:bg-[#FF7A2F] text-[#171819] text-xs font-semibold cursor-pointer"
              >
                <ImageIcon className="w-4 h-4" />
                <span>选择手机相册「人像图片 / 视频」</span>
              </button>

              <button
                type="button"
                onClick={handleStartTestAvatarStream}
                className={`flex items-center justify-center gap-2 py-3 px-4 rounded-[5px] border text-xs font-medium cursor-pointer ${
                  sendSource === 'test-avatar'
                    ? 'bg-[#FF5900]/20 border-[#FF5900] text-[#F4F4F2]'
                    : 'bg-[#121315] border-white/[0.12] text-[#A8BBD6] hover:text-[#F4F4F2]'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 text-[#FF5900]" />
                <span>一键发送动态测试人像 (测连通)</span>
              </button>

              <button
                type="button"
                onClick={() => snapPhotoInputRef.current?.click()}
                className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-[5px] bg-[#121315] border border-white/[0.10] active:border-[#FF5900] text-[#F4F4F2] text-xs cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5 text-[#FF5900]" />
                <span>调起手机相机「拍张自拍」同步</span>
              </button>

              <button
                type="button"
                onClick={() => snapVideoInputRef.current?.click()}
                className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-[5px] bg-[#121315] border border-white/[0.10] active:border-[#FF5900] text-[#F4F4F2] text-xs cursor-pointer"
              >
                <Film className="w-3.5 h-3.5 text-[#FF5900]" />
                <span>调起手机相机「录段自拍视频」同步</span>
              </button>
            </div>

            {errorMsg && (
              <div className="text-xs text-rose-200 px-3 py-2 rounded-lg bg-rose-950/60 border border-rose-500/40">
                {errorMsg}
              </div>
            )}

            {/* Media Preview Box (No pointer interception so video plays smoothly on iOS/Android) */}
            <div className="relative w-full h-44 rounded-xl bg-black border border-[var(--line)] overflow-hidden flex items-center justify-center">
              {sendSource === 'image-file' && imagePreviewUrl ? (
                <img
                  src={imagePreviewUrl}
                  alt="手机人像图片预览"
                  className="w-full h-full object-contain"
                />
              ) : (
                <video
                  ref={videoRef}
                  className={`w-full h-full object-contain ${
                    sendSource === 'video-file' ? 'opacity-100' : 'opacity-20'
                  }`}
                  playsInline
                  muted
                  loop
                  controls={sendSource === 'video-file'}
                />
              )}

              {!isSending && (
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-4 pointer-events-none">
                  <Radio className="w-6 h-6 text-[#FF5900] mb-1.5" />
                  <div className="text-xs text-[#F4F4F2] font-semibold">
                    当前等待选图或选视频…
                  </div>
                  <div className="text-[11px] text-[#8A8C8E] mt-1">
                    点击上方橙色按钮选择照片/视频，或点「⚡ 一键发送动态测试人像」立刻在电脑大屏看到变化
                  </div>
                </div>
              )}
            </div>

            {/* Step 2: Remote Control Stage IMAG Styles from Phone */}
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#F4F4F2]">
                  第二步：在手机上直接点击切换电脑大屏的 8 种人像后期特效
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void activeBridge.sendControl({ pulse: true });
                    setStatusBanner('⚡ 已向电脑舞台触发强光重拍脉冲！');
                  }}
                  className="flex items-center gap-1 px-3 py-1 rounded-full ww-cta text-xs font-semibold cursor-pointer"
                >
                  <Zap className="w-3.5 h-3.5" />
                  <span>强光脉冲</span>
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {PERFORMER_FX_STYLES.map((st) => {
                  const active = localSelectedStyle === st.id;
                  return (
                    <button
                      type="button"
                      key={st.id}
                      onClick={() => {
                        setLocalSelectedStyle(st.id);
                        void activeBridge.sendControl({ style: st.id });
                        setStatusBanner(`🎨 已遥控电脑大屏切换为「${st.shortLabel}」特效`);
                      }}
                      className={`py-2.5 px-2 rounded-xl border text-xs font-semibold transition cursor-pointer ${
                        active
                          ? 'bg-[#FF5900] border-[#FF5900] text-[#171819]'
                          : 'bg-[#171819] border-[var(--line)] text-[#F4F4F2] active:border-[#FF5900]'
                      }`}
                    >
                      {st.shortLabel}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Dedicated Touch Pad Area (Separate from Video Player) */}
            <div
              onPointerMove={(e) => {
                if (e.buttons > 0) handlePointerTouchPad(e);
              }}
              onPointerDown={handlePointerTouchPad}
              className="w-full h-24 rounded-xl bg-[#121315] border border-dashed border-[#FF5900]/45 flex flex-col items-center justify-center touch-none select-none cursor-crosshair"
            >
              <span className="text-xs font-semibold text-[#FFD8BE]">
                👆 无线舞台触控板（在此区域滑动手指可牵引电脑舞台粒子与视角）
              </span>
              <span className="text-[10px] text-[#8A8C8E] mt-0.5">
                已与上方视频播放器分离，互不干扰
              </span>
            </div>
          </div>

          {/* SECTION A: Only shown on Desktop Computer Modal (Hidden on Mobile Phone to avoid confusion!) */}
          {!props.standalonePhonePage && (
            <div className="p-3.5 rounded-xl bg-[#1D1E1F] border border-[var(--line)] space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded-full bg-[#A8BBD6]/20 text-[#A8BBD6] text-[10px] font-bold">
                    电脑端 0ms 满帧直连
                  </span>
                  <span className="text-xs font-semibold text-[#F4F4F2]">
                    电脑本机通道：OBS 虚拟摄像机 / 手机投屏窗口直抓 / 本机摄像头
                  </span>
                </div>
                <button
                  onClick={props.onRefreshDevices}
                  className="flex items-center gap-1 px-2 py-1 rounded-lg bg-[#171819] border border-[var(--line)] text-[10px] text-[#A8BBD6] hover:text-[#F4F4F2] cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>刷新设备</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  onClick={() => {
                    props.onStartScreenCapture();
                    props.onClose();
                  }}
                  className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-[5px] bg-[#FF5900]/16 border border-[#FF5900]/60 hover:bg-[#FF5900] text-[#F4F4F2] hover:text-[#171819] text-xs font-medium transition cursor-pointer"
                >
                  <MonitorUp className="w-3.5 h-3.5" />
                  <span>零延迟抓取 OBS / 手机投屏窗口 (0ms)</span>
                </button>

                <button
                  onClick={() => {
                    props.onSelectCameraDevice(undefined);
                    props.onClose();
                  }}
                  className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-[5px] bg-[#121315] border border-white/[0.10] hover:border-[#FF5900] text-[#F4F4F2] text-xs font-medium transition cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5 text-[#FF5900]" />
                  <span>开启电脑摄像头 / 枚举 OBS 设备</span>
                </button>
              </div>

              {props.videoDevices.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                  {props.videoDevices.map((dev, idx) => (
                    <button
                      key={dev.deviceId || idx}
                      onClick={() => {
                        props.onSelectCameraDevice(dev.deviceId);
                        props.onClose();
                      }}
                      className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[#171819] hover:bg-[#26110A] border border-[var(--line)] hover:border-[#FF5900] text-left text-[11px] text-[#F4F4F2] transition cursor-pointer"
                    >
                      <Video className="w-3.5 h-3.5 text-[#FF5900] shrink-0" />
                      <span className="truncate">
                        {dev.label || `视频输入设备 #${idx + 1}`}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {/* Direct Phone Sender URL */}
              <div className="p-2 rounded-xl bg-[#121314] border border-[var(--line)] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[10px] text-[#8A8C8E]">
                    手机同热点零延迟地址: <span className="font-mono text-[#FF5900]">{lanUrl}</span>
                  </div>
                  <div className="text-[10px] font-mono text-[#A8BBD6] truncate">{senderUrl}</div>
                </div>
                <button
                  onClick={() => {
                    void navigator.clipboard?.writeText(lanUrl);
                    setCopied(true);
                    window.setTimeout(() => setCopied(false), 1800);
                  }}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#1D1E1F] border border-[var(--line)] text-[10px] text-[#F4F4F2] shrink-0 cursor-pointer"
                >
                  {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  <span>{copied ? '已复制局域网地址' : '复制局域网地址'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
