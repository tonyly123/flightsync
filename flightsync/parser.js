export const AIRPORT_TIMEZONES = {
  ATL: "America/New_York", LAX: "America/Los_Angeles", ORD: "America/Chicago", DFW: "America/Chicago",
  DEN: "America/Denver", JFK: "America/New_York", SFO: "America/Los_Angeles", SEA: "America/Los_Angeles",
  LAS: "America/Los_Angeles", MCO: "America/New_York", EWR: "America/New_York", CLT: "America/New_York",
  PHX: "America/Phoenix", IAH: "America/Chicago", MIA: "America/New_York", BOS: "America/New_York",
  MSP: "America/Chicago", FLL: "America/New_York", DTW: "America/Detroit", PHL: "America/New_York",
  LGA: "America/New_York", BWI: "America/New_York", SLC: "America/Denver", SAN: "America/Los_Angeles",
  DCA: "America/New_York", IAD: "America/New_York", TPA: "America/New_York", HNL: "Pacific/Honolulu",
  PDX: "America/Los_Angeles", STL: "America/Chicago"
};

const AIRLINES = [
  { name: "United Airlines", domains: ["united.com"], codes: ["UA", "UAL"] },
  { name: "Delta Air Lines", domains: ["delta.com"], codes: ["DL", "DAL"] },
  { name: "American Airlines", domains: ["aa.com", "americanairlines.com"], codes: ["AA", "AAL"] },
  { name: "Southwest Airlines", domains: ["southwest.com"], codes: ["WN", "SWA"] },
  { name: "JetBlue", domains: ["jetblue.com"], codes: ["B6", "JBU"] },
  { name: "Alaska Airlines", domains: ["alaskaair.com"], codes: ["AS", "ASA"] },
  { name: "Spirit Airlines", domains: ["spirit.com"], codes: ["NK", "NKS"] },
  { name: "Frontier Airlines", domains: ["frontier.com"], codes: ["F9", "FFT"] }
];

const MONTHS = {
  jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3, may: 4,
  jun: 5, june: 5, jul: 6, july: 6, aug: 7, august: 7, sep: 8, sept: 8, september: 8,
  oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11
};

const logParser = (...args) => console.log("[FlightSync]", ...args);

function inferAirline(email, flightNumber) {
  const source = `${email.from || ""} ${email.subject || ""}`.toLowerCase();
  for (const airline of AIRLINES) {
    if (airline.domains.some((d) => source.includes(d)) || source.includes(airline.name.toLowerCase())) return airline.name;
  }
  const prefix = (flightNumber || "").replace(/[^A-Z0-9]/gi, "").match(/^[A-Z0-9]{1,3}/)?.[0]?.toUpperCase();
  if (prefix) {
    const found = AIRLINES.find((a) => a.codes.includes(prefix));
    if (found) return found.name;
  }
  return null;
}

function normalizeFlightNumber(raw) {
  if (!raw) return null;
  const compact = raw.toUpperCase().replace(/\s+/g, " ").trim();
  const match = compact.match(/\b(UA|DL|AA|WN|B6|AS|NK|F9)\s*([0-9]{1,4})\b/);
  return match ? `${match[1]} ${match[2]}` : null;
}

function parseDate(text) {
  let m = text.match(/\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)?\.?[,]?\s*(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?[,]?\s+(\d{4})\b/i);
  if (m) return { year: Number(m[3]), month: MONTHS[m[1].toLowerCase().replace(/\.$/, "")], day: Number(m[2]) };
  m = text.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
  if (m) return { year: Number(m[3]), month: Number(m[1]) - 1, day: Number(m[2]) };
  return null;
}

function parseTime(text) {
  const m = text.match(/\b(\d{1,2}):(\d{2})\s*(AM|PM|am|pm)?\b/);
  if (!m) return null;
  let hour = Number(m[1]);
  const minute = Number(m[2]);
  const ap = m[3]?.toUpperCase();
  if (ap === "PM" && hour < 12) hour += 12;
  if (ap === "AM" && hour === 12) hour = 0;
  if (hour > 23 || minute > 59) return null;
  return { hour, minute };
}

