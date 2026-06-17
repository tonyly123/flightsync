# FlightSync

A Chrome extension that automatically finds flight confirmation emails in your Gmail and adds them to Google Calendar with one click. No copy-pasting, no manual entry.

## What it does

You book a flight, get a confirmation email, and forget about it until you need to add it to your calendar. FlightSync handles that automatically. It scans your Gmail for flight confirmations, parses out the flight details, and lets you push them to Google Calendar in one click.

## How it works

The extension talks directly to the Gmail API and Google Calendar API from the browser with no backend server. Everything runs client-side inside the Chrome extension.

The hardest part was the email parser. Flight confirmation emails have no standard format. United sends HTML tables. Alaska sends plain text blocks. A forwarded itinerary looks completely different from the original. So I wrote a regex-based parser that handles all of it: it detects flight numbers across all major US carriers, extracts IATA airport codes, parses dates in a dozen different formats, handles multipart MIME email bodies, and strips HTML to get at the underlying text. It also splits multi-leg itineraries into separate flight objects so a round trip shows up as two calendar events.

Timezone handling was another real problem. A flight departing LAX at 10:03am needs to go on your calendar as Pacific time, not UTC. I built a lookup table mapping the 30 most common US airports to their IANA timezone strings so departure and arrival times are always localized correctly.

On the auth side, the extension uses Chrome's identity API with OAuth2 to get tokens for both Gmail and Calendar in a single consent flow. It handles token expiry gracefully by catching 401s, removing the cached token, and re-authenticating without breaking the user flow.

Before adding any flight to Calendar, it checks for duplicates by querying existing events on that date so you never end up with the same flight twice.

## Setup

You need to create your own Google Cloud project to get a client ID.

1. Go to console.cloud.google.com and create a new project
2. Enable Gmail API and Google Calendar API
3. Set up an OAuth consent screen and add your Gmail as a test user (or publish the app)
4. Create an OAuth client ID with application type Chrome Extension
5. Load the extension unpacked in Chrome to get your Extension ID, paste it into the Google Cloud client config
6. Copy the client ID into manifest.json where it says YOUR_CLIENT_ID_HERE
7. Reload the extension

## Stack

Vanilla JS, no build step, no npm packages. Manifest V3. Runs entirely in the browser.
