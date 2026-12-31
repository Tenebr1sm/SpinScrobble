import { useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Platform, Pressable, ScrollView, View } from 'react-native';
import {
  ActivityIndicator,
  Button,
  Card,
  Chip,
  Divider,
  Text,
  useTheme,
} from 'react-native-paper';
import { API_URL } from '../config';

function parseLrc(lrcText) {
  if (!lrcText || typeof lrcText !== 'string') return [];

  const lines = [];
  const lineRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]\s*(.*)/;

  for (const rawLine of lrcText.split('\n')) {
    const match = rawLine.match(lineRegex);
    if (!match) continue;
    const mins = Number(match[1]);
    const secs = Number(match[2]);
    const fracStr = match[3] || '0';
    const frac = Number(fracStr) / Math.pow(10, fracStr.length);
    const time = mins * 60 + secs + frac;
    const text = (match[4] || '').trim();
    lines.push({ time, text });
  }

  return lines.sort((a, b) => a.time - b.time);
}

export default function LyricsCard({
  track,
  fullHeight = false,
  textSize = 'normal',
  animate = true,
  lyricsMode = 'synced',
  onChangeLyricsMode,
}) {
  const theme = useTheme();
  const scrollRef = useRef(null);
  const lineOffsetsRef = useRef({});

  const [lyrics, setLyrics] = useState(null);
  const [loading, setLoading] = useState(false);
  const preferSynced = lyricsMode !== 'plain';
  const [useSynced, setUseSynced] = useState(false);
  const [syncOffset, setSyncOffset] = useState(0);
  const [activeIndex, setActiveIndex] = useState(-1);

  const syncedLines = useMemo(
    () => parseLrc(lyrics?.syncedLyrics),
    [lyrics?.syncedLyrics]
  );

  useEffect(() => {
    setSyncOffset(0);
    setActiveIndex(-1);
    lineOffsetsRef.current = {};

    if (!track?.artist || !track?.title) {
      setLyrics(null);
      setUseSynced(false);
      return;
    }

    let active = true;

    const fetchLyrics = async () => {
      setLoading(true);
      try {
        const params = new URLSearchParams({
          artist: track.artist,
          title: track.title,
        });
        if (track.album) params.set('album', track.album);
        if (track.duration) params.set('duration', String(track.duration));

        const response = await fetch(`${API_URL}/api/lyrics?${params.toString()}`);
        const data = await response.json();
        if (!active) return;

        setLyrics(data);
        // Honor the user's saved Plain/Synced preference when synced lyrics are available.
        const canSync =
          Boolean(data?.syncedLyrics) &&
          track.offsetSeconds !== null &&
          track.offsetSeconds !== undefined;
        setUseSynced(preferSynced && canSync);
      } catch {
        if (active) {
          setLyrics({ found: false });
          setUseSynced(false);
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    fetchLyrics();
    return () => {
      active = false;
    };
  }, [track?.artist, track?.title, track?.album, track?.duration, track?.offsetSeconds]);

  useEffect(() => {
    const canSync =
      Boolean(lyrics?.syncedLyrics) &&
      track?.offsetSeconds !== null &&
      track?.offsetSeconds !== undefined;
    setUseSynced(preferSynced && canSync);
  }, [preferSynced, lyrics?.syncedLyrics, track?.offsetSeconds]);

  // Track active lyric line when in Synced mode using Shazam's offsetSeconds + elapsed time
  useEffect(() => {
    if (!useSynced || syncedLines.length === 0) {
      setActiveIndex(-1);
      return;
    }

    const baseOffset =
      Number.isFinite(Number(track?.offsetSeconds)) && Number(track?.offsetSeconds) >= 0
        ? Number(track.offsetSeconds)
        : 0;
    const startMs =
      Number.isFinite(Number(track?.startedAt)) && Number(track?.startedAt) > 0
        ? Number(track.startedAt)
        : Date.now();

    const updateLine = () => {
      const elapsedSec = Math.max(0, (Date.now() - startMs) / 1000);
      const positionSec = baseOffset + elapsedSec + syncOffset;

      let nextIdx = -1;
      for (let i = 0; i < syncedLines.length; i += 1) {
        if (syncedLines[i].time <= positionSec) {
          nextIdx = i;
        } else {
          break;
        }
      }

      setActiveIndex((prev) => (prev === nextIdx ? prev : nextIdx));
    };

    updateLine();
    const timer = setInterval(updateLine, 400);
    return () => clearInterval(timer);
  }, [useSynced, syncedLines, track?.offsetSeconds, track?.startedAt, syncOffset]);

  // Auto-scroll active line into view
  useEffect(() => {
    if (!useSynced || activeIndex < 0 || !scrollRef.current) return;
    const y = lineOffsetsRef.current[activeIndex];
    if (typeof y === 'number') {
      scrollRef.current.scrollTo({ y: Math.max(0, y - 140), animated: animate });
    }
  }, [useSynced, activeIndex, animate]);

  if (!track) return null;

  const hasSynced = syncedLines.length > 0;
  const openGeniusSearch = () => {
    const query = `${track.artist} ${track.title}`;
    Linking.openURL(`https://genius.com/search?q=${encodeURIComponent(query)}`);
  };

  const handleSyncToLine = (lineTime, idx) => {
    const baseOffset =
      Number.isFinite(Number(track?.offsetSeconds)) && Number(track?.offsetSeconds) >= 0
        ? Number(track.offsetSeconds)
        : 0;
    const startMs =
      Number.isFinite(Number(track?.startedAt)) && Number(track?.startedAt) > 0
        ? Number(track.startedAt)
        : Date.now();
    const elapsedSec = Math.max(0, (Date.now() - startMs) / 1000);
    const nextOffset = Math.round((lineTime - (baseOffset + elapsedSec)) * 10) / 10;
    setSyncOffset(nextOffset);
    setActiveIndex(idx);
  };

  const fontSize =
    textSize === 'large'
      ? fullHeight
        ? 20
        : 17
      : textSize === 'compact'
      ? fullHeight
        ? 14
        : 13
      : fullHeight
      ? 16
      : 14;
  const lineHeight = Math.round(fontSize * 1.65);

  const containerStyle = fullHeight
    ? {
        flex: 1,
        borderRadius: 20,
        borderWidth: 1,
        borderColor: theme.colors.outlineVariant,
        backgroundColor: theme.colors.elevation.level2,
        paddingTop: 8,
        paddingHorizontal: 8,
        overflow: 'hidden',
      }
    : {
        padding: 8,
        maxHeight: 540,
      };

  const scrollStyle = fullHeight ? { flex: 1 } : { maxHeight: 420 };

  return (
    <Card mode="elevated" style={containerStyle}>
      <Card.Title
        title="Lyrics"
        titleVariant={fullHeight ? 'titleLarge' : 'titleMedium'}
        subtitle={
          lyrics?.instrumental
            ? 'Instrumental'
            : useSynced && hasSynced
            ? `Synced${syncOffset !== 0 ? ` (${syncOffset > 0 ? '+' : ''}${syncOffset.toFixed(1)}s)` : ''} • tap a line to sync`
            : 'via LRCLIB'
        }
        right={() =>
          hasSynced ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginRight: 6 }}>
              {useSynced ? (
                <>
                  <Chip
                    compact
                    mode="outlined"
                    onPress={() => setSyncOffset((v) => Math.round((v - 1) * 10) / 10)}
                  >
                    -1s
                  </Chip>
                  <Chip
                    compact
                    mode="outlined"
                    onPress={() => setSyncOffset((v) => Math.round((v + 1) * 10) / 10)}
                  >
                    +1s
                  </Chip>
                  {syncOffset !== 0 ? (
                    <Chip compact mode="outlined" onPress={() => setSyncOffset(0)}>
                      0s
                    </Chip>
                  ) : null}
                </>
              ) : null}
              <Chip
                compact
                mode={useSynced ? 'flat' : 'outlined'}
                onPress={() => onChangeLyricsMode?.(preferSynced ? 'plain' : 'synced')}
              >
                {useSynced ? 'Synced' : 'Plain'}
              </Chip>
            </View>
          ) : null
        }
      />
      <Divider />

      <Card.Content style={fullHeight ? { flex: 1, paddingTop: 12, paddingBottom: 16 } : { paddingTop: 10 }}>
        {loading ? (
          <View style={{ paddingVertical: 28, alignItems: 'center' }}>
            <ActivityIndicator size="small" />
          </View>
        ) : lyrics?.instrumental ? (
          <Text
            variant={fullHeight ? 'bodyLarge' : 'bodyMedium'}
            style={{ textAlign: 'center', paddingVertical: 28, opacity: 0.75 }}
          >
            Instrumental track — no lyrics.
          </Text>
        ) : !lyrics?.found ? (
          <View style={{ alignItems: 'center', paddingVertical: 22, gap: 10 }}>
            <Text variant="bodySmall" style={{ textAlign: 'center', opacity: 0.75 }}>
              No lyrics found on LRCLIB for this track.
            </Text>
            <Button mode="outlined" compact onPress={openGeniusSearch}>
              Search Genius
            </Button>
          </View>
        ) : useSynced && hasSynced ? (
          <ScrollView
            ref={scrollRef}
            style={scrollStyle}
            showsVerticalScrollIndicator={true}
            contentContainerStyle={{
              paddingVertical: fullHeight ? 24 : 12,
              paddingLeft: 8,
              paddingRight: 22,
            }}
          >
            {syncedLines.map((line, idx) => {
              const isActive = idx === activeIndex;
              return (
                <Pressable
                  key={`${line.time}-${idx}`}
                  accessibilityLabel={`Sync lyrics to line: ${line.text || 'music'}`}
                  onPress={() => handleSyncToLine(line.time, idx)}
                  onLayout={(e) => {
                    lineOffsetsRef.current[idx] = e.nativeEvent.layout.y;
                  }}
                  style={({ hovered, pressed }) => ({
                    borderRadius: 8,
                    paddingHorizontal: 8,
                    backgroundColor: pressed
                      ? theme.colors.secondaryContainer
                      : hovered
                      ? theme.dark
                        ? 'rgba(255,255,255,0.06)'
                        : 'rgba(0,0,0,0.04)'
                      : 'transparent',
                    transform:
                      animate && isActive
                        ? [{ scale: 1.03 }]
                        : [{ scale: 1 }],
                    transition: animate
                      ? 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), background-color 180ms ease'
                      : 'none',
                  })}
                >
                  <Text
                    style={{
                      paddingVertical: fullHeight ? 8 : 5,
                      fontSize: isActive ? fontSize + 2 : fontSize,
                      lineHeight: isActive ? lineHeight + 3 : lineHeight,
                      fontWeight: isActive ? '700' : 'normal',
                      color: isActive
                        ? theme.colors.primary
                        : theme.colors.onSurface,
                      opacity: isActive ? 1 : idx < activeIndex ? 0.42 : 0.62,
                      transition: animate
                        ? 'opacity 200ms ease, color 200ms ease, font-size 180ms ease'
                        : 'none',
                    }}
                  >
                    {line.text || '♪'}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : (
          <ScrollView
            style={scrollStyle}
            showsVerticalScrollIndicator={true}
            contentContainerStyle={{
              paddingVertical: fullHeight ? 16 : 8,
              paddingLeft: 8,
              paddingRight: 22,
            }}
          >
            <Text
              style={{
                fontSize,
                lineHeight,
                color: theme.colors.onSurface,
              }}
            >
              {lyrics?.plainLyrics || syncedLines.map((l) => l.text).join('\n')}
            </Text>
          </ScrollView>
        )}
      </Card.Content>
    </Card>
  );
}
