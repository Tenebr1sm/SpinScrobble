import { Pressable, View } from 'react-native';
import { Button, Text, useTheme } from 'react-native-paper';

export default function LastFmAuthBar({
  loggedIn,
  username,
  configured = true,
  authLoading,
  onLogin,
  onOpenSettings,
}) {
  const theme = useTheme();

  // Hide the corner chip when Last.fm isn't configured; show status inside Settings instead
  if (!loggedIn && !configured) {
    return null;
  }

  if (loggedIn) {
    return (
      <Pressable
        accessibilityLabel={`Last.fm account ${username}. Open settings`}
        onPress={onOpenSettings}
        style={({ pressed, hovered }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          height: 36,
          paddingHorizontal: 12,
          borderRadius: 18,
          borderWidth: 1,
          borderColor: theme.dark
            ? 'rgba(255,255,255,0.2)'
            : 'rgba(0,0,0,0.16)',
          backgroundColor: hovered
            ? theme.dark
              ? 'rgba(255,255,255,0.1)'
              : 'rgba(0,0,0,0.06)'
            : theme.dark
            ? 'rgba(255,255,255,0.05)'
            : 'rgba(255,255,255,0.6)',
          opacity: pressed ? 0.72 : 1,
        })}
      >
        <View
          style={{
            width: 8,
            height: 8,
            borderRadius: 4,
            backgroundColor: '#4ade80',
          }}
        />
        <Text variant="labelMedium" numberOfLines={1} style={{ maxWidth: 150 }}>
          {username}
        </Text>
      </Pressable>
    );
  }

  return (
    <Button
      mode="contained-tonal"
      compact
      disabled={authLoading}
      onPress={onLogin}
      style={{ borderRadius: 18 }}
      contentStyle={{ height: 34, paddingHorizontal: 4 }}
      labelStyle={{ fontSize: 12, marginVertical: 0 }}
    >
      Connect Last.fm
    </Button>
  );
}
