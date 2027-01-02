import { useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Platform, Pressable, ScrollView, View } from 'react-native';
import {
  ActivityIndicator,
  Button,
  Card,
  Chip,
  Divider,
  Surface,
  Text,
  TextInput,
  useTheme,
} from 'react-native-paper';
import { API_URL } from '../config';

function formatDuration(sec) {
  const n = Number(sec);
  if (!Number.isFinite(n) || n <= 0) return null;
  const mins = Math.floor(n / 60);
  const rem = Math.floor(n % 60);
  return `${mins}:${rem < 10 ? '0' : ''}${rem}`;
}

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
  const [candidates, setCandidates] = useState([]);
  const [loading, setLoading] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [searchArtist, setSearchArtist] = useState('');
  const [searchTitle, setSearchTitle] = useState('');
  const preferSynced = lyricsMode !== 'plain';
  const [useSynced, setUseSynced] = useState(false);
  const [syncOffset, setSyncOffset] = useState(0);
  const [activeIndex, setActiveIndex] = useState(-1);

  const syncedLines = useMemo(
    () => parseLrc(lyrics?.syncedLyrics),
    [lyrics?.syncedLyrics]
  );

  const applyCandidate = (cand) => {
    if (!cand) return;
    setLyrics({
      found: true,
      id: cand.id,
      source: cand.source,
      sourceLabel: cand.sourceLabel,
      accuracy: cand.accuracy,
      synced: cand.synced,
      instrumental: cand.instrumental,
      plainLyrics: cand.plainLyrics,
      syncedLyrics: cand.syncedLyrics,
      trackName: cand.trackName,
      artistName: cand.artistName,
      albumName: cand.albumName,
      duration: cand.duration,
    });
    setSyncOffset(0);
    setActiveIndex(-1);
    lineOffsetsRef.current = {};
    const canSync =
      Boolean(cand.syncedLyrics) &&
      track?.offsetSeconds !== null &&
      track?.offsetSeconds !== undefined;
    setUseSynced(preferSynced && canSync);
    setPickerOpen(false);
  };

  const runLyricsSearch = async ({ artist, title, album, duration }, isActive = () => true, selectBest = true) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        artist: artist || '',
        title: title || '',
      });
      if (album) params.set('album', album);
      if (duration) params.set('duration', String(duration));

      const response = await fetch(`${API_URL}/api/lyrics?${params.toString()}`);
      const data = await response.json();
      if (!isActive()) return;

      const list = Array.isArray(data?.candidates) ? data.candidates : [];
      setCandidates(list);

      if (selectBest) {
        setLyrics(data);
        const canSync =
          Boolean(data?.syncedLyrics) &&
          track?.offsetSeconds !== null &&
          track?.offsetSeconds !== undefined;
        setUseSynced(preferSynced && canSync);
      }
    } catch {
      if (isActive() && selectBest) {
        setLyrics({ found: false });
        setCandidates([]);
        setUseSynced(false);
      }
    } finally {
      if (isActive()) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    setSyncOffset(0);
    setActiveIndex(-1);
    setPickerOpen(false);
    setSearchArtist(track?.artist || '');
    setSearchTitle(track?.title || '');
    lineOffsetsRef.current = {};

    if (!track?.artist || !track?.title) {
      setLyrics(null);
      setCandidates([]);
      setUseSynced(false);
      return;
    }

    let active = true;
    runLyricsSearch(
      {
        artist: track.artist,
        title: track.title,
        album: track.album,
        duration: track.duration,
      },
      () => active,
      true
    );

    return () => {
      active = false;
    };
  }, [track?.artist, track?.title, track?.album, track?.duration]);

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

  const handleManualSearch = () => {
    const a = searchArtist.trim();
    const t = searchTitle.trim();
    if (!a && !t) return;
    runLyricsSearch(
      { artist: a, title: t, duration: track?.duration },
      () => true,
      false
    );
  };

  const subtitleText = (() => {
    if (pickerOpen) {
      return candidates.length > 0
        ? `${candidates.length} match${candidates.length === 1 ? '' : 'es'} found`
        : 'Search lyric sources';
    }
    if (lyrics?.instrumental) {
      return `Instrumental${lyrics?.sourceLabel ? ` • ${lyrics.sourceLabel}` : ''}`;
    }
    if (lyrics?.found) {
      const parts = [];
      parts.push(useSynced && hasSynced ? 'Synced' : 'Plain');
      if (lyrics.sourceLabel) parts.push(lyrics.sourceLabel);
      if (typeof lyrics.accuracy === 'number') parts.push(`${lyrics.accuracy}%`);
      return parts.join(' • ');
    }
    return 'LRCLIB • NetEase • lyrics.ovh';
  })();

  return (
    <Card mode="elevated" style={containerStyle}>
      <Card.Title
        title="Lyrics"
        titleVariant={fullHeight ? 'titleLarge' : 'titleMedium'}
        subtitle={subtitleText}
        right={() => (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginRight: 6 }}>
            <Chip
              compact
              mode={pickerOpen ? 'flat' : 'outlined'}
              onPress={() => setPickerOpen((prev) => !prev)}
            >
              {pickerOpen
                ? 'Close'
                : candidates.length > 0
                ? `Matches (${candidates.length})`
                : 'Sources'}
            </Chip>
            {hasSynced && !pickerOpen ? (
              <Chip
                compact
                mode={useSynced ? 'flat' : 'outlined'}
                onPress={() => onChangeLyricsMode?.(preferSynced ? 'plain' : 'synced')}
              >
                {useSynced ? 'Synced' : 'Plain'}
              </Chip>
            ) : null}
          </View>
        )}
      />
      <Divider />

      {!pickerOpen && useSynced && hasSynced ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingHorizontal: 14,
            paddingTop: 8,
            paddingBottom: 4,
            gap: 6,
          }}
        >
          <Text variant="labelSmall" style={{ opacity: 0.72, flexShrink: 1 }}>
            {`Tap a line to sync${syncOffset !== 0 ? ` (${syncOffset > 0 ? '+' : ''}${syncOffset.toFixed(1)}s)` : ''}`}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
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
          </View>
        </View>
      ) : null}

      <Card.Content style={fullHeight ? { flex: 1, paddingTop: 10, paddingBottom: 16 } : { paddingTop: 10 }}>
        {pickerOpen ? (
          <View style={fullHeight ? { flex: 1 } : { maxHeight: 420 }}>
            <View style={{ gap: 6, marginBottom: 10 }}>
              <TextInput
                mode="outlined"
                dense
                label="Artist"
                value={searchArtist}
                onChangeText={setSearchArtist}
                onSubmitEditing={handleManualSearch}
              />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <TextInput
                  mode="outlined"
                  dense
                  label="Title"
                  value={searchTitle}
                  onChangeText={setSearchTitle}
                  onSubmitEditing={handleManualSearch}
                  style={{ flex: 1 }}
                />
                <Button
                  mode="contained-tonal"
                  compact
                  disabled={loading || (!searchArtist.trim() && !searchTitle.trim())}
                  onPress={handleManualSearch}
                >
                  Search
                </Button>
              </View>
            </View>

            {loading ? (
              <View style={{ paddingVertical: 24, alignItems: 'center' }}>
                <ActivityIndicator size="small" />
                <Text variant="bodySmall" style={{ marginTop: 6, opacity: 0.72 }}>
                  Searching LRCLIB, NetEase & lyrics.ovh…
                </Text>
              </View>
            ) : candidates.length === 0 ? (
              <View style={{ paddingVertical: 20, alignItems: 'center', gap: 8 }}>
                <Text variant="bodySmall" style={{ textAlign: 'center', opacity: 0.75 }}>
                  No matches found across lyric sources.
                </Text>
                <Button mode="outlined" compact onPress={openGeniusSearch}>
                  Search Genius
                </Button>
              </View>
            ) : (
              <ScrollView
                style={fullHeight ? { flex: 1 } : { maxHeight: 300 }}
                showsVerticalScrollIndicator={true}
                contentContainerStyle={{ gap: 8, paddingRight: 10, paddingBottom: 10 }}
              >
                {candidates.map((cand) => {
                  const isActiveCand = lyrics?.id && lyrics.id === cand.id;
                  const durLabel = formatDuration(cand.duration);
                  const diffLabel =
                    typeof cand.durationDiffSec === 'number'
                      ? cand.durationDiffSec === 0
                        ? 'exact'
                        : `±${cand.durationDiffSec}s`
                      : null;

                  return (
                    <Pressable
                      key={cand.id}
                      onPress={() => applyCandidate(cand)}
                      style={({ pressed, hovered }) => ({
                        padding: 10,
                        borderRadius: 10,
                        borderWidth: isActiveCand ? 1.5 : 1,
                        borderColor: isActiveCand
                          ? theme.colors.primary
                          : theme.colors.outlineVariant,
                        backgroundColor: isActiveCand
                          ? theme.colors.secondaryContainer
                          : hovered
                          ? theme.colors.surfaceVariant
                          : 'transparent',
                        opacity: pressed ? 0.72 : 1,
                      })}
                    >
                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 6,
                        }}
                      >
                        <Text
                          variant="labelLarge"
                          numberOfLines={1}
                          style={{ fontWeight: '700', flexShrink: 1 }}
                        >
                          {cand.trackName}
                        </Text>
                        <Text
                          variant="labelSmall"
                          style={{
                            fontWeight: '700',
                            color:
                              cand.accuracy >= 85
                                ? theme.colors.primary
                                : theme.colors.onSurfaceVariant,
                          }}
                        >
                          {`${cand.accuracy}%`}
                        </Text>
                      </View>
                      <Text
                        variant="bodySmall"
                        numberOfLines={1}
                        style={{ opacity: 0.75, marginTop: 2 }}
                      >
                        {[cand.artistName, cand.albumName].filter(Boolean).join(' • ')}
                      </Text>
                      <View
                        style={{
                          flexDirection: 'row',
                          flexWrap: 'wrap',
                          alignItems: 'center',
                          gap: 5,
                          marginTop: 7,
                        }}
                      >
                        <Surface
                          elevation={0}
                          style={{
                            paddingHorizontal: 7,
                            paddingVertical: 2,
                            borderRadius: 6,
                            backgroundColor: cand.synced
                              ? theme.colors.primary
                              : 'transparent',
                            borderWidth: cand.synced ? 0 : 1,
                            borderColor: theme.colors.outlineVariant,
                          }}
                        >
                          <Text
                            variant="labelSmall"
                            style={{
                              fontSize: 10,
                              fontWeight: '600',
                              color: cand.synced
                                ? theme.colors.onPrimary
                                : theme.colors.onSurfaceVariant,
                            }}
                          >
                            {cand.instrumental ? 'Instrumental' : cand.synced ? 'Synced' : 'Plain'}
                          </Text>
                        </Surface>
                        <Surface
                          elevation={0}
                          style={{
                            paddingHorizontal: 7,
                            paddingVertical: 2,
                            borderRadius: 6,
                            borderWidth: 1,
                            borderColor: theme.colors.outlineVariant,
                          }}
                        >
                          <Text variant="labelSmall" style={{ fontSize: 10, opacity: 0.85 }}>
                            {cand.sourceLabel}
                          </Text>
                        </Surface>
                        {durLabel ? (
                          <Text variant="labelSmall" style={{ fontSize: 10, opacity: 0.7 }}>
                            {`${durLabel}${diffLabel ? ` (${diffLabel})` : ''}`}
                          </Text>
                        ) : null}
                        {isActiveCand ? (
                          <Text
                            variant="labelSmall"
                            style={{
                              fontSize: 10,
                              fontWeight: '700',
                              color: theme.colors.primary,
                              marginLeft: 'auto',
                            }}
                          >
                            Active
                          </Text>
                        ) : null}
                      </View>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}
          </View>
        ) : loading ? (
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
              No lyrics found for this track.
            </Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button mode="contained-tonal" compact onPress={() => setPickerOpen(true)}>
                Search Sources
              </Button>
              <Button mode="outlined" compact onPress={openGeniusSearch}>
                Genius
              </Button>
            </View>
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
