import { useEffect, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import { Text, useTheme } from 'react-native-paper';
import { API_URL } from '../config';

const BAND_COUNT = 16;

const SENSITIVITY_MAP = {
  low: 0.7,
  normal: 1.0,
  high: 1.4,
  max: 1.9,
};

function resampleBands(source, targetCount) {
  const n = source.length;
  if (n === 0 || targetCount <= 0) return [];
  if (targetCount === n) return source;
  if (targetCount === 1) return [source[0]];

  const out = new Array(targetCount);
  for (let i = 0; i < targetCount; i += 1) {
    const pos = (i / (targetCount - 1)) * (n - 1);
    const lo = Math.floor(pos);
    const hi = Math.min(n - 1, Math.ceil(pos));
    const frac = pos - lo;
    out[i] = source[lo] * (1 - frac) + source[hi] * frac;
  }
  return out;
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
  ctx.fill();
}

export default function AudioVisualizer({
  height = 40,
  styleMode = 'bars',
  sensitivity = 'normal',
  colorOverride = null,
  barCount = 16,
  delaySeconds = 0,
  sheepMode = false,
  showDb = true,
  fullWidthBottom = false,
}) {
  const theme = useTheme();
  const canvasRef = useRef(null);
  const [displayDb, setDisplayDb] = useState(-100);

  // Mutable refs so incoming SSE packets NEVER trigger React re-renders
  const targetBandsRef = useRef(new Array(BAND_COUNT).fill(0));
  const currentBandsRef = useRef(new Array(BAND_COUNT).fill(0));
  const latestDbRef = useRef(-100);
  const frameQueueRef = useRef([]);
  const propsRef = useRef({});

  propsRef.current = {
    height,
    styleMode,
    sensitivity,
    colorOverride,
    barCount,
    delayMs: Math.max(0, Math.min(3000, Math.round((Number(delaySeconds) || 0) * 1000))),
    sheepMode,
    fullWidthBottom,
    primaryColor: theme.colors.primary,
    mutedColor: theme.colors.outlineVariant,
  };

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || !window.EventSource) {
      return;
    }

    const source = new window.EventSource(`${API_URL}/api/audio-stream`);

    source.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        const nextBands =
          Array.isArray(data?.bands) && data.bands.length === BAND_COUNT ? data.bands : null;
        const nextDb = typeof data?.dbfs === 'number' ? data.dbfs : null;

        const delayMs = propsRef.current.delayMs;
        if (delayMs <= 0) {
          if (frameQueueRef.current.length > 0) frameQueueRef.current = [];
          if (nextBands) targetBandsRef.current = nextBands;
          if (nextDb !== null) latestDbRef.current = nextDb;
          return;
        }

        frameQueueRef.current.push({
          showAt: Date.now() + delayMs,
          bands: nextBands,
          dbfs: nextDb,
        });
        if (frameQueueRef.current.length > 100) {
          frameQueueRef.current.splice(0, frameQueueRef.current.length - 100);
        }
      } catch {
        // Ignore malformed SSE packet
      }
    };

    source.onerror = () => {
      frameQueueRef.current = [];
      targetBandsRef.current = new Array(BAND_COUNT).fill(0);
      latestDbRef.current = -100;
    };

    return () => {
      frameQueueRef.current = [];
      source.close();
    };
  }, []);

  // Throttle optional dBFS text readout to ~4Hz (zero impact when hidden)
  useEffect(() => {
    if (Platform.OS !== 'web' || !showDb || fullWidthBottom) return;
    const timer = setInterval(() => {
      setDisplayDb((prev) => (prev === latestDbRef.current ? prev : latestDbRef.current));
    }, 250);
    return () => clearInterval(timer);
  }, [showDb, fullWidthBottom]);

  // Single GPU-friendly canvas animation loop (zero React re-renders per frame)
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;

    let rafId = null;
    let lastWidth = 0;
    let lastHeight = 0;
    let lastDpr = 1;

    const renderFrame = () => {
      const canvas = canvasRef.current;
      const p = propsRef.current;

      // Flush delayed frames when delaySeconds > 0
      if (frameQueueRef.current.length > 0) {
        const now = Date.now();
        let ready = null;
        while (frameQueueRef.current.length > 0 && frameQueueRef.current[0].showAt <= now) {
          ready = frameQueueRef.current.shift();
        }
        if (ready) {
          if (ready.bands) targetBandsRef.current = ready.bands;
          if (ready.dbfs !== null) latestDbRef.current = ready.dbfs;
        }
      }

      if (canvas) {
        const rect = canvas.getBoundingClientRect();
        const cssW = Math.max(1, Math.round(rect.width));
        const cssH = Math.max(1, Math.round(p.height));
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        if (cssW !== lastWidth || cssH !== lastHeight || dpr !== lastDpr) {
          canvas.width = Math.round(cssW * dpr);
          canvas.height = Math.round(cssH * dpr);
          lastWidth = cssW;
          lastHeight = cssH;
          lastDpr = dpr;
        }

        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, cssW, cssH);

          // Smoothly interpolate toward the latest SSE target bands
          const target = targetBandsRef.current;
          const current = currentBandsRef.current;
          const gain = SENSITIVITY_MAP[p.sensitivity] ?? 1.0;

          const scaled = new Array(BAND_COUNT);
          for (let i = 0; i < BAND_COUNT; i += 1) {
            const t = target[i] || 0;
            const c = current[i] || 0;
            const alpha = t >= c ? 0.45 : 0.2;
            const next = c + (t - c) * alpha;
            current[i] = next < 0.002 ? 0 : next;
            scaled[i] = Math.max(0, Math.min(1, current[i] * gain));
          }

          const requestedCount = Math.max(8, Math.min(128, Number(p.barCount) || 16));
          const halfCount = Math.max(4, Math.round(requestedCount / 2));
          const displayBands = p.fullWidthBottom
            ? [
                ...resampleBands(scaled, halfCount).reverse(),
                ...resampleBands(scaled, requestedCount - halfCount),
              ]
            : resampleBands(scaled, requestedCount);

          const isQuiet = latestDbRef.current <= -65;
          const activeColor = isQuiet
            ? p.mutedColor
            : p.colorOverride || p.primaryColor;

          if (p.sheepMode) {
            const flockCount = p.fullWidthBottom
              ? Math.min(16, displayBands.length)
              : Math.min(8, displayBands.length);
            const flock = resampleBands(scaled, flockCount);
            const fontSize = p.fullWidthBottom ? 22 : 17;
            const maxBounce = Math.max(6, cssH - fontSize - 2);
            const step = cssW / flockCount;
            ctx.font = `${fontSize}px sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            ctx.globalAlpha = 1;
            for (let i = 0; i < flockCount; i += 1) {
              const bounceY = Math.round(flock[i] * maxBounce);
              ctx.fillText('🐑', step * i + step / 2, cssH - bounceY);
            }
          } else if (p.styleMode === 'wave') {
            const len = displayBands.length;
            if (len > 1) {
              const stepX = cssW / (len - 1);
              ctx.beginPath();
              ctx.moveTo(0, cssH - Math.max(2, displayBands[0] * (cssH - 4)));
              for (let i = 1; i < len; i += 1) {
                const prevX = (i - 1) * stepX;
                const prevY = cssH - Math.max(2, displayBands[i - 1] * (cssH - 4));
                const currX = i * stepX;
                const currY = cssH - Math.max(2, displayBands[i] * (cssH - 4));
                ctx.quadraticCurveTo(prevX, prevY, (prevX + currX) / 2, (prevY + currY) / 2);
              }
              const lastX = cssW;
              const lastY = cssH - Math.max(2, displayBands[len - 1] * (cssH - 4));
              ctx.lineTo(lastX, lastY);

              // Stroke
              ctx.strokeStyle = activeColor;
              ctx.lineWidth = 2.5;
              ctx.lineCap = 'round';
              ctx.globalAlpha = isQuiet ? 0.35 : 0.95;
              ctx.stroke();

              // Area fill
              ctx.lineTo(cssW, cssH);
              ctx.lineTo(0, cssH);
              ctx.closePath();
              ctx.fillStyle = activeColor;
              ctx.globalAlpha = isQuiet ? 0.08 : 0.24;
              ctx.fill();
            }
          } else {
            const count = displayBands.length;
            const gap = count > 64 ? 1.5 : count > 40 ? 2 : 3;
            const barW = Math.max(1, (cssW - gap * (count - 1)) / count);
            const radius = Math.min(3, barW / 2);
            const isMirror = p.styleMode === 'mirror';

            ctx.fillStyle = activeColor;
            for (let i = 0; i < count; i += 1) {
              const level = displayBands[i];
              const barH = Math.max(3, Math.round(level * cssH));
              const x = i * (barW + gap);
              const y = isMirror ? (cssH - barH) / 2 : cssH - barH;
              ctx.globalAlpha = isQuiet ? 0.35 : level > 0.72 ? 1 : 0.45 + level * 0.5;
              drawRoundedRect(ctx, x, y, barW, barH, radius);
            }
          }

          ctx.globalAlpha = 1;
        }
      }

      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, []);

  if (Platform.OS !== 'web') {
    return null;
  }

  const isQuiet = displayDb <= -65;

  return (
    <View style={{ width: '100%', flexShrink: 0 }}>
      <View style={{ width: '100%', height }}>
        <canvas
          ref={canvasRef}
          style={{
            display: 'block',
            width: '100%',
            height: '100%',
          }}
        />
      </View>

      {showDb && !fullWidthBottom ? (
        <View
          style={{
            width: '100%',
            flexDirection: 'row',
            justifyContent: 'space-between',
            marginTop: 6,
          }}
        >
          <Text variant="labelSmall" style={{ opacity: 0.55 }}>
            {isQuiet ? 'Silent' : 'Live Input'}
          </Text>
          <Text variant="labelSmall" style={{ opacity: 0.55 }}>
            {displayDb <= -95 ? '— dBFS' : `${displayDb.toFixed(1)} dBFS`}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
