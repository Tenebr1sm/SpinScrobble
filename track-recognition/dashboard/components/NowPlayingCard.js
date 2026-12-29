import { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, View } from 'react-native';
import { Button, Card, Chip, Divider, List, ProgressBar, Surface, Text, TextInput } from 'react-native-paper';

const DEFAULT_DURATION_SECONDS = 210; // 3:30 fallback for vinyl tracks

function formatTime(totalSeconds) {
  const mins = Math.floor(totalSeconds / 60);
  const secs = Math.floor(totalSeconds % 60);
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

export default function NowPlayingCard({
  track,
  isNewSongBannerVisible,
  onOpenDiscogs,
  onOpenLastFm,
  onSelectAlbum,
  onResetAlbum,
  onSelectArtist,
  onResetArtist,
  onSelectTitle,
  onResetTitle,
}) {
  const [imageFailed, setImageFailed] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [artistPickerOpen, setArtistPickerOpen] = useState(false);
  const [titlePickerOpen, setTitlePickerOpen] = useState(false);
  const [customAlbum, setCustomAlbum] = useState('');
  const [customArtist, setCustomArtist] = useState('');
  const [customTitle, setCustomTitle] = useState('');
  const [savingAlbum, setSavingAlbum] = useState(false);
  const [savingArtist, setSavingArtist] = useState(false);
  const [savingTitle, setSavingTitle] = useState(false);
  const fadeAnim = useRef(new Animated.Value(0)).current;

  // Intercept the raw duration from the backend
  const rawDuration = track?.duration ? Number(track.duration) : 0;
  
  // If the number is massive (over 10,000), it is definitely in milliseconds.
  // Divide by 1000 to convert to seconds. Otherwise, leave it as is.
  const durationInSeconds = rawDuration > 10000 ? Math.floor(rawDuration / 1000) : rawDuration;

  const totalDuration =
    durationInSeconds > 0
      ? durationInSeconds
      : DEFAULT_DURATION_SECONDS;

  useEffect(() => {
    setImageFailed(false);
  }, [track?.artworkUrl]);

  // Smooth fade-in and elapsed timer anchored to track.startedAt so refreshes keep progress
  useEffect(() => {
    const startMs =
      Number.isFinite(Number(track?.startedAt)) && Number(track?.startedAt) > 0
        ? Number(track.startedAt)
        : Date.now();

    const computeElapsed = () =>
      Math.min(Math.max(0, Math.floor((Date.now() - startMs) / 1000)), totalDuration);

    setElapsedSeconds(computeElapsed());
    setPickerOpen(false);
    setArtistPickerOpen(false);
    setTitlePickerOpen(false);
    setCustomAlbum('');
    setCustomArtist('');
    setCustomTitle('');
    fadeAnim.setValue(0);

    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: 450,
      useNativeDriver: false,
    }).start();

    const timer = setInterval(() => {
      setElapsedSeconds(computeElapsed());
    }, 1000);

    return () => clearInterval(timer);
  }, [track?.artist, track?.title, track?.startedAt, totalDuration, fadeAnim]);

  const progress = Math.min(elapsedSeconds / totalDuration, 1);
  const albumOptions = Array.isArray(track.albumOptions) ? track.albumOptions : [];

  const handleChooseOption = async (option) => {
    if (!onSelectAlbum || !option?.album) return;
    setSavingAlbum(true);
    const ok = await onSelectAlbum(track, option);
    setSavingAlbum(false);
    if (ok) {
      setPickerOpen(false);
      setCustomAlbum('');
    }
  };

  const handleSaveCustomAlbum = async () => {
    const trimmed = customAlbum.trim();
    if (!trimmed) return;
    await handleChooseOption({ album: trimmed });
  };

  const handleResetOverride = async () => {
    if (!onResetAlbum) return;
    setSavingAlbum(true);
    await onResetAlbum(track);
    setSavingAlbum(false);
    setPickerOpen(false);
  };

  const handleSaveCustomArtist = async () => {
    const trimmed = customArtist.trim();
    if (!onSelectArtist || !trimmed) return;
    setSavingArtist(true);
    const ok = await onSelectArtist(track, trimmed);
    setSavingArtist(false);
    if (ok) {
      setArtistPickerOpen(false);
      setCustomArtist('');
    }
  };

  const handleResetArtist = async () => {
    if (!onResetArtist) return;
    setSavingArtist(true);
    await onResetArtist(track);
    setSavingArtist(false);
    setArtistPickerOpen(false);
  };

  const handleSaveCustomTitle = async () => {
    const trimmed = customTitle.trim();
    if (!onSelectTitle || !trimmed) return;
    setSavingTitle(true);
    const ok = await onSelectTitle(track, trimmed);
    setSavingTitle(false);
    if (ok) {
      setTitlePickerOpen(false);
      setCustomTitle('');
    }
  };

  const handleResetTitle = async () => {
    if (!onResetTitle) return;
    setSavingTitle(true);
    await onResetTitle(track);
    setSavingTitle(false);
    setTitlePickerOpen(false);
  };

  return (
    <Animated.View style={{ opacity: fadeAnim }}>
      <Card mode="elevated" style={{ padding: 12 }}>
        <Card.Title
          title={isNewSongBannerVisible ? 'New Song Detected!' : 'Now Playing'}
          subtitle={
            track.confirmedAt ? `Scrobbled at ${track.confirmedAt}` : 'Track Confirmed'
          }
          right={() =>
            isNewSongBannerVisible ? (
              <View style={{ marginRight: 8 }}>
                <Chip mode="flat" compact>
                  New Song Detected!
                </Chip>
              </View>
            ) : null
          }
        />

        {track.artworkUrl && !imageFailed ? (
          <Card.Cover
            source={{ uri: track.artworkUrl }}
            onError={() => setImageFailed(true)}
            resizeMode="contain"
            style={{
              height: 260,
              width: 260,
              alignSelf: 'center',
              backgroundColor: 'transparent',
            }}
          />
        ) : (
          <Surface
            elevation={2}
            style={{
              height: 260,
              width: 260,
              alignSelf: 'center',
              justifyContent: 'center',
              alignItems: 'center',
              borderRadius: 8,
            }}
          >
            <Text variant="labelLarge">Album cover unavailable</Text>
          </Surface>
        )}

        <Card.Content style={{ marginTop: 16, alignItems: 'center' }}>
          {onSelectTitle ? (
            <Pressable
              accessibilityLabel="Change track title"
              onPress={() => {
                setCustomTitle(track.title || '');
                setTitlePickerOpen((prev) => !prev);
                setArtistPickerOpen(false);
                setPickerOpen(false);
              }}
              style={({ pressed }) => ({ opacity: pressed ? 0.65 : 1 })}
            >
              <Text
                variant="titleLarge"
                style={{ fontWeight: 'bold', textAlign: 'center' }}
              >
                {`${track.title}  ✎`}
              </Text>
            </Pressable>
          ) : (
            <Text
              variant="titleLarge"
              style={{ fontWeight: 'bold', textAlign: 'center' }}
            >
              {track.title}
            </Text>
          )}
          {titlePickerOpen ? (
            <Surface
              elevation={1}
              style={{
                width: '100%',
                marginTop: 10,
                padding: 10,
                borderRadius: 10,
              }}
            >
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 4,
                }}
              >
                <Text variant="labelLarge" style={{ fontWeight: 'bold' }}>
                  Preferred title
                </Text>
                <Pressable
                  accessibilityLabel="Close title editor"
                  onPress={() => setTitlePickerOpen(false)}
                  style={{ paddingHorizontal: 6, paddingVertical: 2 }}
                >
                  <Text variant="labelLarge" style={{ opacity: 0.7 }}>
                    ✕
                  </Text>
                </Pressable>
              </View>
              <Text variant="bodySmall" style={{ marginBottom: 8, opacity: 0.8 }}>
                {track.originalTitle && track.originalTitle !== track.title
                  ? `Recognized as "${track.originalTitle}". Saved for future spins.`
                  : 'Saved locally for future spins & scrobbles of this track.'}
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <TextInput
                  mode="outlined"
                  dense
                  label="Track title"
                  value={customTitle}
                  onChangeText={setCustomTitle}
                  onSubmitEditing={handleSaveCustomTitle}
                  style={{ flex: 1 }}
                />
                <Button
                  mode="contained-tonal"
                  compact
                  disabled={savingTitle || !customTitle.trim()}
                  onPress={handleSaveCustomTitle}
                >
                  Save
                </Button>
              </View>
              {track.isCustomTitle && onResetTitle ? (
                <Button
                  compact
                  mode="text"
                  disabled={savingTitle}
                  onPress={handleResetTitle}
                  style={{ alignSelf: 'flex-end', marginTop: 6 }}
                >
                  Reset to {track.originalTitle || 'original'}
                </Button>
              ) : null}
            </Surface>
          ) : null}
          {onSelectArtist ? (
            <Pressable
              accessibilityLabel="Change artist"
              onPress={() => {
                setCustomArtist(track.artist || '');
                setArtistPickerOpen((prev) => !prev);
                setTitlePickerOpen(false);
                setPickerOpen(false);
              }}
              style={({ pressed }) => ({ opacity: pressed ? 0.65 : 1, marginTop: 4 })}
            >
              <Text variant="bodyLarge" style={{ textAlign: 'center' }}>
                {`${track.artist}  ✎`}
              </Text>
            </Pressable>
          ) : (
            <Text variant="bodyLarge" style={{ marginTop: 4, textAlign: 'center' }}>
              {track.artist}
            </Text>
          )}

          {artistPickerOpen ? (
            <Surface
              elevation={1}
              style={{
                width: '100%',
                marginTop: 10,
                padding: 10,
                borderRadius: 10,
              }}
            >
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 4,
                }}
              >
                <Text variant="labelLarge" style={{ fontWeight: 'bold' }}>
                  Preferred artist
                </Text>
                <Pressable
                  accessibilityLabel="Close artist editor"
                  onPress={() => setArtistPickerOpen(false)}
                  style={{ paddingHorizontal: 6, paddingVertical: 2 }}
                >
                  <Text variant="labelLarge" style={{ opacity: 0.7 }}>
                    ✕
                  </Text>
                </Pressable>
              </View>
              <Text variant="bodySmall" style={{ marginBottom: 8, opacity: 0.8 }}>
                {track.originalArtist && track.originalArtist !== track.artist
                  ? `Recognized as "${track.originalArtist}". Saved for future spins.`
                  : 'Saved locally for future spins & scrobbles of this track.'}
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <TextInput
                  mode="outlined"
                  dense
                  label="Artist name"
                  value={customArtist}
                  onChangeText={setCustomArtist}
                  onSubmitEditing={handleSaveCustomArtist}
                  style={{ flex: 1 }}
                />
                <Button
                  mode="contained-tonal"
                  compact
                  disabled={savingArtist || !customArtist.trim()}
                  onPress={handleSaveCustomArtist}
                >
                  Save
                </Button>
              </View>
              {track.isCustomArtist && onResetArtist ? (
                <Button
                  compact
                  mode="text"
                  disabled={savingArtist}
                  onPress={handleResetArtist}
                  style={{ alignSelf: 'flex-end', marginTop: 6 }}
                >
                  Reset to {track.originalArtist || 'original'}
                </Button>
              ) : null}
            </Surface>
          ) : null}

          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              justifyContent: 'center',
              gap: 8,
              marginTop: 10,
            }}
          >
            {track.album ? (
              onSelectAlbum ? (
                <Chip
                  compact
                  accessibilityLabel="Change album"
                  onPress={() => {
                    setPickerOpen((prev) => !prev);
                    setArtistPickerOpen(false);
                    setTitlePickerOpen(false);
                  }}
                >
                  {`${track.album}  ✎`}
                </Chip>
              ) : (
                <Chip compact>{track.album}</Chip>
              )
            ) : onSelectAlbum ? (
              <Chip
                compact
                mode="outlined"
                onPress={() => {
                  setPickerOpen((prev) => !prev);
                  setArtistPickerOpen(false);
                  setTitlePickerOpen(false);
                }}
              >
                + Add album
              </Chip>
            ) : null}
            {track.releaseDate ? (
              <Chip compact>{track.releaseDate.slice(0, 4)}</Chip>
            ) : null}
          </View>

          {pickerOpen ? (
            <Surface
              elevation={1}
              style={{
                width: '100%',
                marginTop: 12,
                padding: 10,
                borderRadius: 10,
              }}
            >
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 2,
                }}
              >
                <Text variant="labelLarge" style={{ fontWeight: 'bold' }}>
                  Pick preferred album
                </Text>
                <Pressable
                  accessibilityLabel="Close album picker"
                  onPress={() => setPickerOpen(false)}
                  style={{ paddingHorizontal: 6, paddingVertical: 2 }}
                >
                  <Text variant="labelLarge" style={{ opacity: 0.7 }}>
                    ✕
                  </Text>
                </Pressable>
              </View>
              <Text variant="bodySmall" style={{ marginBottom: 8, opacity: 0.8 }}>
                Saved locally for future spins of this track.
              </Text>

              {albumOptions.map((opt, idx) => {
                const isSelected =
                  track.album && opt.album.toLowerCase() === track.album.toLowerCase();
                const tags = [];
                if (opt.releaseDate) tags.push(opt.releaseDate.slice(0, 4));
                if (opt.isTwofer) tags.push('Bundle');
                else if (opt.isCompilation) tags.push('Compilation');
                else if (opt.source === 'musicbrainz') tags.push('Original');

                return (
                  <View key={`${opt.album}-${idx}`}>
                    <List.Item
                      title={opt.album}
                      description={tags.join(' • ') || opt.source || undefined}
                      disabled={savingAlbum}
                      onPress={() => handleChooseOption(opt)}
                      right={() =>
                        isSelected ? (
                          <View style={{ justifyContent: 'center' }}>
                            <Chip compact>Selected</Chip>
                          </View>
                        ) : null
                      }
                    />
                    {idx < albumOptions.length - 1 ? <Divider /> : null}
                  </View>
                );
              })}

              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                  marginTop: 10,
                }}
              >
                <TextInput
                  mode="outlined"
                  dense
                  label="Custom album name"
                  value={customAlbum}
                  onChangeText={setCustomAlbum}
                  onSubmitEditing={handleSaveCustomAlbum}
                  style={{ flex: 1 }}
                />
                <Button
                  mode="contained-tonal"
                  compact
                  disabled={savingAlbum || !customAlbum.trim()}
                  onPress={handleSaveCustomAlbum}
                >
                  Save
                </Button>
              </View>

              {track.isCustomAlbum && onResetAlbum ? (
                <Button
                  compact
                  mode="text"
                  disabled={savingAlbum}
                  onPress={handleResetOverride}
                  style={{ alignSelf: 'flex-end', marginTop: 6 }}
                >
                  Reset saved override
                </Button>
              ) : null}
            </Surface>
          ) : null}

          {/* Simulated Vinyl Playback Progress */}
          <View style={{ width: '100%', marginTop: 18 }}>
            <ProgressBar progress={progress} />
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                marginTop: 6,
              }}
            >
              <Text variant="labelSmall">{formatTime(elapsedSeconds)}</Text>
              <Text variant="labelSmall">{formatTime(totalDuration)}</Text>
            </View>
          </View>
        </Card.Content>

        <Card.Actions style={{ justifyContent: 'center', marginTop: 8 }}>
          <Button mode="outlined" onPress={() => onOpenDiscogs(track)}>
            Discogs
          </Button>
          <Button mode="contained-tonal" onPress={() => onOpenLastFm(track)}>
            View on Last.fm
          </Button>
        </Card.Actions>
      </Card>
    </Animated.View>
  );
}