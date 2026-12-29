import { useEffect, useState } from 'react';
import { Linking, View } from 'react-native';
import { ActivityIndicator, Button, Card, Chip, Divider, List, Text } from 'react-native-paper';
import { API_URL } from '../config';

// Flip this to false once your Ticketmaster or SeatGeek API key is approved
const USE_MOCK_EVENTS = true;

const MOCK_SHOW_POOL = [
  { venue: 'Moody Center', location: 'Austin, TX', date: '2027-01-18' },
  { venue: 'Kia Forum', location: 'Inglewood, CA', date: '2027-02-04' },
  { venue: 'Madison Square Garden', location: 'New York, NY', date: '2027-02-19' },
  { venue: 'United Center', location: 'Chicago, IL', date: '2027-03-06' },
  { venue: 'Red Rocks Amphitheatre', location: 'Morrison, CO', date: '2027-03-21' },
  { venue: 'State Farm Arena', location: 'Atlanta, GA', date: '2027-04-03' },
];

function buildMockEvents(artist) {
  // Pick a consistent starting offset from the artist name so shows vary by artist
  const seed = artist
    .split('')
    .reduce((sum, char) => sum + char.charCodeAt(0), 0);
  const startIndex = seed % MOCK_SHOW_POOL.length;

  const picked = [];
  for (let i = 0; i < 3; i += 1) {
    const slot = MOCK_SHOW_POOL[(startIndex + i) % MOCK_SHOW_POOL.length];
    picked.push({
      id: `mock-${artist}-${i}`,
      name: `${artist} Live`,
      date: slot.date,
      venue: slot.venue,
      location: slot.location,
      url: `https://www.ticketmaster.com/search?q=${encodeURIComponent(artist)}`,
    });
  }

  return picked.sort((a, b) => a.date.localeCompare(b.date));
}

function formatEventDate(isoDate) {
  if (!isoDate || isoDate === 'TBA') return 'TBA';
  const parsed = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export default function EventsBox({ track, expanded = false }) {
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!track?.artist) {
      setEvents([]);
      return;
    }

    if (USE_MOCK_EVENTS) {
      setEvents(buildMockEvents(track.artist));
      setLoading(false);
      return;
    }

    let active = true;

    const fetchEvents = async () => {
      setLoading(true);
      try {
        const query = `artist=${encodeURIComponent(track.artist)}`;
        const response = await fetch(`${API_URL}/api/events?${query}`);
        const data = await response.json();
        if (active) {
          setEvents(data.events || []);
        }
      } catch {
        if (active) {
          setEvents([]);
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    fetchEvents();
    return () => {
      active = false;
    };
  }, [track?.artist]);

  if (!track) return null;

  return (
    <Card
      mode="elevated"
      style={{
        padding: expanded ? 14 : 8,
        minHeight: expanded ? 320 : undefined,
        justifyContent: expanded ? 'space-between' : undefined,
      }}
    >
      <View>
        <Card.Title
          title="Upcoming Events"
          subtitle={`Live shows for ${track.artist}`}
          right={() =>
            USE_MOCK_EVENTS ? (
              <View style={{ marginRight: 8 }}>
                <Chip compact mode="outlined">
                  Preview
                </Chip>
              </View>
            ) : null
          }
        />
        <Divider />
        <Card.Content style={{ paddingTop: expanded ? 12 : 6 }}>
          {loading ? (
            <View style={{ paddingVertical: 16, alignItems: 'center' }}>
              <ActivityIndicator size="small" />
            </View>
          ) : events.length === 0 ? (
            <Text
              variant="bodySmall"
              style={{ textAlign: 'center', paddingVertical: 14 }}
            >
              No upcoming tour dates found for {track.artist}.
            </Text>
          ) : (
            events.map((ev, index) => (
              <View key={ev.id || `${ev.date}-${index}`}>
                <List.Item
                  title={ev.venue}
                  description={ev.location || ev.name}
                  style={expanded ? { paddingVertical: 12 } : undefined}
                  onPress={() => {
                    if (ev.url) Linking.openURL(ev.url);
                  }}
                  right={() => (
                    <View style={{ justifyContent: 'center' }}>
                      <Chip compact mode="outlined">
                        {formatEventDate(ev.date)}
                      </Chip>
                    </View>
                  )}
                />
                {index < events.length - 1 ? <Divider /> : null}
              </View>
            ))
          )}
        </Card.Content>
      </View>

      {expanded ? (
        <Card.Actions style={{ justifyContent: 'center', paddingTop: 12 }}>
          <Button
            mode="outlined"
            onPress={() =>
              Linking.openURL(
                `https://www.ticketmaster.com/search?q=${encodeURIComponent(track.artist)}`
              )
            }
          >
            Search Ticketmaster
          </Button>
        </Card.Actions>
      ) : null}
    </Card>
  );
}