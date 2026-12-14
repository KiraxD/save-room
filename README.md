# SAVE ROOM

A booking site for a private PS5 room at KP-25A, KIIT Campus, Bhubaneswar: one console, one 27-inch display, Rs 200 an hour, round the clock, with at most ten booked hours a day.

Static site, no build step, no server, no accounts. Host it on GitHub Pages.

## Files

| File | What it is |
| --- | --- |
| `index.html` | The site: hero, the room, slots and booking, today's board, questions |
| `styles.css` | All styling |
| `app.js` | Availability, slot picking, the request flow |
| `config.js` | Price, hours, contact details. The only file you normally edit |
| `schedule.json` | The booking sheet: which hours are taken, which days are closed |
| `brand.html` | Brand sheet: name, mark, palette, type, voice |
| `owner.html` | Private tool for adding confirmed bookings. Not linked from the site |
| `logo-mark.svg` | The mark on its own |

## Change the basics

Open `config.js`:

- `pricePerHour` — 200
- `openHour` / `closeHour` — 0 and 24: the room takes bookings at any hour
- `maxHoursPerDay` — 10. When a date reaches ten booked hours it stops accepting bookings
- `maxHours` — longest single booking (4)
- `bookingPhone` — WhatsApp number in international format, digits only, e.g. `919999999999`. **This is empty right now.** Until it is set, the confirmation shows a "Copy request" button instead of a WhatsApp button.
- `autoConfirm` — `false` means a request is held until you confirm it. `true` says the slot is booked the moment it is sent (only use this if you will actually honour whatever comes in).

## How a booking works

1. Someone picks a day, a start time and a length, enters a name and a mobile, and sends the request.
2. The request opens in WhatsApp, addressed to you, with a reference code (`SR-XXXX`), the day, the time, the name and the number.
3. You confirm it in that WhatsApp thread and take payment at the room.
4. You open `owner.html`, add the slot (day, start, hours, name, mobile) and press **Add to the sheet**.
5. Press **Copy file** and paste it over `schedule.json` in the GitHub repo. Commit. The site shows those hours as taken within a minute.

Names and numbers stay in your browser on `owner.html`. The published `schedule.json` holds only `date`, `start` and `hours`, so no customer details end up on a public page.

To close a day (day off, repair, festival), use **Close a day** on `owner.html` and publish the same way.

## Publish it

1. New repo on GitHub, name it `save-room`, public, no template.
2. Add every file in this folder to the root of the repo.
3. Settings, Pages, Source: `Deploy from a branch`, branch `main`, folder `/ (root)`. Save.
4. The site lands at `https://kiraxd.github.io/save-room/`.

Keep the repo public if you want the free Pages URL. That is also why customer names never go into `schedule.json`.

## What is not set yet

These are placeholders waiting on the owner's answers, and each one is a one-line change:

- The booking WhatsApp number (`config.js` → `bookingPhone`), and whether there is an Instagram handle (`instagram`).
- The area shown in public. Right now the site says "KIIT campus area", and the room number only goes out with a confirmation.
- Whether bookings auto-confirm, or you confirm each one on WhatsApp (`autoConfirm`).
- The exact hours. The site now runs 24 hours with a ten-booked-hours cap per day, which is the setting he described; say the word and it can become a fixed window instead.
- Payment: the site says UPI after the session, not at booking. Change it if you want it collected up front.
- The games list: the site says "on the shelf, pick when you walk in" rather than naming titles.
- Whether a friend can join for the same Rs 200 an hour, and whether two controllers are available.
- Late and cancellation rules. The current wording is a fair default, not your policy.
