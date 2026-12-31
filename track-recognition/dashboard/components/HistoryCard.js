import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Image,
  Platform,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
} from 'react-native';
import { Button, Divider, List, Surface, Text, useTheme } from 'react-native-paper';

export default function HistoryCard({
  visible,
  history,
  onClear,
  onSelectTrack,
  onClose,
}) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const drawerWidth = Math.min(Math.max(width - 24, 280), 400);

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
          accessibilityLabel="Close history"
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
                Session History
              </Text>
              <Text variant="bodySmall" style={{ opacity: 0.72, marginTop: 2 }}>
                {history.length === 0
                  ? 'No tracks confirmed yet'
                  : `${history.length} ${history.length === 1 ? 'track' : 'tracks'} • Tap to open on Last.fm`}
              </Text>
            </View>
            <Pressable
              accessibilityLabel="Close history"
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

          <ScrollView contentContainerStyle={{ paddingHorizontal: 10, paddingVertical: 8 }}>
            {history.length === 0 ? (
              <Text
                variant="bodyMedium"
                style={{ textAlign: 'center', paddingVertical: 36, opacity: 0.72 }}
              >
                Confirmed tracks from this session will appear here.
              </Text>
            ) : (
              history.map((item, idx) => (
                <View key={item.id}>
                  <List.Item
                    title={item.title}
                    description={`${item.artist}${
                      item.album ? ` • ${item.album}` : ''
                    }\n${item.confirmedAt}`}
                    descriptionNumberOfLines={2}
                    onPress={() => onSelectTrack(item)}
                    left={() =>
                      item.artworkUrl ? (
                        <Image
                          source={{ uri: item.artworkUrl }}
                          style={{
                            width: 44,
                            height: 44,
                            borderRadius: 6,
                            alignSelf: 'center',
                            marginLeft: 8,
                          }}
                        />
                      ) : (
                        <Surface
                          elevation={1}
                          style={{
                            width: 44,
                            height: 44,
                            borderRadius: 6,
                            alignSelf: 'center',
                            marginLeft: 8,
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <Text variant="labelSmall">♪</Text>
                        </Surface>
                      )
                    }
                  />
                  {idx < history.length - 1 ? <Divider /> : null}
                </View>
              ))
            )}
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
            <Button mode="text" compact disabled={history.length === 0} onPress={onClear}>
              Clear history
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
