/* SAVE ROOM · site settings
   Everything the room needs to change lives here. Hours, price, contact.
   Nothing else in the site has to be touched. */

window.SAVE_ROOM_CONFIG = {
  brand: 'SAVE ROOM',
  area: 'KIIT Campus, Bhubaneswar',
  timezone: 'Asia/Kolkata',

  pricePerHour: 200,
  openDate: '2026-12-18', // the room opens on this date; no booking can start before it
  openHour: 0,         // first bookable hour, 24h clock (the room runs round the clock)
  closeHour: 24,       // last bookable hour + 1
  maxHoursPerDay: 10,  // the cap: once a date has this many booked hours it closes itself
  minHours: 1,
  maxHours: 10,        // longest single booking (the whole day's cap, if it is free)
  advanceDays: 7,      // how far ahead the calendar opens
  leadMinutes: 30,     // no booking for a slot starting sooner than this

  // Live availability. Paste the Apps Script web app URL here (README, step 2).
  // Empty means the site falls back to schedule.json, which only one device sees.
  endpoint: 'https://script.google.com/macros/s/AKfycbwahHZ6IC5-QTE1PM-0LLIOSwYxYndjiHodSkMhZxjfMgT5eknH-WncXfwhiMrsQ5sE/exec',
  refreshSeconds: 25,   // how often the page re-reads the sheet

  // Bookings arrive on WhatsApp. Digits only, with country code. Leave '' to
  // fall back to a copy-the-details button until the number is set.
  bookingPhone: '',
  instagram: '',

  // false = a request is held until the room confirms it on WhatsApp.
  autoConfirm: false,

  policies: {
    late: 'Your hour starts at the time you booked. Message us if you are running behind.',
    cancel: 'Tell us on WhatsApp as early as you can, so the slot can go to someone else.',
    pay: 'By UPI after your session, not at booking. This site only holds your slot request.'
  }
};
