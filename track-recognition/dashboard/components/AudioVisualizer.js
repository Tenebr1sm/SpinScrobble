import { useEffect, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import { Text, useTheme } from 'react-native-paper';
import { API_URL } from '../config';

const BAND_COUNT = 16;
const SILENT_BANDS = Array(BAND_COUNT).fill(0);

const SENSITIVITY_MAP = {
  low: 0.7,
  normal: 1.0,
  high: 1.4,
  max: 1.9,
};

function buildWavePath(values, width, height) {
  if (values.length === 0) return '';
  const stepX = width / (values.length - 1);
  const points = values.map((val, i) => ({
    x: i * stepX,
    y: height - Math.max(2, val * (height - 4)),
  }));

  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1];
    const curr = points[i];
    const midX = ((prev.x + curr.x) / 2).toFixed(1);
    const midY = ((prev.y + curr.y) / 2).toFixed(1);
    d += ` Q ${prev.x.toFixed(1)} ${prev.y.toFixed(1)}, ${midX} ${midY}`;
  }
  const last = points[points.length - 1];
  d += ` T ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
  return d;
}

function resampleBands(source, targetCount) {
  const n = source.length;
  if (n === 0 || targetCount <= 0) return [];
  if (targetCount === n) return source;
  if (targetCount === 1) return [source[0]];

  const out = [];
  for (let i = 0; i < targetCount; i += 1) {
    const pos = (i / (targetCount - 1)) * (n - 1);
    const lo = Math.floor(pos);
    const hi = Math.min(n - 1, Math.ceil(pos));
    const frac = pos - lo;
    out.push(source[lo] * (1 - frac) + source[hi] * frac);
  }
  return out;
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
  const [bands, setBands] = useState(SILENT_BANDS);
  const [dbfs, setDbfs] = useState(-100);
  const frameQueueRef = useRef([]);
  const delayMsRef = useRef(0);

  useEffect(() => {
    delayMsRef.current = Math.max(0, Math.min(3000, Math.round((Number(delaySeconds) || 0) * 1000)));
  }, [delaySeconds]);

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

        if (delayMsRef.current <= 0) {
          frameQueueRef.current = [];
          if (nextBands) setBands(nextBands);
          if (nextDb !== null) setDbfs(nextDb);
          return;
        }

        frameQueueRef.current.push({
          showAt: Date.now() + delayMsRef.current,
          bands: nextBands,
          dbfs: nextDb,
        });
        // Keep queue bounded (~5s max at 20 fps)
        if (frameQueueRef.current.length > 100) {
          frameQueueRef.current.splice(0, frameQueueRef.current.length - 100);
        }
      } catch {
        // Ignore malformed SSE packet
      }
    };

    const flushTimer = setInterval(() => {
      if (frameQueueRef.current.length === 0) return;
      const now = Date.now();
      let ready = null;
      while (frameQueueRef.current.length > 0 && frameQueueRef.current[0].showAt <= now) {
        ready = frameQueueRef.current.shift();
      }
      if (ready) {
        if (ready.bands) setBands(ready.bands);
        if (ready.dbfs !== null) setDbfs(ready.dbfs);
      }
    }, 33);

    source.onerror = () => {
      frameQueueRef.current = [];
      setBands(SILENT_BANDS);
      setDbfs(-100);
    };

    return () => {
      clearInterval(flushTimer);
      frameQueueRef.current = [];
      source.close();
    };
  }, []);

  if (Platform.OS !== 'web') {
    return null;
  }

  const isQuiet = dbfs <= -65;
  const gain = SENSITIVITY_MAP[sensitivity] ?? 1.0;
  const scaledBands = bands.map((v) => Math.max(0, Math.min(1, (Number(v) || 0) * gain)));
  const requestedCount = Math.max(8, Math.min(128, Number(barCount) || 16));
  const halfCount = Math.max(4, Math.round(requestedCount / 2));
  const displayBands = fullWidthBottom
    ? [
        ...resampleBands(scaledBands, halfCount).reverse(),
        ...resampleBands(scaledBands, requestedCount - halfCount),
      ]
    : resampleBands(scaledBands, requestedCount);
  const activeColor = isQuiet
    ? theme.colors.outlineVariant
    : colorOverride || theme.colors.primary;

  const renderWave = () => {
    const svgWidth = fullWidthBottom ? 640 : 320;
    const linePath = buildWavePath(displayBands, svgWidth, height);
    const areaPath = `${linePath} L ${svgWidth} ${height} L 0 ${height} Z`;

    return (
      <View style={{ width: '100%', height, overflow: 'hidden' }}>
        <svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${svgWidth} ${height}`}
          preserveAspectRatio="none"
          style={{ display: 'block' }}
        >
          <path
            d={areaPath}
            fill={activeColor}
            fillOpacity={isQuiet ? 0.08 : 0.24}
            style={{ transition: 'd 40ms ease-out, fill-opacity 90ms ease-out' }}
          />
          <path
            d={linePath}
            fill="none"
            stroke={activeColor}
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeOpacity={isQuiet ? 0.35 : 0.95}
            style={{ transition: 'd 40ms ease-out, stroke-opacity 90ms ease-out' }}
          />
        </svg>
      </View>
    );
  };

  const renderMirror = () => (
    <View
      style={{
        width: '100%',
        height,
        flexDirection: 'row',
        alignItems: 'center',
        gap: displayBands.length > 64 ? 1.5 : displayBands.length > 40 ? 2 : 3,
        paddingHorizontal: 2,
      }}
    >
      {displayBands.map((level, idx) => {
        const barHeight = Math.max(3, Math.round(level * height));
        const isPeak = level > 0.72;
        return (
          <View
            key={idx}
            style={{
              flex: 1,
              height: '100%',
              justifyContent: 'center',
            }}
          >
            <View
              style={{
                width: '100%',
                height: barHeight,
                borderRadius: 4,
                backgroundColor: activeColor,
                opacity: isQuiet ? 0.35 : isPeak ? 1 : 0.48 + level * 0.48,
                transition: 'height 40ms ease-out, opacity 40ms ease-out',
              }}
            />
          </View>
        );
      })}
    </View>
  );

  const renderBars = () => (
    <View
      style={{
        width: '100%',
        height,
        flexDirection: 'row',
        alignItems: 'flex-end',
        gap: displayBands.length > 64 ? 1.5 : displayBands.length > 40 ? 2 : 3,
        paddingHorizontal: 2,
      }}
    >
      {displayBands.map((level, idx) => {
        const barHeight = Math.max(3, Math.round(level * height));
        const isPeak = level > 0.72;
        return (
          <View
            key={idx}
            style={{
              flex: 1,
              height: '100%',
              justifyContent: 'flex-end',
            }}
          >
            <View
              style={{
                width: '100%',
                height: barHeight,
                borderRadius: 3,
                backgroundColor: activeColor,
                opacity: isQuiet ? 0.35 : isPeak ? 1 : 0.45 + level * 0.5,
                transition: 'height 40ms ease-out, opacity 40ms ease-out',
              }}
            />
          </View>
        );
      })}
    </View>
  );

  const renderSheep = () => {
    const flockCount = fullWidthBottom ? Math.min(16, displayBands.length) : Math.min(8, displayBands.length);
    const flock = resampleBands(scaledBands, flockCount);
    const maxBounce = Math.max(8, height - 22);
    return (
      <View
        style={{
          width: '100%',
          height,
          flexDirection: 'row',
          alignItems: 'flex-end',
          justifyContent: 'space-around',
          paddingHorizontal: 6,
        }}
      >
        {flock.map((level, idx) => {
          const bounceY = Math.round(level * maxBounce);
          return (
            <View
              key={idx}
              style={{
                transform: [{ translateY: -bounceY }],
                transition: 'transform 60ms ease-out',
              }}
            >
              <Text style={{ fontSize: fullWidthBottom ? 22 : 17, lineHeight: fullWidthBottom ? 24 : 19 }}>
                🐑
              </Text>
            </View>
          );
        })}
      </View>
    );
  };

  return (
    <View style={{ width: '100%', flexShrink: 0 }}>
      {sheepMode
        ? renderSheep()
        : styleMode === 'wave'
        ? renderWave()
        : styleMode === 'mirror'
        ? renderMirror()
        : renderBars()}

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
            {dbfs <= -95 ? '— dBFS' : `${dbfs.toFixed(1)} dBFS`}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
