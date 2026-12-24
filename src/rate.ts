import { nextRating, type Rating } from './core.ts';

// Asks for a Web Store rating at a natural break, after WordGlide has proved useful a few
// times. Chrome tells an extension nothing about its reviews, so going to the review page
// is the last it can know: that counts as done, and so does "Don't ask again".
const READ = 50; // Words that make a visit count as a use.

export class RatePrompt {
  private element = document.createElement('aside');
  private words = 0;
  private due = false;

  constructor(shadow: ShadowRoot) {
    this.element.className = 'card rate'; this.element.hidden = true;
    this.element.setAttribute('aria-label', 'Rate WordGlide');
    this.element.innerHTML = '<strong>Is WordGlide helping you read?</strong><p role="status">An honest rating on the Chrome Web Store helps other readers find it.</p><button type="button" class="rate-now">Rate WordGlide ↗</button> <button type="button" class="rate-later">Not now</button> <button type="button" class="rate-never">Don’t ask again</button>';
    this.element.querySelector('.rate-now')!.addEventListener('click', () => { this.done(); void chrome.runtime.sendMessage({ type: 'open-review' }).catch(() => {}); });
    this.element.querySelector('.rate-later')!.addEventListener('click', () => this.hide());
    this.element.querySelector('.rate-never')!.addEventListener('click', () => this.done());
    shadow.append(this.element);
  }

  // Counts one use per page visit, once enough has been read.
  read(words: number) {
    const before = this.words; this.words += words;
    if (before < READ && this.words >= READ) void this.count().catch(() => {});
  }
  private async count() {
    const { rating } = await chrome.storage.local.get('rating') as { rating?: Partial<Rating> };
    const next = nextRating(rating);
    this.due = next.due;
    await chrome.storage.local.set({ rating: next.rating });
  }
  // Called when reading has stopped for a moment.
  offer() {
    if (!this.due) return;
    this.due = false; this.element.hidden = false;
    void this.save(rating => ({ ...rating, asked: (rating.asked ?? 0) + 1, askAt: (rating.uses ?? 0) + 10 }));
  }
  hide() { this.element.hidden = true; }
  private done() { this.hide(); void this.save(rating => ({ ...rating, done: true })); }
  private saving: Promise<unknown> = Promise.resolve();
  private save(change: (rating: Partial<Rating>) => Partial<Rating>) {
    this.saving = this.saving.then(async () => {
      const { rating } = await chrome.storage.local.get('rating') as { rating?: Partial<Rating> };
      await chrome.storage.local.set({ rating: change(rating ?? {}) });
    }).catch(() => {});
    return this.saving;
  }
}
