import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
} from 'react-native';
import { Button, Divider, List, Surface, Switch, Text, TextInput, useTheme } from 'react-native-paper';
import { API_URL } from '../config';

function SectionHeader({ title, color }) {
  return (
    <Text
      variant="labelSmall"
      style={{
        fontWeight: 'bold',
        letterSpacing: 1.1,
        textTransform: 'uppercase',
        color,
        marginTop: 18,
        marginBottom: 8,
        marginLeft: 6,
      }}
    >
      {title}
    </Text>
  );
}

function SectionCard({ children, borderColor, style }) {
  return (
    <Surface
      elevation={1}
      style={[
        {
          borderRadius: 14,
          borderWidth: 1,
          borderColor,
          overflow: 'hidden',
        },
        style,
      ]}
    >
      {children}
    </Surface>
  );
}

export default function SettingsCard({
  visible,
  showLyrics,
  onToggleLyrics,
  showVisualizer,
  onToggleVisualizer,
  visualizerConfig,
  onUpdateVisualizer,
  showRecommendations,
  onToggleRecommendations,
  showEvents,
  onToggleEvents,
  isDarkMode,
  onToggleTheme,
  isPolling,
  onTogglePolling,
  collapseSuites = true,
  onToggleCollapseSuites,
  lastFmLoggedIn,
  lastFmUsername,
  lastFmConfigured,
  lastFmAuthLoading,
  lastFmWaiting = false,
  onLastFmLogin,
  onLastFmLogout,
  appearance,
  onUpdateAppearance,
  accentOptions,
  activeAccentPreview,
  discogsStatus,
  onSyncDiscogs,
  onResetWidgets,
  onClose,
}) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const drawerWidth = Math.min(Math.max(width - 24, 280), 390);

  const [mounted, setMounted] = useState(visible);
  const [hoveredAccent, setHoveredAccent] = useState(null);
  const [hoveredVisColor, setHoveredVisColor] = useState(null);
  const [discogsUser, setDiscogsUser] = useState(discogsStatus?.username || '');
  const [discogsToken, setDiscogsToken] = useState('');
  const [discogsSyncing, setDiscogsSyncing] = useState(false);
  const [discogsError, setDiscogsError] = useState('');

  useEffect(() => {
    if (discogsStatus?.username && !discogsUser) {
      setDiscogsUser(discogsStatus.username);
    }
  }, [discogsStatus?.username, discogsUser]);

  const handleSyncDiscogs = async () => {
    if (!onSyncDiscogs) return;
    setDiscogsSyncing(true);
    setDiscogsError('');
    const result = await onSyncDiscogs({ username: discogsUser, token: discogsToken });
    setDiscogsSyncing(false);
    if (result?.error) {
      setDiscogsError(result.error);
    } else {
      setDiscogsToken('');
    }
  };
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
    ? `Scrobbling as ${lastFmUsername}`
    : lastFmWaiting
    ? 'Waiting for approval on Last.fm...'
    : lastFmConfigured
    ? 'Connect to scrobble spins & get recommendations'
    : 'Not configured';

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
                Appearance, widgets, and account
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

          <ScrollView contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: 20 }}>
            {/* 1. Appearance */}
            <SectionHeader title="Appearance" color={theme.colors.primary} />
            <SectionCard borderColor={theme.colors.outlineVariant} style={{ paddingBottom: 14 }}>
              <List.Item
                title="Dark Mode"
                description="Switch between dark and light themes"
                right={() => (
                  <View style={{ justifyContent: 'center' }}>
                    <Switch value={isDarkMode} onValueChange={onToggleTheme} />
                  </View>
                )}
              />
              <Divider style={{ marginHorizontal: 12 }} />

              <View style={{ paddingHorizontal: 14, paddingTop: 12, gap: 14 }}>
                <View>
                  <Text variant="bodySmall" style={{ opacity: 0.78, marginBottom: 6 }}>
                    Surface Style
                  </Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {[
                      { key: 'solid', label: 'Solid' },
                      { key: 'glass', label: 'Glass' },
                      { key: 'highContrast', label: 'High Contrast' },
                    ].map((opt) => (
                      <Button
                        key={opt.key}
                        compact
                        mode={
                          (appearance?.surfaceStyle || 'solid') === opt.key
                            ? 'contained-tonal'
                            : 'outlined'
                        }
                        onPress={() => onUpdateAppearance?.({ surfaceStyle: opt.key })}
                      >
                        {opt.label}
                      </Button>
                    ))}
                  </View>
                </View>

                <View>
                  <Text variant="bodySmall" style={{ opacity: 0.78, marginBottom: 8 }}>
                    {`Accent & Theme Color${
                      hoveredAccent
                        ? ` · ${hoveredAccent}`
                        : appearance?.accent === 'custom'
                        ? ` · Custom (${appearance.customHex})`
                        : (() => {
                            const active = (accentOptions || []).find((o) => o.key === appearance?.accent);
                            return active ? ` · ${active.label}` : '';
                          })()
                    }`}
                  </Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                    {(accentOptions || []).map((opt) => {
                      const isAuto = opt.key === 'auto';
                      const swatchColor = isAuto
                        ? (isDarkMode ? activeAccentPreview?.dark : activeAccentPreview?.light) ||
                          (isDarkMode ? opt.dark : opt.light)
                        : isDarkMode
                        ? opt.dark
                        : opt.light;
                      const isSelected = appearance?.accent === opt.key;
                      return (
                        <Pressable
                          key={opt.key}
                          accessibilityLabel={`${opt.label} accent`}
                          onHoverIn={() => setHoveredAccent(opt.label)}
                          onHoverOut={() => setHoveredAccent(null)}
                          onPress={() => onUpdateAppearance?.({ accent: opt.key })}
                          style={({ pressed }) => ({
                            width: isAuto ? 54 : 30,
                            height: 30,
                            borderRadius: 15,
                            alignItems: 'center',
                            justifyContent: 'center',
                            backgroundColor: swatchColor,
                            borderWidth: isSelected ? 3 : 1,
                            borderColor: isSelected
                              ? isDarkMode
                                ? '#ffffff'
                                : '#111111'
                              : 'rgba(128,128,128,0.4)',
                            opacity: pressed ? 0.75 : 1,
                          })}
                        >
                          {isAuto ? (
                            <Text
                              variant="labelSmall"
                              style={{
                                fontWeight: 'bold',
                                color: isDarkMode ? '#111111' : '#ffffff',
                              }}
                            >
                              Auto
                            </Text>
                          ) : null}
                        </Pressable>
                      );
                    })}
                    {Platform.OS === 'web' ? (
                      <label
                        title="Custom accent color"
                        onMouseEnter={() =>
                          setHoveredAccent(
                            appearance?.customHex ? `Custom (${appearance.customHex})` : 'Custom'
                          )
                        }
                        onMouseLeave={() => setHoveredAccent(null)}
                        style={{
                          position: 'relative',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          width: 30,
                          height: 30,
                          borderRadius: 15,
                          overflow: 'hidden',
                          cursor: 'pointer',
                          border:
                            appearance?.accent === 'custom'
                              ? `3px solid ${isDarkMode ? '#ffffff' : '#111111'}`
                              : '1px solid rgba(128,128,128,0.45)',
                          background:
                            appearance?.accent === 'custom' && appearance?.customHex
                              ? appearance.customHex
                              : 'conic-gradient(#f87171, #fbbf24, #34d399, #60a5fa, #a78bfa, #f472b6, #f87171)',
                        }}
                      >
                        <input
                          type="color"
                          value={appearance?.customHex || theme.colors.primary}
                          onChange={(e) =>
                            onUpdateAppearance?.({
                              accent: 'custom',
                              customHex: e.target.value,
                            })
                          }
                          style={{
                            position: 'absolute',
                            inset: -8,
                            width: 46,
                            height: 46,
                            opacity: 0,
                            border: 'none',
                            padding: 0,
                            cursor: 'pointer',
                          }}
                        />
                        <span
                          style={{
                            pointerEvents: 'none',
                            fontSize: 16,
                            fontWeight: 'bold',
                            lineHeight: '16px',
                            color: '#ffffff',
                            textShadow: '0 1px 3px rgba(0,0,0,0.7)',
                          }}
                        >
                          +
                        </span>
                      </label>
                    ) : null}
                  </View>
                </View>

                <View>
                  <Text variant="bodySmall" style={{ opacity: 0.78, marginBottom: 6 }}>
                    Background Cover Opacity
                  </Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {[
                      { key: 'off', label: 'Off' },
                      { key: 'low', label: 'Low' },
                      { key: 'medium', label: 'Med' },
                      { key: 'high', label: 'High' },
                    ].map((opt) => (
                      <Button
                        key={opt.key}
                        compact
                        mode={appearance?.bgOpacity === opt.key ? 'contained-tonal' : 'outlined'}
                        onPress={() => onUpdateAppearance?.({ bgOpacity: opt.key })}
                      >
                        {opt.label}
                      </Button>
                    ))}
                  </View>
                </View>

                <View>
                  <Text variant="bodySmall" style={{ opacity: 0.78, marginBottom: 6 }}>
                    Background Cover Blur
                  </Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {[
                      { key: 'sharp', label: 'Sharp' },
                      { key: 'medium', label: 'Med' },
                      { key: 'soft', label: 'Soft' },
                    ].map((opt) => (
                      <Button
                        key={opt.key}
                        compact
                        mode={appearance?.bgBlur === opt.key ? 'contained-tonal' : 'outlined'}
                        onPress={() => onUpdateAppearance?.({ bgBlur: opt.key })}
                      >
                        {opt.label}
                      </Button>
                    ))}
                  </View>
                </View>

                <View>
                  <Text variant="bodySmall" style={{ opacity: 0.78, marginBottom: 6 }}>
                    Lyrics Text Size
                  </Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {[
                      { key: 'compact', label: 'Small' },
                      { key: 'normal', label: 'Normal' },
                      { key: 'large', label: 'Large' },
                    ].map((opt) => (
                      <Button
                        key={opt.key}
                        compact
                        mode={appearance?.lyricsSize === opt.key ? 'contained-tonal' : 'outlined'}
                        onPress={() => onUpdateAppearance?.({ lyricsSize: opt.key })}
                      >
                        {opt.label}
                      </Button>
                    ))}
                  </View>
                </View>
              </View>
            </SectionCard>

            {/* 2. Dashboard Widgets */}
            <SectionHeader title="Dashboard Widgets" color={theme.colors.primary} />
            <SectionCard borderColor={theme.colors.outlineVariant}>
              <List.Item
                title="Lyrics"
                description="Plain and synced lyrics via LRCLIB"
                right={() => (
                  <View style={{ justifyContent: 'center' }}>
                    <Switch value={showLyrics} onValueChange={onToggleLyrics} />
                  </View>
                )}
              />
              {showLyrics ? (
                <View style={{ paddingHorizontal: 14, paddingBottom: 12, gap: 10 }}>
                  <View>
                    <View
                      style={{
                        flexDirection: 'row',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginBottom: 4,
                      }}
                    >
                      <Text variant="bodySmall" style={{ opacity: 0.78 }}>
                        Lyrics Panel Width
                      </Text>
                      <Text variant="labelSmall" style={{ opacity: 0.9, fontWeight: 'bold' }}>
                        {Math.round(Number(appearance?.lyricsWidth) || 340)}px
                      </Text>
                    </View>
                    {Platform.OS === 'web' ? (
                      <input
                        type="range"
                        min="260"
                        max="520"
                        step="10"
                        value={Number(appearance?.lyricsWidth) || 340}
                        onChange={(e) =>
                          onUpdateAppearance?.({ lyricsWidth: Number(e.target.value) })
                        }
                        style={{
                          width: '100%',
                          accentColor: theme.colors.primary,
                          cursor: 'pointer',
                        }}
                      />
                    ) : (
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        <Button
                          compact
                          mode="outlined"
                          onPress={() =>
                            onUpdateAppearance?.({
                              lyricsWidth: Math.max(260, (Number(appearance?.lyricsWidth) || 340) - 20),
                            })
                          }
                        >
                          Narrower
                        </Button>
                        <Button
                          compact
                          mode="outlined"
                          onPress={() =>
                            onUpdateAppearance?.({
                              lyricsWidth: Math.min(520, (Number(appearance?.lyricsWidth) || 340) + 20),
                            })
                          }
                        >
                          Wider
                        </Button>
                      </View>
                    )}
                  </View>

                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <Text variant="bodySmall" style={{ opacity: 0.78 }}>
                      Active Line Animations
                    </Text>
                    <Switch
                      value={appearance?.lyricsAnimations !== false}
                      onValueChange={(val) => onUpdateAppearance?.({ lyricsAnimations: val })}
                    />
                  </View>
                </View>
              ) : null}
              <Divider style={{ marginHorizontal: 12 }} />

              <List.Item
                title="Recommended Tracks"
                description="Similar tracks card beside Now Playing"
                right={() => (
                  <View style={{ justifyContent: 'center' }}>
                    <Switch
                      value={showRecommendations}
                      onValueChange={onToggleRecommendations}
                    />
                  </View>
                )}
              />
              <Divider style={{ marginHorizontal: 12 }} />

              <List.Item
                title="Upcoming Events"
                description="Mock concert dates preview widget"
                right={() => (
                  <View style={{ justifyContent: 'center' }}>
                    <Switch value={showEvents} onValueChange={onToggleEvents} />
                  </View>
                )}
              />
            </SectionCard>

            {/* 3. Audio Visualizer */}
            <SectionHeader title="Audio Visualizer" color={theme.colors.primary} />
            <SectionCard borderColor={theme.colors.outlineVariant}>
              <List.Item
                title="Enable Visualizer"
                description="Live FFT spectrum from turntable input"
                right={() => (
                  <View style={{ justifyContent: 'center' }}>
                    <Switch value={showVisualizer} onValueChange={onToggleVisualizer} />
                  </View>
                )}
              />
              {showVisualizer ? (
                <>
                  <Divider style={{ marginHorizontal: 12 }} />
                  <View style={{ paddingHorizontal: 14, paddingVertical: 12, gap: 12 }}>
                    <View>
                      <Text variant="bodySmall" style={{ opacity: 0.78, marginBottom: 6 }}>
                        Placement
                      </Text>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                        {[
                          { key: 'bottom', label: 'Full Bottom' },
                          { key: 'card', label: 'Inside Card' },
                        ].map((opt) => (
                          <Button
                            key={opt.key}
                            compact
                            mode={
                              (visualizerConfig?.placement || 'bottom') === opt.key
                                ? 'contained-tonal'
                                : 'outlined'
                            }
                            onPress={() => onUpdateVisualizer?.({ placement: opt.key })}
                          >
                            {opt.label}
                          </Button>
                        ))}
                      </View>
                    </View>

                    {(visualizerConfig?.placement || 'bottom') === 'bottom' ? (
                      <View>
                        <View
                          style={{
                            flexDirection: 'row',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            marginBottom: 4,
                          }}
                        >
                          <Text variant="bodySmall" style={{ opacity: 0.78 }}>
                            Height
                          </Text>
                          <Text variant="labelSmall" style={{ opacity: 0.9, fontWeight: 'bold' }}>
                            {Math.round(Number(visualizerConfig?.bottomHeight) || 62)}px
                          </Text>
                        </View>
                        {Platform.OS === 'web' ? (
                          <input
                            type="range"
                            min="32"
                            max="180"
                            step="6"
                            value={Number(visualizerConfig?.bottomHeight) || 62}
                            onChange={(e) =>
                              onUpdateVisualizer?.({ bottomHeight: Number(e.target.value) })
                            }
                            style={{
                              width: '100%',
                              accentColor: theme.colors.primary,
                              cursor: 'pointer',
                            }}
                          />
                        ) : (
                          <View style={{ flexDirection: 'row', gap: 6 }}>
                            <Button
                              compact
                              mode="outlined"
                              onPress={() =>
                                onUpdateVisualizer?.({
                                  bottomHeight: Math.max(
                                    32,
                                    (Number(visualizerConfig?.bottomHeight) || 62) - 16
                                  ),
                                })
                              }
                            >
                              Shorter
                            </Button>
                            <Button
                              compact
                              mode="outlined"
                              onPress={() =>
                                onUpdateVisualizer?.({
                                  bottomHeight: Math.min(
                                    180,
                                    (Number(visualizerConfig?.bottomHeight) || 62) + 16
                                  ),
                                })
                              }
                            >
                              Taller
                            </Button>
                          </View>
                        )}
                      </View>
                    ) : null}

                    <View>
                      <Text variant="bodySmall" style={{ opacity: 0.78, marginBottom: 6 }}>
                        Style
                      </Text>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                        {[
                          { key: 'bars', label: 'Bars' },
                          { key: 'mirror', label: 'Mirror' },
                          { key: 'wave', label: 'Wave' },
                        ].map((opt) => (
                          <Button
                            key={opt.key}
                            compact
                            mode={visualizerConfig?.style === opt.key ? 'contained-tonal' : 'outlined'}
                            onPress={() => onUpdateVisualizer?.({ style: opt.key })}
                          >
                            {opt.label}
                          </Button>
                        ))}
                      </View>
                    </View>

                    {visualizerConfig?.style !== 'wave' ? (
                      <View>
                        <Text variant="bodySmall" style={{ opacity: 0.78, marginBottom: 6 }}>
                          Bar Count
                        </Text>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                          {[8, 16, 24, 32, 48, 64, 96, 128].map((count) => (
                            <Button
                              key={count}
                              compact
                              mode={
                                (Number(visualizerConfig?.barCount) || 32) === count
                                  ? 'contained-tonal'
                                  : 'outlined'
                              }
                              onPress={() => onUpdateVisualizer?.({ barCount: count })}
                            >
                              {String(count)}
                            </Button>
                          ))}
                        </View>
                      </View>
                    ) : null}

                    <View>
                      <Text variant="bodySmall" style={{ opacity: 0.78, marginBottom: 6 }}>
                        Sensitivity
                      </Text>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                        {[
                          { key: 'low', label: 'Low' },
                          { key: 'normal', label: 'Normal' },
                          { key: 'high', label: 'High' },
                          { key: 'max', label: 'Max' },
                        ].map((opt) => (
                          <Button
                            key={opt.key}
                            compact
                            mode={
                              visualizerConfig?.sensitivity === opt.key
                                ? 'contained-tonal'
                                : 'outlined'
                            }
                            onPress={() => onUpdateVisualizer?.({ sensitivity: opt.key })}
                          >
                            {opt.label}
                          </Button>
                        ))}
                      </View>
                    </View>

                    <View>
                      <Text variant="bodySmall" style={{ opacity: 0.78, marginBottom: 6 }}>
                        {`Color${hoveredVisColor ? ` · ${hoveredVisColor}` : ''}`}
                      </Text>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                        {[
                          { key: null, label: 'Theme', color: theme.colors.primary },
                          { key: '#ffffff', label: 'White', color: '#ffffff' },
                          { key: '#f59e0b', label: 'Gold', color: '#f59e0b' },
                          { key: '#fb7185', label: 'Crimson', color: '#fb7185' },
                          { key: '#34d399', label: 'Emerald', color: '#34d399' },
                          { key: '#60a5fa', label: 'Ocean', color: '#60a5fa' },
                          { key: '#fb923c', label: 'Coral', color: '#fb923c' },
                        ].map((opt) => {
                          const isSelected = (visualizerConfig?.color || null) === opt.key;
                          const isThemeBtn = opt.key === null;
                          return (
                            <Pressable
                              key={opt.label}
                              accessibilityLabel={`${opt.label} visualizer color`}
                              onHoverIn={() => setHoveredVisColor(opt.label)}
                              onHoverOut={() => setHoveredVisColor(null)}
                              onPress={() => onUpdateVisualizer?.({ color: opt.key })}
                              style={({ pressed }) => ({
                                width: isThemeBtn ? 56 : 26,
                                height: 26,
                                borderRadius: 13,
                                alignItems: 'center',
                                justifyContent: 'center',
                                backgroundColor: opt.color,
                                borderWidth: isSelected ? 2.5 : 1,
                                borderColor: isSelected
                                  ? isDarkMode
                                    ? '#ffffff'
                                    : '#111111'
                                  : 'rgba(128,128,128,0.45)',
                                opacity: pressed ? 0.75 : 1,
                              })}
                            >
                              {isThemeBtn ? (
                                <Text
                                  variant="labelSmall"
                                  style={{
                                    fontWeight: 'bold',
                                    color: isDarkMode ? '#111111' : '#ffffff',
                                  }}
                                >
                                  Theme
                                </Text>
                              ) : null}
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>

                    <View>
                      <View
                        style={{
                          flexDirection: 'row',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          marginBottom: 4,
                        }}
                      >
                        <Text variant="bodySmall" style={{ opacity: 0.78 }}>
                          Sync Delay (Bluetooth / receiver lag)
                        </Text>
                        <Text variant="labelSmall" style={{ opacity: 0.9, fontWeight: 'bold' }}>
                          {(Number(visualizerConfig?.delaySeconds) || 0).toFixed(1)}s
                        </Text>
                      </View>
                      {Platform.OS === 'web' ? (
                        <input
                          type="range"
                          min="0"
                          max="3"
                          step="0.1"
                          value={Number(visualizerConfig?.delaySeconds) || 0}
                          onChange={(e) =>
                            onUpdateVisualizer?.({
                              delaySeconds: Math.round(Number(e.target.value) * 10) / 10,
                            })
                          }
                          style={{
                            width: '100%',
                            accentColor: theme.colors.primary,
                            cursor: 'pointer',
                          }}
                        />
                      ) : (
                        <View style={{ flexDirection: 'row', gap: 6 }}>
                          <Button
                            compact
                            mode="outlined"
                            onPress={() =>
                              onUpdateVisualizer?.({
                                delaySeconds: Math.max(
                                  0,
                                  Math.round(((Number(visualizerConfig?.delaySeconds) || 0) - 0.2) * 10) / 10
                                ),
                              })
                            }
                          >
                            -0.2s
                          </Button>
                          <Button
                            compact
                            mode="outlined"
                            onPress={() =>
                              onUpdateVisualizer?.({
                                delaySeconds: Math.min(
                                  3,
                                  Math.round(((Number(visualizerConfig?.delaySeconds) || 0) + 0.2) * 10) / 10
                                ),
                              })
                            }
                          >
                            +0.2s
                          </Button>
                        </View>
                      )}
                    </View>

                    {visualizerConfig?.placement === 'card' ? (
                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                        }}
                      >
                        <Text variant="bodySmall" style={{ opacity: 0.78 }}>
                          Show dBFS readout
                        </Text>
                        <Switch
                          value={visualizerConfig?.showDb !== false}
                          onValueChange={(val) => onUpdateVisualizer?.({ showDb: val })}
                        />
                      </View>
                    ) : null}
                  </View>
                </>
              ) : null}
            </SectionCard>

            {/* 4. Playback */}
            <SectionHeader title="Playback" color={theme.colors.primary} />
            <SectionCard borderColor={theme.colors.outlineVariant}>
              <List.Item
                title="Live Polling"
                description="Check for track updates every 2s"
                right={() => (
                  <View style={{ justifyContent: 'center' }}>
                    <Switch value={isPolling} onValueChange={onTogglePolling} />
                  </View>
                )}
              />
              <Divider style={{ marginHorizontal: 12 }} />
              <List.Item
                title="Collapse Multi-Part Suites"
                description="Group movements (e.g. Tarkus) into the full suite"
                right={() => (
                  <View style={{ justifyContent: 'center' }}>
                    <Switch
                      value={collapseSuites !== false}
                      onValueChange={onToggleCollapseSuites}
                    />
                  </View>
                )}
              />
            </SectionCard>

            {/* 5. Last.fm Account */}
            <SectionHeader title="Last.fm Account" color={theme.colors.primary} />
            <SectionCard borderColor={theme.colors.outlineVariant} style={{ padding: 14 }}>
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
                  mode="contained"
                  compact
                  disabled={lastFmAuthLoading || lastFmWaiting}
                  onPress={onLastFmLogin}
                >
                  {lastFmWaiting ? 'Waiting for approval...' : 'Connect Last.fm'}
                </Button>
              ) : (
                <Text variant="bodySmall" style={{ opacity: 0.72 }}>
                  Set LASTFM_RELAY_URL (or local Last.fm API keys) in track-recognition/.env to enable scrobbling.
                </Text>
              )}
            </SectionCard>

            {/* 6. Discogs Collection */}
            <SectionHeader title="Discogs Collection" color={theme.colors.primary} />
            <SectionCard borderColor={theme.colors.outlineVariant} style={{ padding: 14, gap: 10 }}>
              <Text variant="bodySmall" style={{ opacity: 0.78 }}>
                {discogsStatus?.count > 0
                  ? `${discogsStatus.count} releases synced for ${discogsStatus.username}.`
                  : 'Match spinning records to your owned pressings (and show them on Discord).'}
              </Text>
              <TextInput
                mode="outlined"
                dense
                label="Discogs username"
                value={discogsUser}
                onChangeText={setDiscogsUser}
                autoCapitalize="none"
              />
              <TextInput
                mode="outlined"
                dense
                label={discogsStatus?.hasToken ? 'Token saved (paste to replace)' : 'Personal access token'}
                value={discogsToken}
                onChangeText={setDiscogsToken}
                secureTextEntry
                autoCapitalize="none"
              />
              <Text variant="labelSmall" style={{ opacity: 0.65 }}>
                Free token at discogs.com/settings/developers (stored locally on the host).
              </Text>
              {discogsError ? (
                <Text variant="bodySmall" style={{ color: '#f87171' }}>
                  {discogsError}
                </Text>
              ) : null}
              <Button
                mode="contained-tonal"
                compact
                loading={discogsSyncing}
                disabled={discogsSyncing || !discogsUser.trim()}
                onPress={handleSyncDiscogs}
              >
                {discogsSyncing ? 'Syncing...' : 'Sync Collection'}
              </Button>
            </SectionCard>

            {/* 7. Connection Info */}
            <SectionHeader title="Connection" color={theme.colors.primary} />
            <SectionCard borderColor={theme.colors.outlineVariant}>
              <List.Item title="Backend API" description={API_URL} />
            </SectionCard>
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
              Reset defaults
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
