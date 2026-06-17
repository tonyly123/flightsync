import { getToken } from "./gmail.js";

const calendarLog = (...args) => console.log("[FlightSync]", ...args);

async function authorizedCalendarFetch(url, options = {}) {
  const token = await getToken(true);
  return fetch(url, { ...options, headers: { "Content-Type": "application/json", ...(options.headers || {}), Authorization: `Bearer ${token}` } });
}

function sameDateRange(dateTime) {
  const date = dateTime ? dateTime.slice(0, 10) : new Date().toISOString().slice(0, 10);
  return { timeMin: `${date}T00:00:00Z`, timeMax: `${date}T23:59:59Z` };
}

export async function addFlightToCalendar(flightData) {
  try {
    if (!flightData || !flightData.flightNumber || !flightData.departureDateTime || !flightData.arrivalDateTime) {
      return { success: false, error: "Flight is missing required calendar fields." };
    }
    const range = sameDateRange(flightData.departureDateTime);
    const search = new URL("https://www.googleapis.com/calendar/v3/calendars/primary/events");
    search.searchParams.set("q", flightData.flightNumber);
    search.searchParams.set("timeMin", range.timeMin);
    search.searchParams.set("timeMax", range.timeMax);
    search.searchParams.set("singleEvents", "true");
    const existingRes = await authorizedCalendarFetch(search.toString());
    if (!existingRes.ok) throw new Error(`Calendar duplicate check error ${existingRes.status}: ${await existingRes.text()}`);
    const existing = await existingRes.json();
    const already = (existing.items || []).find((event) => (event.summary || "").includes(flightData.flightNumber));
    if (already) return { success: true, eventId: already.id, eventLink: already.htmlLink, duplicate: true };

    const event = {
      summary: `✈️ ${flightData.flightNumber} ${flightData.departureAirport || ""} → ${flightData.arrivalAirport || ""}`.trim(),
      description: `Airline: ${flightData.airline || ""}\nConfirmation: ${flightData.confirmationCode || ""}\nPassenger: ${flightData.passengerName || ""}`,
      start: { dateTime: flightData.departureDateTime, timeZone: flightData.departureTZ || "UTC" },
      end: { dateTime: flightData.arrivalDateTime, timeZone: flightData.arrivalTZ || flightData.departureTZ || "UTC" },
      reminders: { useDefault: false, overrides: [{ method: "popup", minutes: 120 }, { method: "popup", minutes: 1440 }] }
    };
    const insertRes = await authorizedCalendarFetch("https://www.googleapis.com/calendar/v3/calendars/primary/events", { method: "POST", body: JSON.stringify(event) });
    if (!insertRes.ok) throw new Error(`Calendar insert error ${insertRes.status}: ${await insertRes.text()}`);
    const inserted = await insertRes.json();
    calendarLog("Added calendar event", inserted.id);
    return { success: true, eventId: inserted.id, eventLink: inserted.htmlLink };
  } catch (error) {
    calendarLog("Calendar add failed", error);
    return { success: false, error: error.message || String(error) };
  }
}
