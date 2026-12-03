import { useEffect, useRef, useState } from 'react';
import { Animated, View } from 'react-native';
import { Button, Card, Chip, ProgressBar, Surface, Text } from 'react-native-paper';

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
}) {
  const [imageFailed, setImageFailed] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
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

  // Smooth fade-in and playback timer reset whenever the track changes
  useEffect(() => {
    setElapsedSeconds(0);
    fadeAnim.setValue(0);

    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: 450,
      useNativeDriver: false,
    }).start();

    const timer = setInterval(() => {
      setElapsedSeconds((prev) => (prev < totalDuration ? prev + 1 : prev));
    }, 1000);

    return () => clearInterval(timer);
  }, [track?.artist, track?.title, totalDuration, fadeAnim]);

  const progress = Math.min(elapsedSeconds / totalDuration, 1);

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
          <Text
            variant="titleLarge"
            style={{ fontWeight: 'bold', textAlign: 'center' }}
          >
            {track.title}
          </Text>
          <Text variant="bodyLarge" style={{ marginTop: 4, textAlign: 'center' }}>
            {track.artist}
          </Text>

          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              justifyContent: 'center',
              gap: 8,
              marginTop: 10,
            }}
          >
            {track.album ? <Chip compact>{track.album}</Chip> : null}
            {track.releaseDate ? (
              <Chip compact>{track.releaseDate.slice(0, 4)}</Chip>
            ) : null}
          </View>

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
              <Text variant="labelSmall">~{formatTime(totalDuration)}</Text>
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