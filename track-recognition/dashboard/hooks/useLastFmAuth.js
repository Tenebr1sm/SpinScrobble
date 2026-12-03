import { useCallback, useEffect, useState } from 'react';
import { Linking, Platform } from 'react-native';

const API_URL = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:3000';

export function useLastFmAuth(onNotify) {
  const [loggedIn, setLoggedIn] = useState(false);
  const [username, setUsername] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);

  const fetchAuthStatus = useCallback(async () => {
    try {
      const response = await fetch(`${API_URL}/api/auth/status`);
      if (!response.ok) return;
      const data = await response.json();
      setLoggedIn(Boolean(data.loggedIn));
      setUsername(data.username || null);
    } catch {
      // Backend offline; keep current state
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAuthStatus();

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('auth') === 'success') {
        onNotify?.('Connected to Last.fm!');
        window.history.replaceState({}, document.title, window.location.pathname);
      }

      window.addEventListener('focus', fetchAuthStatus);
      return () => window.removeEventListener('focus', fetchAuthStatus);
    }
  }, [fetchAuthStatus, onNotify]);

  const login = () => {
    const loginUrl = `${API_URL}/login`;
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.location.href = loginUrl;
    } else {
      Linking.openURL(loginUrl);
    }
  };

  const logout = async () => {
    setAuthLoading(true);
    try {
      const response = await fetch(`${API_URL}/api/auth/logout`, {
        method: 'POST',
      });
      if (response.ok) {
        setLoggedIn(false);
        setUsername(null);
        onNotify?.('Logged out of Last.fm');
      }
    } catch {
      onNotify?.('Could not reach backend to log out');
    } finally {
      setAuthLoading(false);
    }
  };

  return {
    loggedIn,
    username,
    authLoading,
    login,
    logout,
  };
}