function buildIso(date, time) {
  if (!date || !time) return null;
  const y = String(date.year).padStart(4, "0");
  const mo = String(date.month + 1).padStart(2, "0");
  const d = String(date.day).padStart(2, "0");
  const h = String(time.hour).padStart(2, "0");
  const mi = String(time.minute).padStart(2, "0");
  return `${y}-${mo}-${d}T${h}:${mi}:00`;
}

function findConfirmationCode(text) {
  return text.match(/(?:confirmation|record locator|booking reference|confirmation code)\s*[:#]?\s*([A-Z0-9]{5,8})/i)?.[1]?.toUpperCase() || null;
}

function findPassengerName(text) {
  const m = text.match(/(?:passenger|traveler|traveller|name)\s*[:#]?\s*([A-Z][A-Za-z'\-]+(?:\s+[A-Z][A-Za-z'\-]+){1,3})/);
  return m ? m[1].trim() : null;
}

function splitLegCandidates(text) {
  const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const chunks = [];
  for (let i = 0; i < lines.length; i++) {
    if (/\b(UA|DL|AA|WN|B6|AS|NK|F9)\s*\d{1,4}\b/i.test(lines[i]) || /\b[A-Z]{3}\s*(?:→|to|-)\s*[A-Z]{3}\b/i.test(lines[i])) {
      chunks.push(lines.slice(Math.max(0, i - 3), Math.min(lines.length, i + 8)).join("\n"));
    }
  }
  return chunks.length ? chunks : [text];
}

function extractRoute(chunk) {
  let m = chunk.match(/\b([A-Z]{3})\s*(?:→|to|-)\s*([A-Z]{3})\b/);
  if (m) return { departureAirport: m[1], arrivalAirport: m[2] };
  m = chunk.match(/(?:from|depart(?:ing|ure)?)\s*[:]?\s*([A-Z]{3}).{0,80}(?:to|arriv(?:ing|al)?)\s*[:]?\s*([A-Z]{3})/is);
  if (m) return { departureAirport: m[1], arrivalAirport: m[2] };
  const codes = [...chunk.matchAll(/\b([A-Z]{3})\b/g)].map((x) => x[1]).filter((c) => AIRPORT_TIMEZONES[c]);
  return codes.length >= 2 ? { departureAirport: codes[0], arrivalAirport: codes[1] } : { departureAirport: null, arrivalAirport: null };
}

function extractDateTimes(chunk) {
  const date = parseDate(chunk);
  const timeMatches = [...chunk.matchAll(/\b\d{1,2}:\d{2}\s*(?:AM|PM|am|pm)?\b/g)].map((m) => parseTime(m[0])).filter(Boolean);
  return { departureDateTime: buildIso(date, timeMatches[0] || null), arrivalDateTime: buildIso(date, timeMatches[1] || null) };
}

export function parseFlights(emailObjects) {
  const flights = [];
  for (const email of emailObjects || []) {
    try {
      const text = `${email.subject || ""}\n${email.bodyText || ""}`;
      const confirmationCode = findConfirmationCode(text);
      const passengerName = findPassengerName(text);
      for (const chunk of splitLegCandidates(text)) {
        const flightNumber = normalizeFlightNumber(chunk.match(/\b(?:UA|DL|AA|WN|B6|AS|NK|F9)\s*\d{1,4}\b/i)?.[0]);
        const route = extractRoute(chunk);
        const times = extractDateTimes(chunk);
        if (!flightNumber && !route.departureAirport && !route.arrivalAirport) continue;
        flights.push({
          messageId: email.messageId,
          subject: email.subject || null,
          airline: inferAirline(email, flightNumber),
          flightNumber,
          departureAirport: route.departureAirport,
          arrivalAirport: route.arrivalAirport,
          departureDateTime: times.departureDateTime,
          arrivalDateTime: times.arrivalDateTime,
          departureTZ: route.departureAirport ? AIRPORT_TIMEZONES[route.departureAirport] || null : null,
          arrivalTZ: route.arrivalAirport ? AIRPORT_TIMEZONES[route.arrivalAirport] || null : null,
          confirmationCode,
          passengerName
        });
      }
    } catch (error) {
      logParser("Parser error", error);
    }
  }
  const seen = new Set();
  return flights.filter((f) => {
    const key = `${f.messageId}|${f.flightNumber}|${f.departureAirport}|${f.arrivalAirport}|${f.departureDateTime}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
