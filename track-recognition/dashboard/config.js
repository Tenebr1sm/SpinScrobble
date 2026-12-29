import { Platform } from 'react-native';

function resolveApiUrl() {
  const configured = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (configured && !configured.includes('<IP_ADDR>')) {
    return configured.replace(/\/+$/, '');
  }

  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location?.hostname) {
    const protocol = window.location.protocol === 'https:' ? 'https:' : 'http:';
    return `${protocol}//${window.location.hostname}:3000`;
  }

  return 'http://localhost:3000';
}

export const API_URL = resolveApiUrl();
