export type Mode = 'cursor' | 'highlight' | 'outline';
export type CursorShape = 'hand' | 'dot' | 'arrow';
export const palette = { green: '#386c46', blue: '#2563eb', purple: '#9333ea', red: '#dc2626', orange: '#ea580c', black: '#202020' } as const;
// Drawn over the words at a third of full strength; yellow is the original.
export const highlights = { yellow: '#edc961', green: '#5fcf7a', blue: '#5aa9f7', pink: '#f77fb4', orange: '#f7934c', purple: '#a988f5' } as const;
export type Settings = { wpm: number; mode: Mode; natural: boolean; autoScroll: boolean; cursorShape: CursorShape; cursorSize: number; thickness: number; color: keyof typeof palette | 'auto'; groupSize: number; showControls: boolean; highlightColor: keyof typeof highlights; darkPage: boolean };
export const defaults: Settings = { wpm: 250, mode: 'cursor', natural: true, autoScroll: true, cursorShape: 'hand', cursorSize: 24, thickness: 2, color: 'auto', groupSize: 1, showControls: true, highlightColor: 'yellow', darkPage: false };
export type Segment = { text: string; start: number; end: number; punctuation: string };

export function sanitizeSettings(value: Partial<Settings> = {}): Settings {
  return {
    wpm: typeof value.wpm === 'number' && Number.isFinite(value.wpm) ? Math.max(60, Math.min(1000, Math.round(value.wpm))) : defaults.wpm,
    mode: ['cursor', 'highlight', 'outline'].includes(value.mode ?? '') ? value.mode! : defaults.mode,
    natural: typeof value.natural === 'boolean' ? value.natural : defaults.natural,
    autoScroll: typeof value.autoScroll === 'boolean' ? value.autoScroll : defaults.autoScroll,
    showControls: typeof value.showControls === 'boolean' ? value.showControls : true,
    cursorShape: ['hand', 'dot', 'arrow'].includes(value.cursorShape ?? '') ? value.cursorShape! : defaults.cursorShape,
    cursorSize: typeof value.cursorSize === 'number' && Number.isFinite(value.cursorSize) ? Math.max(value.cursorShape === 'dot' ? 1 : 12, Math.min(value.cursorShape === 'dot' ? 30 : 40, Math.round(value.cursorSize))) : defaults.cursorSize,
    thickness: typeof value.thickness === 'number' && Number.isFinite(value.thickness) ? Math.max(1, Math.min(4, Math.round(value.thickness * 2) / 2)) : defaults.thickness,
    color: value.color === 'auto' || Object.hasOwn(palette, value.color ?? '') ? value.color! : defaults.color,
    groupSize: typeof value.groupSize === 'number' && Number.isFinite(value.groupSize) ? Math.max(1, Math.min(4, Math.round(value.groupSize))) : 1,
    highlightColor: Object.hasOwn(highlights, value.highlightColor ?? '') ? value.highlightColor! : defaults.highlightColor,
    darkPage: typeof value.darkPage === 'boolean' ? value.darkPage : defaults.darkPage,
  };
}

export function segmentText(text: string): Segment[] {
  const segments = [...new Intl.Segmenter('en', { granularity: 'word' }).segment(text)];
  const result: Segment[] = [];
  const words = segments.filter(s => s.isWordLike);
  for (let i = 0; i < words.length; i++) {
    const part = words[i];
    const next = words[i + 1];
    const trailing = text.slice(part.index + part.segment.length, next?.index ?? text.length);
    result.push({ text: part.segment, start: part.index, end: part.index + part.segment.length, punctuation: trailing.trim() });
  }
  return result;
}

