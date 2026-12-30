// The feel of a swipe, as plain sums. No chrome.* or page calls here, so it can be unit tested in Node.

const AHEAD = 200;  // ms of its own speed a swipe is credited with
const ENOUGH = 110; // px it then has to reach
const STIFF = 26;   // how briskly it snaps: about a fifth of a second

/**
 * Where a swipe ends, seen from the page it began on: one page back (-1), the same page (0) or one page on (1).
 * Never further, however fast it was. `gone` is how far the pages are from that page, `travel` how far
 * the fingers went, both in px, and `speed` theirs when they lifted, in px per ms.
 */
export function landing({ gone, travel, speed, width }) {
  const reach = gone + speed * AHEAD, dir = Math.sign(reach);
  if (Math.abs(travel) < 10 || Math.sign(travel) !== dir) return 0; // only caught hold of, or turned back
  return Math.abs(reach) > Math.min(ENOUGH, width * 0.35) ? dir : 0;
}

/**
 * The snap: carries on at the speed of the fingers and draws in to `to`, without going past it.
 * Returns a function of the ms since. Positions are in pages, speed in pages per ms.
 */
export function snap(from, to, speed = 0) {
  const k = STIFF / 1000, left = from - to, most = k * Math.abs(left);
  const v = left > 0 ? Math.max(-most, Math.min(most * 0.3, speed)) : Math.min(most, Math.max(-most * 0.3, speed));
  return t => to + (left + (v + k * left) * t) * Math.exp(-k * t);
}

// Past the middle of the next page the pull gets heavier, so that even a wild flick glides into place there.
const HALF = 0.5;
/** Where the pages are for how far they are pulled, in pages from the one they began on. */
export const give = pull => { const d = Math.abs(pull); return d <= HALF ? pull : Math.sign(pull) * (HALF + HALF * Math.tanh((d - HALF) / HALF)); };
/** The other way round. */
export const pullFor = place => { const d = Math.min(0.97, Math.abs(place)); return d <= HALF ? place : Math.sign(place) * (HALF + HALF * Math.atanh((d - HALF) / HALF)); };
export const FULL = 1.25; // pulling further than this changes nothing, so that turning back works at once
