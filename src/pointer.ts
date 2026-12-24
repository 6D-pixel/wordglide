// The opening gesture: a line runs from the browser toolbar, where WordGlide's icon sits,
// to the word reading starts from, then a label by that word says how to begin.
export const pointerCSS = `
  .pointer{position:fixed;inset:0;pointer-events:none}
  .pointer-line,.pointer-line svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
  .pointer-line path{fill:none;stroke:currentColor;stroke-width:3;stroke-linecap:round;stroke-dasharray:1 1}
  .pointer-head{position:absolute;left:0;top:0;width:14px;height:14px;border-radius:50%;background:currentColor;offset-rotate:0deg}
  .pointer-ring{position:absolute;left:0;top:0;border:2px solid currentColor;border-radius:7px}
  .pointer-label{position:absolute;left:0;top:0;width:max-content;max-width:calc(100vw - 24px);padding:7px 13px;border-radius:16px;background:#294e3e;box-shadow:0 4px 20px #0003;color:#fff;font:500 13px/1.5 var(--font);-webkit-font-smoothing:antialiased}
  .pointer-label kbd{padding:1px 7px;border-radius:5px;background:#fffdf5;color:#294e3e;font:600 12px/1.5 var(--font)}
`;
const START = 150, DRAW = 850, LAND = START + DRAW, HOLD = 1400;

export class StartPointer {
  private element = document.createElement('div');
  private get = <T extends Element>(selector: string) => this.element.querySelector<T>(selector)!;
  private animations: Animation[] = [];

  constructor(shadow: ShadowRoot) {
    this.element.className = 'pointer'; this.element.hidden = true;
    this.element.innerHTML = '<div class="pointer-line" aria-hidden="true"><svg><path pathLength="1"/></svg><i class="pointer-head"></i></div><div class="pointer-ring" aria-hidden="true"></div><div class="pointer-label" role="status"></div>';
    shadow.append(this.element);
  }

  isVisible() { return !this.element.hidden; }

  show(word: DOMRect, color: string, reducedMotion: boolean) {
    this.hide();
    this.element.hidden = false;
    this.get('.pointer-label').innerHTML = 'Press <kbd>Space</kbd> to start reading';
    this.place(word, color);
    this.get<HTMLElement>('.pointer-line').style.display = reducedMotion ? 'none' : '';
    if (reducedMotion) return;
    const run = (selector: string, frames: Keyframe[], options: KeyframeAnimationOptions) => {
      this.animations.push(this.get(selector).animate(frames, { fill: 'both', ...options }));
    };
    const draw = { delay: START, duration: DRAW, easing: 'cubic-bezier(.45,0,.2,1)' };
    run('.pointer-line path', [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], draw);
    run('.pointer-head', [{ offsetDistance: '0%' }, { offsetDistance: '100%' }], draw);
    run('.pointer-ring', [{ opacity: 0, scale: 1.5 }, { opacity: 1, scale: 1 }], { delay: LAND, duration: 300, easing: 'ease-out' });
    run('.pointer-label', [{ opacity: 0 }, { opacity: 1 }], { delay: LAND + 100, duration: 250 });
    // The line would cross the text being read, so it goes once it has made its point.
    run('.pointer-line', [{ opacity: 1 }, { opacity: 0 }], { delay: LAND + HOLD, duration: 500 });
  }

  // Follows the word when the page scrolls or reflows.
  place(word: DOMRect, color: string) {
    if (this.element.hidden) return;
    this.element.style.color = color;
    const width = document.documentElement.clientWidth, from = { x: Math.max(20, width - 90), y: -8 };
    const to = { x: Math.min(word.left + word.width / 2, width - 10), y: word.top - 8 };
    // Leaves the toolbar heading down and drops onto the word from above.
    const lift = Math.max(40, Math.min(140, Math.abs(from.x - to.x) * .2));
    const path = `M${from.x} ${from.y}C${from.x} ${from.y + lift} ${to.x} ${to.y - lift} ${to.x} ${to.y}`;
    this.get('path').setAttribute('d', path);
    this.get<HTMLElement>('.pointer-head').style.offsetPath = `path("${path}")`;
    const ring = this.get<HTMLElement>('.pointer-ring').style;
    ring.translate = `${word.left - 6}px ${word.top - 4}px`; ring.width = `${word.width + 12}px`; ring.height = `${word.height + 8}px`;
    // Below the word and its cursor, clear of the line; above when there is no room.
    const label = this.get<HTMLElement>('.pointer-label');
    const x = Math.max(12, Math.min(width - label.offsetWidth - 12, word.left - 6));
    const below = word.bottom + 44;
    const above = word.top - label.offsetHeight - 14, lowest = innerHeight - label.offsetHeight - 8;
    const y = Math.max(8, Math.min(lowest, below < lowest ? below : above));
    label.style.translate = `${x}px ${y}px`;
  }

  hide() {
    for (const animation of this.animations) animation.cancel();
    this.animations = []; this.element.hidden = true;
  }
}
