import { surfaceColor, isDarkSurface } from './theme.ts';

const ATTRIBUTE = 'data-wordglide-dark';
// Pictures and embeds are inverted a second time, which restores them. SVG images are
// left out: they are mostly formulas, icons and diagrams drawn in black on nothing.
// The browser draws fullscreen, dialog and popover content outside the root's filter.
const media = ':is(img:not([src*=".svg" i],[src*="/svg/"],[src^="data:image/svg"]),video,canvas,iframe,embed,object,[style*="url("]:empty):not(:fullscreen,:is(:fullscreen,:modal,:popover-open) *)';
const pageCSS = `@media screen{
  html[${ATTRIBUTE}]{background-color:var(--wordglide-paper)!important;filter:invert(.92) hue-rotate(180deg)!important;transition:none!important;scrollbar-color:#666 #1c1c1c!important}
  html[${ATTRIBUTE}] ${media}{filter:invert(1) hue-rotate(180deg)!important}
}`;

// Turns a light page dark by inverting its lightness and keeping its hues. WordGlide's
// own layer moves to the browser's top layer, which the page's filter does not reach.
export class DarkPage {
  private html = document.documentElement;
  private style = document.createElement('style');
  // The PDF reader (reader.html) styles this attribute itself.
  private reader = !!document.getElementById('wordglide-pdf-text');
  pageIsDark = false; // By its own design, without WordGlide.

  constructor(private host: HTMLElement) { this.style.textContent = pageCSS; }

  isOn() { return this.html.hasAttribute(ATTRIBUTE); }

  // `samples` are elements of the text; most of them decide what the page is.
  apply(wanted: boolean, samples: Element[]) {
    this.clear();
    const dark = samples.filter(el => isDarkSurface(el)).length;
    this.pageIsDark = dark * 2 > samples.length;
    const on = wanted && !this.pageIsDark;
    if (on) {
      if (!this.reader) {
        // The filter needs a painted background behind it, even where the page left the default white.
        const painted = [this.html, document.body].map(el => getComputedStyle(el).backgroundColor).find(color => !/^(transparent|.*[,/]\s*0\))$/.test(color));
        this.html.style.setProperty('--wordglide-paper', painted ?? '#fff');
        document.head.append(this.style);
      }
      this.html.setAttribute(ATTRIBUTE, '');
      this.host.popover = 'manual';
      if (!this.host.matches(':popover-open')) this.host.showPopover();
    } else this.lower();
  }
  color(element: Element) { return surfaceColor(element, this.isOn()); }

  private clear() {
    this.html.removeAttribute(ATTRIBUTE); this.html.style.removeProperty('--wordglide-paper'); this.style.remove();
    if (!this.html.getAttribute('style')) this.html.removeAttribute('style');
  }
  private lower() {
    if (this.host.matches(':popover-open')) this.host.hidePopover();
    this.host.popover = null;
  }
  dispose() { this.clear(); this.lower(); }
}
