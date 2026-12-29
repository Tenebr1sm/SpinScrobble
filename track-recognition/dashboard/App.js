import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import {
  ImageBackground,
  Linking,
  Platform,
  Pressable,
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
  Text,
} from 'react-native-paper';

import EventsBox from './components/EventsBox';
import HeaderControls from './components/HeaderControls';
import HistoryCard from './components/HistoryCard';
import LastFmAuthBar from './components/LastFmAuthBar';
import NowPlayingCard from './components/NowPlayingCard';
import RecommendationsBar from './components/RecommendationsBar';
import SettingsCard from './components/SettingsCard';
import WaitingCard from './components/WaitingCard';
import { useLastFmAuth } from './hooks/useLastFmAuth';
import { useTrackPoller } from './hooks/useTrackPoller';

const DEFAULT_WIDGETS = {
  showRecommendations: true,
  showEvents: false,
};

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
    selectAlbumPreference,
    resetAlbumPreference,
    selectArtistPreference,
    resetArtistPreference,
    selectTitlePreference,
    resetTitlePreference,
    snackbarMessage,
    setSnackbarMessage,
  } = useTrackPoller();

  const { loggedIn, username, configured, authLoading, login, logout } = useLastFmAuth(
    setSnackbarMessage
  );

  const { width } = useWindowDimensions();
  const isDesktop = width >= 960;

  const [activeTab, setActiveTab] = useState('nowPlaying');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isDarkMode, setIsDarkMode] = useState(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const saved = window.localStorage.getItem('spinscrobble_dark_mode');
      return saved !== null ? JSON.parse(saved) : true;
    }
    return true;
  });

  const [widgets, setWidgets] = useState(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      try {
        const saved = window.localStorage.getItem('spinscrobble_widgets');
        if (saved) {
          return { ...DEFAULT_WIDGETS, ...JSON.parse(saved) };
        }
      } catch {
        // Ignore malformed localStorage value
      }
    }
    return DEFAULT_WIDGETS;
  });

  useEffect(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.localStorage.setItem('spinscrobble_dark_mode', JSON.stringify(isDarkMode));
    }
  }, [isDarkMode]);

  useEffect(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.localStorage.setItem('spinscrobble_widgets', JSON.stringify(widgets));
    }
  }, [widgets]);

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
  const hasRightSidebar = Boolean(widgets.showRecommendations || widgets.showEvents);
  const showDesktopSplit =
    isDesktop && activeTab === 'nowPlaying' && !isWaitingScreen && hasRightSidebar;
  const onlyRecommendations = widgets.showRecommendations && !widgets.showEvents;
  const onlyEvents = widgets.showEvents && !widgets.showRecommendations;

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
            {/* Top-Right Controls: Last.fm Account Bar + Settings Gear */}
            <View
              style={
                isDesktop
                  ? {
                      position: 'absolute',
                      top: 16,
                      right: 24,
                      zIndex: 20,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 10,
                    }
                  : {
                      width: '100%',
                      maxWidth: 560,
                      alignSelf: 'center',
                      flexDirection: 'row',
                      justifyContent: 'flex-end',
                      alignItems: 'center',
                      gap: 10,
                      marginBottom: 8,
                    }
              }
            >
              <LastFmAuthBar
                loggedIn={loggedIn}
                username={username}
                configured={configured}
                authLoading={authLoading}
                onLogin={login}
                onOpenSettings={() => setSettingsOpen(true)}
              />
              <Pressable
                accessibilityLabel={settingsOpen ? 'Close settings' : 'Open settings'}
                onPress={() => setSettingsOpen((prev) => !prev)}
                style={({ pressed, hovered }) => ({
                  width: 36,
                  height: 36,
                  borderRadius: 18,
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderWidth: 1,
                  borderColor: settingsOpen
                    ? isDarkMode
                      ? '#d0bcff'
                      : '#6750a4'
                    : isDarkMode
                    ? 'rgba(255,255,255,0.22)'
                    : 'rgba(0,0,0,0.18)',
                  backgroundColor: settingsOpen
                    ? isDarkMode
                      ? 'rgba(208,188,255,0.18)'
                      : 'rgba(103,80,164,0.12)'
                    : hovered
                    ? isDarkMode
                      ? 'rgba(255,255,255,0.1)'
                      : 'rgba(0,0,0,0.06)'
                    : 'transparent',
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <Text style={{ fontSize: 18, lineHeight: 20 }}>⚙</Text>
              </Pressable>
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
                onTabChange={(nextTab) => {
                  setSettingsOpen(false);
                  setActiveTab(nextTab);
                }}
                historyCount={history.length}
              />

              {activeTab === 'nowPlaying' ? (
                !isWaitingScreen ? (
                  <View
                    style={{
                      flexDirection: isDesktop ? 'row' : 'column',
                      alignItems: isDesktop ? 'stretch' : 'flex-start',
                      gap: 24,
                    }}
                  >
                    {/* Left Column: Now Playing Card */}
                    <View style={{ width: showDesktopSplit ? 440 : '100%' }}>
                      <NowPlayingCard
                        track={track}
                        isNewSongBannerVisible={statusPhase === 'detected'}
                        onOpenDiscogs={openDiscogsRelease}
                        onOpenLastFm={openLastFmTrack}
                        onSelectAlbum={selectAlbumPreference}
                        onResetAlbum={resetAlbumPreference}
                        onSelectArtist={selectArtistPreference}
                        onResetArtist={resetArtistPreference}
                        onSelectTitle={selectTitlePreference}
                        onResetTitle={resetTitlePreference}
                      />
                    </View>

                    {/* Right Column on Desktop (or Stacked Below on Mobile) */}
                    {hasRightSidebar ? (
                      <View
                        style={{
                          flex: isDesktop ? 1 : 0,
                          minWidth: isDesktop ? 0 : undefined,
                          width: isDesktop ? undefined : '100%',
                          justifyContent: onlyEvents ? 'center' : 'flex-start',
                          gap: 20,
                        }}
                      >
                        {widgets.showRecommendations ? (
                          <RecommendationsBar
                            track={track}
                            expanded={onlyRecommendations}
                          />
                        ) : null}
                        {widgets.showEvents ? (
                          <EventsBox track={track} expanded={onlyEvents} />
                        ) : null}
                      </View>
                    ) : null}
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

          <SettingsCard
            visible={settingsOpen}
            showRecommendations={widgets.showRecommendations}
            onToggleRecommendations={() =>
              setWidgets((prev) => ({
                ...prev,
                showRecommendations: !prev.showRecommendations,
              }))
            }
            showEvents={widgets.showEvents}
            onToggleEvents={() =>
              setWidgets((prev) => ({
                ...prev,
                showEvents: !prev.showEvents,
              }))
            }
            isDarkMode={isDarkMode}
            onToggleTheme={() => setIsDarkMode((prev) => !prev)}
            isPolling={isPolling}
            onTogglePolling={togglePolling}
            lastFmLoggedIn={loggedIn}
            lastFmUsername={username}
            lastFmConfigured={configured}
            lastFmAuthLoading={authLoading}
            onLastFmLogin={login}
            onLastFmLogout={logout}
            onResetWidgets={() => {
              setWidgets(DEFAULT_WIDGETS);
              setSnackbarMessage('Widget settings reset to defaults');
            }}
            onClose={() => setSettingsOpen(false)}
          />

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