const abbreviations = /^(?:mr|mrs|ms|dr|prof|sr|jr|st|vs|etc|eg|ie)$/i;
// Intl.Segmenter keeps "e.g", "U.S" and "a.m" whole; a lone capital is an initial ("J. Smith"), except "I".
const isAbbreviation = (text: string) => abbreviations.test(text) || /\p{L}\.\p{L}/u.test(text) || (/^\p{Lu}$/u.test(text) && text !== 'I');
// A cursor sweeps a word and the gap after it; letters + 1 approximates that span.
export function sweepSpan(text: string): number { return [...text].length + 1; }
// `span` scales the word's share of time. The cursor passes sweepSpan / the passage's
// mean, so it keeps an even speed while the passage still averages the chosen WPM.
export function durationFor(token: Segment, paragraphEnd: boolean, settings: Settings, span = 1): number {
  const base = 60000 / settings.wpm * span;
  if (!settings.natural) return base;
  let weight = 1;
  if (/[,;:]/.test(token.punctuation)) weight = 1.25;
  if (/[!?]/.test(token.punctuation) || (/[.…]/.test(token.punctuation) && !isAbbreviation(token.text))) weight = 1.5;
  if (paragraphEnd) weight = 1.8;
  return base * weight;
}

// Steffen's monotone slope where two sweeps meet (speeds s0, s1 over times h0, h1): a
// weighted mean of the two speeds, capped at twice the slower so the sweep never overshoots.
export function blendedSlope(s0: number, h0: number, s1: number, h1: number): number {
  if (s0 <= 0 || s1 <= 0) return 0;
  return Math.min(2 * s0, 2 * s1, (s0 * h1 + s1 * h0) / (h0 + h1));
}
// Cubic Hermite over one word's sweep. `into` and `out` are the end speeds relative to the
// word's average; blendedSlope keeps them within [0, 2], where the curve is monotonic.
export function sweepEase(progress: number, into: number, out: number): number {
  const t = Math.min(1, Math.max(0, progress));
  return t + (into - 1) * t * (1 - t) ** 2 - (out - 1) * t * t * (1 - t);
}

export function travelDuration(duration: number, newLine: boolean): number {
  // Match the reference's follow-along rhythm: ease into the word, then dwell.
  // A line return must not draw a diagonal trail through other words.
  return newLine ? 0 : Math.min(130, duration * .3);
}

export type Status = 'idle' | 'ready' | 'playing' | 'paused' | 'picking-start' | 'picking-end' | 'picking-area' | 'finished';
export type Snapshot = { status: Status; settings: Settings; index: number; start: number; end: number; count: number; word: string; message: string; title: string; pageIsDark: boolean };
export type Command = { type: 'snapshot' | 'play' | 'pause' | 'stop' | 'dispose' | 'pick-start' | 'pick-end' | 'pick-area' | 'step' | 'settings' | 'tour-start'; delta?: number; settings?: Partial<Settings> };

export function scrollDuration(distance: number): number { return Math.max(450, Math.min(1800, Math.abs(distance) * 1.8)); }
export function scrollEase(progress: number): number { return progress * progress * (3 - 2 * progress); }
export type Reply = { ok: true; snapshot: Snapshot } | { ok: false; error: string };

// Chrome lets no extension run on its own Web Store, and says so as "The extensions
// gallery cannot be scripted." Catch the store by address first, and reword Chrome's
// message if it arrives anyway.
export const webStoreMessage = 'WordGlide can’t run on the Chrome Web Store. Open an article on another website to use it.';
export function isWebStore(url: string): boolean {
  try {
    const { hostname, pathname } = new URL(url);
    return hostname === 'chromewebstore.google.com' || (hostname === 'chrome.google.com' && pathname.startsWith('/webstore'));
  } catch { return false; }
}
export function plainError(message: string): string {
  return /gallery cannot be scripted/i.test(message) ? webStoreMessage : message;
}

// When to ask for a rating: on the 3rd use, then 10 uses after each time it was put off, three times at most.
export type Rating = { uses: number; asked: number; askAt: number; done: boolean };
export function nextRating(value: Partial<Rating> = {}): { rating: Rating; due: boolean } {
  const count = (n: unknown, fallback: number) => typeof n === 'number' && Number.isFinite(n) ? n : fallback;
  const rating = { uses: count(value.uses, 0) + 1, asked: count(value.asked, 0), askAt: count(value.askAt, 3), done: value.done === true };
  return { rating, due: !rating.done && rating.asked < 3 && rating.uses >= rating.askAt };
}
