import { View } from 'react-native';
import { Button, Chip } from 'react-native-paper';

export default function LastFmAuthBar({
  loggedIn,
  username,
  authLoading,
  onLogin,
  onLogout,
}) {
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'flex-end',
        flexWrap: 'wrap',
        gap: 8,
      }}
    >
      {loggedIn ? (
        <>
          <Chip compact mode="outlined">
            Last.fm: {username}
          </Chip>
          <Button
            mode="outlined"
            compact
            disabled={authLoading}
            onPress={onLogout}
          >
            Logout
          </Button>
        </>
      ) : (
        <Button
          mode="contained"
          compact
          disabled={authLoading}
          onPress={onLogin}
        >
          Login with Last.fm
        </Button>
      )}
    </View>
  );
}