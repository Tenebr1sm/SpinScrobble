import { Pressable, View } from 'react-native';
import { Button, Text, useTheme } from 'react-native-paper';

export default function LastFmAuthBar({
  loggedIn,
  username,
  configured = true,
  authLoading,
  waitingForApproval = false,
  controlHeight = 40,
  fontSize = 13,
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
          height: controlHeight,
          paddingHorizontal: 14,
          borderRadius: controlHeight / 2,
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
        <Text numberOfLines={1} style={{ fontSize, fontWeight: '500', maxWidth: 160 }}>
          {username}
        </Text>
      </Pressable>
    );
  }

  return (
    <Button
      mode="contained"
      compact
      disabled={authLoading || waitingForApproval}
      onPress={onLogin}
      style={{ borderRadius: controlHeight / 2 }}
      contentStyle={{ height: controlHeight - 2, paddingHorizontal: 10 }}
      labelStyle={{ fontSize, marginVertical: 0, fontWeight: '600' }}
    >
      {waitingForApproval ? 'Waiting for approval...' : 'Connect Last.fm'}
    </Button>
  );
}
