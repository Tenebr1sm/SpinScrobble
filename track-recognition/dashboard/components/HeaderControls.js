import { View } from 'react-native';
import { Chip, Text } from 'react-native-paper';

export default function HeaderControls({ isPolling, onResumePolling }) {
  return (
    <View style={{ marginBottom: 18, alignItems: 'center' }}>
      <Text
        variant="headlineMedium"
        style={{ textAlign: 'center', fontWeight: 'bold' }}
      >
        SpinScrobbler
      </Text>

      {!isPolling ? (
        <Chip
          compact
          mode="outlined"
          onPress={onResumePolling}
          style={{ marginTop: 8 }}
        >
          Polling paused • Tap to resume
        </Chip>
      ) : null}
    </View>
  );
}
