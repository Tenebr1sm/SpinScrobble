import { useEffect, useState } from 'react';
import { Linking, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { ActivityIndicator, Card, Chip, Surface, Text } from 'react-native-paper';
import { API_URL } from '../config';

export default function RecommendationsBar({ track, expanded = false }) {
  const { width } = useWindowDimensions();
  const useGrid = expanded && width >= 960;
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

  return (
    <View>
      <Text
        variant="titleMedium"
        style={{ marginBottom: 10, fontWeight: 'bold', textAlign: 'left' }}
      >
        Recommended Tracks
      </Text>

      {loading ? (
        <Card mode="contained" style={{ padding: 20, alignItems: 'center' }}>
          <ActivityIndicator size="small" />
        </Card>
      ) : recommendations.length === 0 ? (
        <Card mode="contained" style={{ padding: 14 }}>
          <Text variant="bodySmall" style={{ textAlign: 'center' }}>
            No similar track recommendations found on Last.fm.
          </Text>
        </Card>
      ) : (
        (() => {
          const cards = recommendations.map((rec, index) => {
            const cardKey = `${rec.artist}-${rec.title}-${index}`;
            const hasCover = Boolean(rec.artworkUrl) && !failedImages[cardKey];
            const cardWidth = useGrid ? 140 : 165;
            const artSize = useGrid ? 116 : 130;

            return (
              <Pressable
                key={cardKey}
                onPress={() => {
                  const targetUrl =
                    rec.url ||
                    `https://www.last.fm/music/${encodeURIComponent(
                      rec.artist
                    )}/_/${encodeURIComponent(rec.title)}`;
                  Linking.openURL(targetUrl);
                }}
                style={({ pressed, hovered }) => ({
                  width: useGrid ? '31%' : cardWidth,
                  minWidth: useGrid ? 132 : undefined,
                  flexGrow: useGrid ? 1 : 0,
                  transform: [
                    { scale: pressed ? 0.96 : hovered ? 1.03 : 1 },
                  ],
                })}
              >
                <Card mode="contained" style={{ width: '100%', padding: 8 }}>
                  {hasCover ? (
                    <Card.Cover
                      source={{ uri: rec.artworkUrl }}
                      onError={() =>
                        setFailedImages((prev) => ({ ...prev, [cardKey]: true }))
                      }
                      resizeMode="contain"
                      style={{
                        height: artSize,
                        width: artSize,
                        alignSelf: 'center',
                        backgroundColor: 'transparent',
                      }}
                    />
                  ) : (
                    <Surface
                      elevation={1}
                      style={{
                        height: artSize,
                        width: artSize,
                        alignSelf: 'center',
                        justifyContent: 'center',
                        alignItems: 'center',
                        borderRadius: 8,
                      }}
                    >
                      <Text variant="labelSmall">No Cover</Text>
                    </Surface>
                  )}

                  <Card.Content style={{ paddingHorizontal: 4, paddingTop: 10 }}>
                    <Text
                      variant="labelLarge"
                      numberOfLines={1}
                      style={{ fontWeight: 'bold', textAlign: 'center' }}
                    >
                      {rec.title}
                    </Text>
                    <Text
                      variant="bodySmall"
                      numberOfLines={1}
                      style={{ marginTop: 2, textAlign: 'center' }}
                    >
                      {rec.artist}
                    </Text>
                  </Card.Content>
                </Card>
              </Pressable>
            );
          });

          if (useGrid) {
            return (
              <View
                style={{
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  gap: 12,
                  paddingVertical: 4,
                }}
              >
                {cards}
              </View>
            );
          }

          return (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={true}
              contentContainerStyle={{ gap: 12, paddingVertical: 6, paddingHorizontal: 4 }}
            >
              {cards}
            </ScrollView>
          );
        })()
      )}
    </View>
  );
}