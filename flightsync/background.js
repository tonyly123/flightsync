/*
FlightSync Setup Instructions

1. Create a Google Cloud project
   - Go to https://console.cloud.google.com/
   - Create a new project named "FlightSync" or select an existing project.

2. Enable required APIs
   - In Google Cloud Console, open "APIs & Services" → "Library".
   - Enable "Gmail API".
   - Enable "Google Calendar API".

3. Configure OAuth consent screen
   - Open "APIs & Services" → "OAuth consent screen".
   - Choose the appropriate user type.
   - Add the app name "FlightSync" and complete the required fields.
   - Add these scopes:
     https://www.googleapis.com/auth/gmail.readonly
     https://www.googleapis.com/auth/calendar.events
   - Add test users if your app is in testing mode.

4. Create OAuth2 credentials for a Chrome extension
   - Open "APIs & Services" → "Credentials".
   - Click "Create Credentials" → "OAuth client ID".
   - Select "Chrome Extension" as the application type.
   - Load this extension unpacked once in Chrome to get its Extension ID from chrome://extensions.
   - Enter that Extension ID in the OAuth client configuration.

5. Replace client ID
   - Copy the OAuth client ID.
   - Replace YOUR_CLIENT_ID_HERE in manifest.json with that client ID.

6. Load the extension
   - Open chrome://extensions.
   - Enable "Developer mode".
   - Click "Load unpacked".
   - Select the flightsync/ folder.
   - Ensure icons/icon128.png exists as a real PNG file.
*/

const FLIGHTSYNC_SCOPES = [
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/calendar.events"
];

const log = (...args) => console.log("[FlightSync]", ...args);
const warn = (...args) => console.warn("[FlightSync]", ...args);

function chromeGetAuthToken(details) {
  return new Promise((resolve, reject) => {
    chrome.identity.getAuthToken(details, (token) => {
      const err = chrome.runtime.lastError;
      if (err) reject(new Error(err.message));
      else resolve(token);
    });
  });
}

function chromeRemoveCachedAuthToken(token) {
  return new Promise((resolve) => {
    chrome.identity.removeCachedAuthToken({ token }, () => resolve());
  });
}

function storageGet(keys) {
  return new Promise((resolve) => chrome.storage.local.get(keys, resolve));
}

function storageSet(items) {
  return new Promise((resolve) => chrome.storage.local.set(items, resolve));
}

async function authenticate(interactive = true) {
  try {
    log("Starting OAuth authentication");
    const token = await chromeGetAuthToken({ interactive, scopes: FLIGHTSYNC_SCOPES });
    if (!token) throw new Error("No OAuth token returned by Chrome Identity.");
    await storageSet({ authToken: token, authenticatedAt: Date.now() });
    log("Authentication successful");
    return token;
  } catch (error) {
    warn("Authentication failed", error);
    throw error;
  }
}

async function getStoredToken() {
  const data = await storageGet(["authToken"]);
  return data.authToken || null;
}

async function isAuthenticated() {
  const token = await getStoredToken();
  if (token) return true;
  try {
    const silentToken = await authenticate(false);
    return Boolean(silentToken);
  } catch (_) {
    return false;
  }
}

async function getToken(interactive = false) {
  const stored = await getStoredToken();
  if (stored) return stored;
  return authenticate(interactive);
}

async function refreshTokenAfter401(token) {
  if (token) await chromeRemoveCachedAuthToken(token);
  await storageSet({ authToken: null });
  return authenticate(true);
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    try {
      if (!message || !message.type) return;
      if (message.type === "AUTHENTICATE") {
        const token = await authenticate(true);
        sendResponse({ success: true, token });
      } else if (message.type === "GET_TOKEN") {
        const token = await getToken(Boolean(message.interactive));
        sendResponse({ success: true, token });
      } else if (message.type === "IS_AUTHENTICATED") {
        sendResponse({ success: true, authenticated: await isAuthenticated() });
      } else if (message.type === "REFRESH_TOKEN_AFTER_401") {
        const token = await refreshTokenAfter401(message.token);
        sendResponse({ success: true, token });
      }
    } catch (error) {
      sendResponse({ success: false, error: error.message || String(error) });
    }
  })();
  return true;
});

log("Background service worker loaded");
