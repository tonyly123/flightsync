import { authenticate, isAuthenticated, searchFlightEmails } from "./gmail.js";
import { parseFlights } from "./parser.js";
import { addFlightToCalendar } from "./calendar.js";

const $ = (id) => document.getElementById(id);
const stateIds = ["unauthenticated", "ready", "scanning", "results", "empty", "errorState"];
let flights = [];
let addedMap = {};

const logPopup = (...args) => console.log("[FlightSync]", ...args);

function showState(id) {
  stateIds.forEach((s) => $(s).classList.toggle("hidden", s !== id));
}

function showMessage(text, type = "info") {
  const el = $("message");
  el.textContent = text;
  el.className = `message ${type}`;
  el.classList.remove("hidden");
}

function hideMessage() {
  $("message").classList.add("hidden");
}

function storageGet(keys) {
  return new Promise((resolve) => chrome.storage.local.get(keys, resolve));
}

function storageSet(items) {
  return new Promise((resolve) => chrome.storage.local.set(items, resolve));
}

function flightKey(flight) {
  return `${flight.messageId}:${flight.flightNumber || "unknown"}:${flight.departureDateTime || "unknown"}:${flight.departureAirport || ""}:${flight.arrivalAirport || ""}`;
}

function formatDate(dateTime) {
  if (!dateTime) return "Unknown date";
  const d = new Date(dateTime);
  if (Number.isNaN(d.getTime())) return dateTime.slice(0, 10);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function formatTime(dateTime) {
  if (!dateTime) return "Unknown";
  const t = dateTime.split("T")[1]?.slice(0, 5);
  return t || "Unknown";
}

async function loadAddedMap() {
  const data = await storageGet(["addedFlights"]);
  addedMap = data.addedFlights || {};
}

async function markAdded(flight, result) {
  addedMap[flightKey(flight)] = { addedAt: Date.now(), eventId: result.eventId || null, eventLink: result.eventLink || null, messageId: flight.messageId };
  await storageSet({ addedFlights: addedMap });
}

function renderFlights() {
  const list = $("flightList");
  list.innerHTML = "";
  $("addAllBtn").textContent = `Add All ${flights.length} Flights`;
  flights.forEach((flight, index) => {
    const key = flightKey(flight);
    const added = Boolean(addedMap[key]);
    const card = document.createElement("article");
    card.className = "flight-card";
    card.innerHTML = `
      <div class="flight-main">
        <div class="flight-title">${flight.airline || "Unknown Airline"}</div>
        <div class="flight-number">${flight.flightNumber || "Flight # unknown"}</div>
      </div>
      <div class="route">${flight.departureAirport || "???"} → ${flight.arrivalAirport || "???"}</div>
      <div class="flight-meta">${formatDate(flight.departureDateTime)}</div>
      <div class="flight-meta">Depart ${formatTime(flight.departureDateTime)} · Arrive ${formatTime(flight.arrivalDateTime)}</div>
      <button class="${added ? "added" : "secondary"}" data-index="${index}" ${added ? "disabled" : ""}>${added ? "Added ✓" : "Add"}</button>
    `;
    list.appendChild(card);
  });
  list.querySelectorAll("button[data-index]").forEach((button) => {
    button.addEventListener("click", () => addOne(Number(button.dataset.index), button));
  });
}

async function addOne(index, button) {
  const flight = flights[index];
  if (!flight) return;
  try {
    button.disabled = true;
    button.textContent = "Adding…";
    const result = await addFlightToCalendar(flight);
    if (!result.success) throw new Error(result.error || "Calendar API error");
    await markAdded(flight, result);
    button.className = "added";
    button.textContent = "Added ✓";
    showMessage(result.duplicate ? "Flight already existed in Calendar." : "Flight added to Calendar.", "success");
  } catch (error) {
    logPopup("Add flight failed", error);
    button.disabled = false;
    button.textContent = "Add";
    showMessage(error.message || "Could not add flight to Calendar.", "error");
  }
}

async function addAll() {
  const buttons = [...document.querySelectorAll("button[data-index]")];
  for (const button of buttons) {
    if (!button.disabled) await addOne(Number(button.dataset.index), button);
  }
}

function friendlyError(error) {
  const msg = (error.message || String(error)).toLowerCase();
  if (msg.includes("failed to fetch") || msg.includes("network")) return "No internet connection or Google APIs are unreachable.";
  if (msg.includes("401") || msg.includes("token")) return "Your sign-in expired. Please reconnect and try again.";
  if (msg.includes("quota") || msg.includes("429")) return "Gmail API quota exceeded. Please try again later.";
  if (msg.includes("calendar")) return "Google Calendar API error. Please try again.";
  return error.message || String(error);
}

async function scan() {
  try {
    hideMessage();
    showState("scanning");
    await loadAddedMap();
    const emails = await searchFlightEmails();
    flights = parseFlights(emails).filter((f) => f.flightNumber || (f.departureAirport && f.arrivalAirport));
    if (!flights.length) showState("empty");
    else {
      renderFlights();
      showState("results");
    }
  } catch (error) {
    logPopup("Scan failed", error);
    $("errorText").textContent = friendlyError(error);
    showState("errorState");
  }
}

async function connect() {
  try {
    hideMessage();
    await authenticate();
    $("connectedBadge").classList.remove("hidden");
    showMessage("Connected successfully.", "success");
    showState("ready");
  } catch (error) {
    $("errorText").textContent = friendlyError(error);
    showState("errorState");
  }
}

async function init() {
  $("connectBtn").addEventListener("click", connect);
  $("scanBtn").addEventListener("click", scan);
  $("retryEmptyBtn").addEventListener("click", scan);
  $("retryErrorBtn").addEventListener("click", scan);
  $("addAllBtn").addEventListener("click", addAll);
  await loadAddedMap();
  const authed = await isAuthenticated();
  $("connectedBadge").classList.toggle("hidden", !authed);
  showState(authed ? "ready" : "unauthenticated");
}

document.addEventListener("DOMContentLoaded", init);
