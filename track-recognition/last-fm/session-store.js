const fs = require('fs');
const path = require('path');

const SESSION_FILE = path.join(__dirname, 'session.json');

function loadInitialSession() {
  try {
    if (fs.existsSync(SESSION_FILE)) {
      const saved = JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8'));
      return {
        sessionKey: saved.sessionKey || null,
        username: saved.username || null,
      };
    }
  } catch (err) {
    console.error('[Last.fm] Failed to read session.json:', err.message);
  }

  // Fallback to .env only if session.json has never been created
  if (process.env.LASTFM_SESSION_KEY) {
    return {
      sessionKey: process.env.LASTFM_SESSION_KEY,
      username: process.env.LASTFM_USERNAME || 'Last.fm User',
    };
  }

  return { sessionKey: null, username: null };
}

let currentSession = loadInitialSession();

function persistSession() {
  try {
    fs.writeFileSync(SESSION_FILE, JSON.stringify(currentSession, null, 2), 'utf8');
  } catch (err) {
    console.error('[Last.fm] Failed to save session.json:', err.message);
  }
}

function getSession() {
  return {
    sessionKey: currentSession.sessionKey,
    username: currentSession.username,
    loggedIn: Boolean(currentSession.sessionKey),
  };
}

function setSession({ sessionKey, username }) {
  currentSession = {
    sessionKey: sessionKey || null,
    username: username || null,
  };
  persistSession();
}

function clearSession() {
  currentSession = { sessionKey: null, username: null };
  persistSession();
}

module.exports = {
  getSession,
  setSession,
  clearSession,
};