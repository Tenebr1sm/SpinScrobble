import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, Platform } from 'react-native';
import { API_URL } from '../config';

const POLL_INTERVAL_MS = 2000;
const MAX_POLL_DURATION_MS = 3 * 60 * 1000;

export function useLastFmAuth(onNotify) {
  const [loggedIn, setLoggedIn] = useState(false);
  const [username, setUsername] = useState(null);
  const [configured, setConfigured] = useState(true);
  const [authLoading, setAuthLoading] = useState(true);
  const [waitingForApproval, setWaitingForApproval] = useState(false);

  const pollTimerRef = useRef(null);
  const pollDeadlineRef = useRef(0);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    setWaitingForApproval(false);
  }, []);

  const checkPendingAuth = useCallback(async (silent = false) => {
    if (!silent && Date.now() > pollDeadlineRef.current) {
      stopPolling();
      onNotify?.('Last.fm approval timed out. Click Connect Last.fm to try again.');
      return;
    }

    try {
      const response = await fetch(`${API_URL}/api/auth/poll`);
      if (!response.ok) {
        if (!silent) {
          stopPolling();
          onNotify?.('Could not finish Last.fm sign-in.');
        }
        return;
      }

      const data = await response.json();
      if (data.loggedIn) {
        stopPolling();
        setLoggedIn(true);
        setUsername(data.username || null);
        onNotify?.(`Connected to Last.fm${data.username ? ` as ${data.username}` : ''}!`);
        return;
      }

      if (data.expired && !silent) {
        stopPolling();
        onNotify?.('Last.fm login expired. Click Connect Last.fm to try again.');
      }
    } catch {
      // Ignore brief polling blip; next tick retries
    }
  }, [onNotify, stopPolling]);

  const fetchAuthStatus = useCallback(async () => {
    try {
      const response = await fetch(`${API_URL}/api/auth/status`);
      if (!response.ok) return;
      const data = await response.json();
      const isLoggedIn = Boolean(data.loggedIn);
      setLoggedIn(isLoggedIn);
      setUsername(data.username || null);
      setConfigured(data.configured !== false);

      // If user approved in the same tab and pressed Back, complete the pending token exchange
      if (!isLoggedIn && data.configured !== false) {
        checkPendingAuth(true);
      }
    } catch {
      // Backend offline; keep current state
    } finally {
      setAuthLoading(false);
    }
  }, [checkPendingAuth]);

  useEffect(() => {
    fetchAuthStatus();

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('auth') === 'success') {
        onNotify?.('Connected to Last.fm!');
        window.history.replaceState({}, document.title, window.location.pathname);
      }

      const onFocus = () => {
        if (pollTimerRef.current) {
          checkPendingAuth(false);
        } else {
          fetchAuthStatus();
        }
      };

      const onPageShow = () => fetchAuthStatus();

      window.addEventListener('focus', onFocus);
      window.addEventListener('pageshow', onPageShow);
      return () => {
        window.removeEventListener('focus', onFocus);
        window.removeEventListener('pageshow', onPageShow);
      };
    }
  }, [fetchAuthStatus, checkPendingAuth, onNotify]);

  useEffect(() => {
    return () => {
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
      }
    };
  }, []);

  const login = useCallback(async () => {
    setAuthLoading(true);

    // Open the tab synchronously inside the click handler (without noopener,
    // which forces window.open() to return null in modern browsers).
    let popup = null;
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      popup = window.open('about:blank', '_blank');
    }

    try {
      const response = await fetch(`${API_URL}/api/auth/start`);
      const data = await response.json().catch(() => ({}));

      if (!response.ok || !data?.authUrl) {
        if (popup && !popup.closed) popup.close();
        onNotify?.(data?.error || 'Could not start Last.fm sign-in.');
        return;
      }

      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        if (popup && !popup.closed) {
          try {
            popup.opener = null;
          } catch {
            // Ignore cross-origin opener assignment failure
          }
          popup.location.href = data.authUrl;
        } else {
          // Popup blocked — open in same tab; pageshow/mount poll completes login on Back
          window.location.href = data.authUrl;
          return;
        }
      } else {
        await Linking.openURL(data.authUrl);
      }

      setWaitingForApproval(true);
      pollDeadlineRef.current = Date.now() + MAX_POLL_DURATION_MS;
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
      pollTimerRef.current = setInterval(() => checkPendingAuth(false), POLL_INTERVAL_MS);
      onNotify?.('Approve SpinScrobbler in the Last.fm tab to finish connecting.');
    } catch {
      if (popup && !popup.closed) popup.close();
      onNotify?.('Could not reach backend to start Last.fm sign-in.');
    } finally {
      setAuthLoading(false);
    }
  }, [checkPendingAuth, onNotify]);

  const logout = useCallback(async () => {
    stopPolling();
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
  }, [onNotify, stopPolling]);

  return {
    loggedIn,
    username,
    configured,
    authLoading,
    waitingForApproval,
    login,
    logout,
  };
}
