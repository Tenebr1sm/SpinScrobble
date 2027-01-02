import { View } from 'react-native';
import { ActivityIndicator, Button, Card, Chip, ProgressBar, Surface, Text, useTheme } from 'react-native-paper';
import AudioVisualizer from './AudioVisualizer';

export default function WaitingCard({
  loading,
  isPolling,
  connectionError,
  showVisualizer = true,
  visualizerConfig,
  sheepMode = false,
  lastFmLoggedIn = false,
  lastFmUsername = '',
  lastFmConfigured = true,
  lastFmAuthLoading = false,
  lastFmWaiting = false,
  onLastFmLogin,
  onRetry,
}) {
  const theme = useTheme();

  return (
    <Card mode="contained" style={{ padding: 30 }}>
      {loading || (isPolling && !connectionError) ? (
        <ActivityIndicator size="large" style={{ marginBottom: 16 }} />
      ) : null}

      <Card.Content style={{ alignItems: 'center' }}>
        <Chip mode="outlined" compact style={{ marginBottom: 12 }}>
          {connectionError
            ? 'Connection lost'
            : isPolling
            ? 'Scanning turntable • Listening for next song'
            : 'Listener paused'}
        </Chip>

        <Text variant="titleLarge" style={{ textAlign: 'center', fontWeight: 'bold' }}>
          {connectionError
            ? 'Backend unavailable'
            : isPolling
            ? 'Waiting for Song'
            : 'Polling Paused'}
        </Text>

        <Text
          variant="bodyMedium"
          style={{ textAlign: 'center', marginTop: 10, marginBottom: 16 }}
        >
          {connectionError
            ? 'Check that the backend is running and the API URL is correct.'
            : isPolling
            ? 'Listening to the turntable and matching audio...'
            : 'Resume polling or check manually to detect tracks.'}
        </Text>

        {isPolling && !connectionError ? (
          <View style={{ width: '60%' }}>
            <ProgressBar indeterminate />
          </View>
        ) : null}

        {showVisualizer && !connectionError ? (
          <View style={{ width: '85%', marginTop: 14 }}>
            <AudioVisualizer
              height={34}
              styleMode={visualizerConfig?.style}
              sensitivity={visualizerConfig?.sensitivity}
              colorOverride={visualizerConfig?.color}
              barCount={Math.min(visualizerConfig?.barCount || 16, 32)}
              delaySeconds={visualizerConfig?.delaySeconds}
              sheepMode={sheepMode}
              showDb={visualizerConfig?.showDb !== false}
            />
          </View>
        ) : null}

        {!connectionError && lastFmConfigured && !lastFmLoggedIn && onLastFmLogin ? (
          <Surface
            elevation={1}
            style={{
              width: '100%',
              marginTop: 22,
              padding: 14,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: theme.colors.outlineVariant,
              alignItems: 'center',
              gap: 8,
            }}
          >
            <Text variant="labelLarge" style={{ fontWeight: 'bold', textAlign: 'center' }}>
              Scrobble every spin to Last.fm
            </Text>
            <Text
              variant="bodySmall"
              style={{ textAlign: 'center', opacity: 0.78, maxWidth: 340 }}
            >
              Connect your account to automatically log tracks, keep Now Playing live, and unlock recommendations.
            </Text>
            <Button
              mode="contained"
              compact
              disabled={lastFmAuthLoading || lastFmWaiting}
              onPress={onLastFmLogin}
              style={{ marginTop: 2 }}
            >
              {lastFmWaiting ? 'Waiting for approval...' : 'Connect Last.fm'}
            </Button>
          </Surface>
        ) : !connectionError && lastFmLoggedIn ? (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              marginTop: 18,
              opacity: 0.8,
            }}
          >
            <View
              style={{
                width: 7,
                height: 7,
                borderRadius: 4,
                backgroundColor: '#4ade80',
              }}
            />
            <Text variant="labelSmall">
              {`Scrobbling to Last.fm as ${lastFmUsername}`}
            </Text>
          </View>
        ) : null}
      </Card.Content>

      {(!isPolling || connectionError) && (
        <Card.Actions style={{ justifyContent: 'center', marginTop: 12 }}>
          <Button mode="outlined" onPress={onRetry}>
            Check Now
          </Button>
        </Card.Actions>
      )}
    </Card>
  );
}