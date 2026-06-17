const GMAIL_QUERY = '(subject:"flight confirmation" OR subject:"booking confirmation" OR subject:"itinerary" OR subject:"e-ticket" OR from:delta.com OR from:united.com OR from:aa.com OR from:southwest.com OR from:jetblue.com OR from:alaskaair.com OR from:spirit.com OR from:frontier.com) newer_than:180d';

const gmailLog = (...args) => console.log("[FlightSync]", ...args);

function sendRuntimeMessage(message) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(message, (response) => {
      const err = chrome.runtime.lastError;
      if (err) reject(new Error(err.message));
      else if (!response || response.success === false) reject(new Error(response?.error || "Unknown extension message error"));
      else resolve(response);
    });
  });
}

export async function authenticate() {
  const response = await sendRuntimeMessage({ type: "AUTHENTICATE" });
  return response.token;
}

export async function getToken(interactive = false) {
  const response = await sendRuntimeMessage({ type: "GET_TOKEN", interactive });
  return response.token;
}

export async function isAuthenticated() {
  const response = await sendRuntimeMessage({ type: "IS_AUTHENTICATED" });
  return Boolean(response.authenticated);
}

async function refreshAfter401(token) {
  const response = await sendRuntimeMessage({ type: "REFRESH_TOKEN_AFTER_401", token });
  return response.token;
}

async function authorizedFetch(url, options = {}, retry = true) {
  let token = await getToken(true);
  const response = await fetch(url, { ...options, headers: { ...(options.headers || {}), Authorization: `Bearer ${token}` } });
  if (response.status === 401 && retry) {
    gmailLog("Token expired; refreshing");
    token = await refreshAfter401(token);
    return fetch(url, { ...options, headers: { ...(options.headers || {}), Authorization: `Bearer ${token}` } });
  }
  return response;
}

function decodeBase64Url(data) {
  if (!data) return "";
  const normalized = data.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(data.length / 4) * 4, "=");
  const binary = atob(normalized);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder("utf-8").decode(bytes);
}

function stripHtml(html) {
  const div = document.createElement("div");
  div.innerHTML = html || "";
  return div.textContent || div.innerText || "";
}

function collectParts(payload, out = { text: [], html: [] }) {
  if (!payload) return out;
  const mimeType = payload.mimeType || "";
  const data = payload.body?.data;
  if (data) {
    const decoded = decodeBase64Url(data);
    if (mimeType.includes("text/plain")) out.text.push(decoded);
    else if (mimeType.includes("text/html")) out.html.push(decoded);
  }
  for (const part of payload.parts || []) collectParts(part, out);
  return out;
}

function header(headers, name) {
  return (headers || []).find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || "";
}

export async function searchFlightEmails() {
  try {
    gmailLog("Searching Gmail for flight confirmations");
    const listUrl = `https://www.googleapis.com/gmail/v1/users/me/messages?q=${encodeURIComponent(GMAIL_QUERY)}&maxResults=50`;
    const listResponse = await authorizedFetch(listUrl);
    if (!listResponse.ok) throw new Error(`Gmail API error ${listResponse.status}: ${await listResponse.text()}`);
    const listData = await listResponse.json();
    const messages = listData.messages || [];
    const emails = [];
    for (const msg of messages) {
      const url = `https://www.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(msg.id)}?format=full`;
      const res = await authorizedFetch(url);
      if (!res.ok) {
        gmailLog("Skipping message due to fetch error", msg.id, res.status);
        continue;
      }
      const full = await res.json();
      const parts = collectParts(full.payload);
      const bodyHtml = parts.html.join("\n");
      const bodyText = parts.text.join("\n") || stripHtml(bodyHtml);
      emails.push({
        messageId: full.id,
        subject: header(full.payload?.headers, "Subject"),
        from: header(full.payload?.headers, "From"),
        date: header(full.payload?.headers, "Date"),
        bodyText,
        bodyHtml
      });
    }
    gmailLog(`Fetched ${emails.length} candidate emails`);
    return emails;
  } catch (error) {
    gmailLog("Gmail search failed", error);
    throw error;
  }
}
