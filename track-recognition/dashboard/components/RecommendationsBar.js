import { useEffect, useState } from 'react';
import { Image, Linking, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import {
  ActivityIndicator,
  Card,
  Divider,
  Surface,
  Text,
  useTheme,
} from 'react-native-paper';
import { API_URL } from '../config';

export default function RecommendationsBar({ track, expanded = false }) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const isWide = width >= 960;
  const [recommendations, setRecommendations] = useState([]);
  const [failedImages, setFailedImages] = useState({});
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!track?.artist || !track?.title) {
      setRecommendations([]);
      return;
    }

    let active = true;
    setFailedImages({});

    const fetchRecommendations = async () => {
      setLoading(true);
      try {
        const query = `artist=${encodeURIComponent(
          track.artist
        )}&track=${encodeURIComponent(track.title)}`;
        const response = await fetch(`${API_URL}/api/recommendations?${query}`);
        const data = await response.json();
        if (active) {
          setRecommendations(data.recommendations || []);
        }
      } catch {
        if (active) {
          setRecommendations([]);
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    fetchRecommendations();
    return () => {
      active = false;
    };
  }, [track?.artist, track?.title]);

  if (!track) return null;

  const openRec = (rec) => {
    const targetUrl =
      rec.url ||
      `https://www.last.fm/music/${encodeURIComponent(
        rec.artist
      )}/_/${encodeURIComponent(rec.title)}`;
    Linking.openURL(targetUrl);
  };

  return (
    <Card
      mode="elevated"
      style={{
        padding: 8,
        borderRadius: 16,
        overflow: 'hidden',
      }}
    >
      <Card.Title
        title="Recommended Tracks"
        subtitle={`Similar to ${track.title}`}
        titleVariant="titleMedium"
      />
      <Divider />

      <Card.Content style={{ paddingTop: 6, paddingBottom: 4, paddingHorizontal: 6 }}>
        {loading ? (
          <View style={{ paddingVertical: 28, alignItems: 'center' }}>
            <ActivityIndicator size="small" />
          </View>
        ) : recommendations.length === 0 ? (
          <Text
            variant="bodySmall"
            style={{ textAlign: 'center', paddingVertical: 22, opacity: 0.72 }}
          >
            No similar track recommendations found on Last.fm.
          </Text>
        ) : (
          <ScrollView
            style={{ maxHeight: expanded && isWide ? 470 : 250 }}
            showsVerticalScrollIndicator={true}
            contentContainerStyle={{ paddingVertical: 2 }}
          >
            {recommendations.map((rec, index) => {
              const rowKey = `${rec.artist}-${rec.title}-${index}`;
              const hasCover = Boolean(rec.artworkUrl) && !failedImages[rowKey];

              return (
                <View key={rowKey}>
                  <Pressable
                    onPress={() => openRec(rec)}
                    style={({ pressed, hovered }) => ({
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 10,
                      paddingVertical: 7,
                      paddingHorizontal: 8,
                      borderRadius: 10,
                      backgroundColor: pressed
                        ? theme.colors.secondaryContainer
                        : hovered
                        ? theme.dark
                          ? 'rgba(255,255,255,0.06)'
                          : 'rgba(0,0,0,0.04)'
                        : 'transparent',
                    })}
                  >
                    {hasCover ? (
                      <Image
                        source={{ uri: rec.artworkUrl }}
                        onError={() =>
                          setFailedImages((prev) => ({ ...prev, [rowKey]: true }))
                        }
                        style={{
                          width: 48,
                          height: 48,
                          borderRadius: 8,
                          backgroundColor: theme.colors.surfaceVariant,
                          flexShrink: 0,
                        }}
                      />
                    ) : (
                      <Surface
                        elevation={1}
                        style={{
                          width: 48,
                          height: 48,
                          borderRadius: 8,
                          justifyContent: 'center',
                          alignItems: 'center',
                          flexShrink: 0,
                        }}
                      >
                        <Text variant="labelSmall" style={{ opacity: 0.6 }}>
                          ♪
                        </Text>
                      </Surface>
                    )}

                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text
                        variant="bodyMedium"
                        numberOfLines={1}
                        style={{ fontWeight: '600' }}
                      >
                        {rec.title}
                      </Text>
                      <Text
                        variant="bodySmall"
                        numberOfLines={1}
                        style={{ opacity: 0.72, marginTop: 1 }}
                      >
                        {rec.artist}
                      </Text>
                    </View>
                  </Pressable>
                  {index < recommendations.length - 1 ? (
                    <Divider style={{ marginHorizontal: 10, opacity: 0.5 }} />
                  ) : null}
                </View>
              );
            })}
          </ScrollView>
        )}
      </Card.Content>
    </Card>
  );
}
