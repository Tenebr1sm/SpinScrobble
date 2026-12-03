import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import {
  ImageBackground,
  Linking,
  Platform,
  SafeAreaView,
  ScrollView,
  useWindowDimensions,
  View,
} from 'react-native';
import {
  MD3DarkTheme,
  MD3LightTheme,
  Provider as PaperProvider,
  Snackbar,
  Surface,
} from 'react-native-paper';

import EventsBox from './components/EventsBox';
import HeaderControls from './components/HeaderControls';
import HistoryCard from './components/HistoryCard';
import LastFmAuthBar from './components/LastFmAuthBar';
import NowPlayingCard from './components/NowPlayingCard';
import RecommendationsBar from './components/RecommendationsBar';
import WaitingCard from './components/WaitingCard';
import { useLastFmAuth } from './hooks/useLastFmAuth';
import { useTrackPoller } from './hooks/useTrackPoller';

export default function App() {
  const {
    track,
    history,
    clearHistory,
    connectionError,
    loading,
    statusPhase,
    isPolling,
    togglePolling,
    refreshTrack,
    snackbarMessage,
    setSnackbarMessage,
  } = useTrackPoller();

  const { loggedIn, username, authLoading, login, logout } = useLastFmAuth(
    setSnackbarMessage
  );

  const { width } = useWindowDimensions();
  const isDesktop = width >= 960;

  const [activeTab, setActiveTab] = useState('nowPlaying');
  const [isDarkMode, setIsDarkMode] = useState(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const saved = window.localStorage.getItem('spinscrobble_dark_mode');
      return saved !== null ? JSON.parse(saved) : true;
    }
    return true;
  });

  useEffect(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.localStorage.setItem('spinscrobble_dark_mode', JSON.stringify(isDarkMode));
    }
  }, [isDarkMode]);

  const openLastFmTrack = (targetTrack) => {
    if (!targetTrack) return;
    const url = `https://www.last.fm/music/${encodeURIComponent(
      targetTrack.artist
    )}/_/${encodeURIComponent(targetTrack.title)}`;
    Linking.openURL(url);
  };

  const openDiscogsRelease = (targetTrack) => {
    if (!targetTrack) return;
    const query = `${targetTrack.artist} ${targetTrack.album || targetTrack.title}`;
    const url = `https://www.discogs.com/search/?q=${encodeURIComponent(
      query
    )}&type=release`;
    Linking.openURL(url);
  };

  const isWaitingScreen = !track || statusPhase === 'waiting';
  const showDesktopSplit = isDesktop && activeTab === 'nowPlaying' && !isWaitingScreen;

  return (
    <PaperProvider
      theme={isDarkMode ? MD3DarkTheme : MD3LightTheme}
      settings={{ icon: () => null }}
    >
      <Surface style={{ flex: 1 }}>
        {/* Dynamic Blurred Album Cover Background */}
        {track?.artworkUrl && !isWaitingScreen ? (
          <ImageBackground
            source={{ uri: track.artworkUrl }}
            blurRadius={70}
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              opacity: isDarkMode ? 0.22 : 0.14,
            }}
          />
        ) : null}

        <SafeAreaView style={{ flex: 1 }}>
          <StatusBar style={isDarkMode ? 'light' : 'dark'} />

          <ScrollView
            contentContainerStyle={{
              position: 'relative',
              flexGrow: 1,
              justifyContent: 'center',
              paddingVertical: 24,
              paddingHorizontal: 20,
            }}
          >
            {/* Top-Right Last.fm Account Bar */}
            <View
              style={
                isDesktop
                  ? {
                      position: 'absolute',
                      top: 16,
                      right: 24,
                      zIndex: 20,
                    }
                  : {
                      width: '100%',
                      maxWidth: 560,
                      alignSelf: 'center',
                      alignItems: 'flex-end',
                      marginBottom: 8,
                    }
              }
            >
              <LastFmAuthBar
                loggedIn={loggedIn}
                username={username}
                authLoading={authLoading}
                onLogin={login}
                onLogout={logout}
              />
            </View>

            <View
              style={{
                width: '100%',
                maxWidth: showDesktopSplit ? 1080 : 560,
                alignSelf: 'center',
              }}
            >
              <HeaderControls
                isPolling={isPolling}
                onTogglePolling={togglePolling}
                isDarkMode={isDarkMode}
                onToggleTheme={() => setIsDarkMode((prev) => !prev)}
                activeTab={activeTab}
                onTabChange={setActiveTab}
                historyCount={history.length}
              />

              {activeTab === 'nowPlaying' ? (
                !isWaitingScreen ? (
                  <View
                    style={{
                      flexDirection: isDesktop ? 'row' : 'column',
                      alignItems: 'flex-start',
                      gap: 24,
                    }}
                  >
                    {/* Left Column: Now Playing Card */}
                    <View style={{ width: isDesktop ? 440 : '100%' }}>
                      <NowPlayingCard
                        track={track}
                        isNewSongBannerVisible={statusPhase === 'detected'}
                        onOpenDiscogs={openDiscogsRelease}
                        onOpenLastFm={openLastFmTrack}
                      />
                    </View>

                    {/* Right Column on Desktop (or Stacked Below on Mobile) */}
                    <View
                      style={{
                        flex: isDesktop ? 1 : 0,
                        minWidth: isDesktop ? 0 : undefined,
                        width: isDesktop ? undefined : '100%',
                        gap: 20,
                      }}
                    >
                      <RecommendationsBar track={track} />
                      <EventsBox track={track} />
                    </View>
                  </View>
                ) : (
                  <WaitingCard
                    loading={loading}
                    isPolling={isPolling}
                    connectionError={connectionError}
                    onRetry={refreshTrack}
                  />
                )
              ) : (
                <HistoryCard
                  history={history}
                  onClear={clearHistory}
                  onSelectTrack={openLastFmTrack}
                />
              )}
            </View>
          </ScrollView>

          <Snackbar
            visible={Boolean(snackbarMessage)}
            onDismiss={() => setSnackbarMessage('')}
            duration={3500}
            action={{
              label: 'Dismiss',
              onPress: () => setSnackbarMessage(''),
            }}
          >
            {snackbarMessage}
          </Snackbar>
        </SafeAreaView>
      </Surface>
    </PaperProvider>
  );
}