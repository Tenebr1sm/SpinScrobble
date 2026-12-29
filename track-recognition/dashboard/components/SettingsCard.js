import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
} from 'react-native';
import { Button, Divider, List, Surface, Switch, Text, useTheme } from 'react-native-paper';
import { API_URL } from '../config';

export default function SettingsCard({
  visible,
  showRecommendations,
  onToggleRecommendations,
  showEvents,
  onToggleEvents,
  isDarkMode,
  onToggleTheme,
  isPolling,
  onTogglePolling,
  lastFmLoggedIn,
  lastFmUsername,
  lastFmConfigured,
  lastFmAuthLoading,
  onLastFmLogin,
  onLastFmLogout,
  onResetWidgets,
  onClose,
}) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const drawerWidth = Math.min(Math.max(width - 24, 280), 380);

  const [mounted, setMounted] = useState(visible);
  const slideAnim = useRef(new Animated.Value(visible ? 0 : drawerWidth)).current;
  const backdropAnim = useRef(new Animated.Value(visible ? 1 : 0)).current;

  useEffect(() => {
    if (visible) {
      setMounted(true);
      Animated.parallel([
        Animated.timing(slideAnim, {
          toValue: 0,
          duration: 240,
          useNativeDriver: false,
        }),
        Animated.timing(backdropAnim, {
          toValue: 1,
          duration: 220,
          useNativeDriver: false,
        }),
      ]).start();
    } else if (mounted) {
      Animated.parallel([
        Animated.timing(slideAnim, {
          toValue: drawerWidth,
          duration: 200,
          useNativeDriver: false,
        }),
        Animated.timing(backdropAnim, {
          toValue: 0,
          duration: 180,
          useNativeDriver: false,
        }),
      ]).start(({ finished }) => {
        if (finished) setMounted(false);
      });
    }
  }, [visible, drawerWidth, mounted, slideAnim, backdropAnim]);

  useEffect(() => {
    if (!visible || Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visible, onClose]);

  if (!mounted) return null;

  const lastFmStatus = lastFmLoggedIn
    ? `Connected as ${lastFmUsername}`
    : lastFmConfigured
    ? 'Not connected (optional)'
    : 'Not configured (optional)';

  return (
    <View
      pointerEvents={visible ? 'auto' : 'none'}
      style={{
        position: Platform.OS === 'web' ? 'fixed' : 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 100,
      }}
    >
      {/* Dimmed Backdrop */}
      <Animated.View
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(0,0,0,0.45)',
          opacity: backdropAnim,
        }}
      >
        <Pressable
          accessibilityLabel="Close settings"
          onPress={onClose}
          style={{ flex: 1 }}
        />
      </Animated.View>

      {/* Slide-out Right Drawer */}
      <Animated.View
        style={{
          position: 'absolute',
          top: 0,
          right: 0,
          bottom: 0,
          width: drawerWidth,
          transform: [{ translateX: slideAnim }],
        }}
      >
        <Surface
          elevation={4}
          style={{
            flex: 1,
            borderTopLeftRadius: 18,
            borderBottomLeftRadius: 18,
            overflow: 'hidden',
          }}
        >
          {/* Drawer Header */}
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingHorizontal: 20,
              paddingTop: 20,
              paddingBottom: 14,
            }}
          >
            <View>
              <Text variant="titleLarge" style={{ fontWeight: 'bold' }}>
                Settings
              </Text>
              <Text variant="bodySmall" style={{ opacity: 0.72, marginTop: 2 }}>
                Account, widgets, and preferences
              </Text>
            </View>
            <Pressable
              accessibilityLabel="Close settings"
              onPress={onClose}
              style={({ pressed, hovered }) => ({
                width: 34,
                height: 34,
                borderRadius: 17,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: hovered
                  ? theme.dark
                    ? 'rgba(255,255,255,0.12)'
                    : 'rgba(0,0,0,0.08)'
                  : 'transparent',
                opacity: pressed ? 0.65 : 1,
              })}
            >
              <Text style={{ fontSize: 18, lineHeight: 20 }}>✕</Text>
            </Pressable>
          </View>

          <Divider />

          <ScrollView contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: 18 }}>
            {/* Last.fm Account Section */}
            <Text
              variant="labelLarge"
              style={{ fontWeight: 'bold', marginTop: 16, marginBottom: 6, marginLeft: 8 }}
            >
              Last.fm Account
            </Text>

            <Surface
              elevation={1}
              style={{
                borderRadius: 12,
                padding: 14,
                marginHorizontal: 6,
                marginBottom: 8,
              }}
            >
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  marginBottom: 10,
                }}
              >
                <View
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: 5,
                    backgroundColor: lastFmLoggedIn
                      ? '#4ade80'
                      : lastFmConfigured
                      ? '#fbbf24'
                      : theme.dark
                      ? 'rgba(255,255,255,0.3)'
                      : 'rgba(0,0,0,0.25)',
                  }}
                />
                <View style={{ flex: 1 }}>
                  <Text variant="titleSmall" style={{ fontWeight: 'bold' }}>
                    {lastFmLoggedIn ? lastFmUsername : 'Last.fm'}
                  </Text>
                  <Text variant="bodySmall" style={{ opacity: 0.72 }}>
                    {lastFmStatus}
                  </Text>
                </View>
              </View>

              {lastFmLoggedIn ? (
                <Button
                  mode="outlined"
                  compact
                  disabled={lastFmAuthLoading}
                  onPress={onLastFmLogout}
                >
                  Log out
                </Button>
              ) : lastFmConfigured ? (
                <Button
                  mode="contained-tonal"
                  compact
                  disabled={lastFmAuthLoading}
                  onPress={onLastFmLogin}
                >
                  Connect Last.fm
                </Button>
              ) : (
                <Text variant="bodySmall" style={{ opacity: 0.72 }}>
                  Add LASTFM_API_KEY and LASTFM_API_SECRET to track-recognition/.env to enable scrobbling.
                </Text>
              )}
            </Surface>

            <Divider style={{ marginVertical: 12 }} />

            {/* Widgets Section */}
            <Text
              variant="labelLarge"
              style={{ fontWeight: 'bold', marginBottom: 4, marginLeft: 8 }}
            >
              Dashboard Widgets
            </Text>

            <List.Item
              title="Recommended Tracks"
              description="Similar tracks sidebar on Now Playing"
              right={() => (
                <View style={{ justifyContent: 'center' }}>
                  <Switch
                    value={showRecommendations}
                    onValueChange={onToggleRecommendations}
                  />
                </View>
              )}
            />
            <Divider />

            <List.Item
              title="Upcoming Events"
              description="Mock concert dates preview widget"
              right={() => (
                <View style={{ justifyContent: 'center' }}>
                  <Switch value={showEvents} onValueChange={onToggleEvents} />
                </View>
              )}
            />

            <Divider style={{ marginVertical: 12 }} />

            {/* Preferences Section */}
            <Text
              variant="labelLarge"
              style={{ fontWeight: 'bold', marginBottom: 4, marginLeft: 8 }}
            >
              Preferences
            </Text>

            <List.Item
              title="Dark Mode"
              description="Switch between dark and light themes"
              right={() => (
                <View style={{ justifyContent: 'center' }}>
                  <Switch value={isDarkMode} onValueChange={onToggleTheme} />
                </View>
              )}
            />
            <Divider />

            <List.Item
              title="Live Polling"
              description="Check for track updates every 2s"
              right={() => (
                <View style={{ justifyContent: 'center' }}>
                  <Switch value={isPolling} onValueChange={onTogglePolling} />
                </View>
              )}
            />

            <Divider style={{ marginVertical: 12 }} />

            {/* Connection Info */}
            <Text
              variant="labelLarge"
              style={{ fontWeight: 'bold', marginBottom: 4, marginLeft: 8 }}
            >
              Connection Info
            </Text>

            <List.Item title="Backend API" description={API_URL} />
          </ScrollView>

          <Divider />

          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
              paddingHorizontal: 16,
              paddingVertical: 12,
            }}
          >
            <Button mode="text" compact onPress={onResetWidgets}>
              Reset widgets
            </Button>
            <Button mode="contained-tonal" compact onPress={onClose}>
              Done
            </Button>
          </View>
        </Surface>
      </Animated.View>
    </View>
  );
}
