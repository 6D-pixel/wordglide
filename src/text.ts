import { segmentText, type Segment } from './core.ts';
export type Span = { node: Text; start: number; end: number };
export type Block = { element: HTMLElement; text: string; spans: Span[]; tokens: Token[] };
export type Token = Segment & { id: number; block: Block; range: Range; paragraphEnd: boolean };
const excluded = 'script,style,noscript,nav,[role="banner"],footer,aside,button,input,textarea,select,pre,table,svg,canvas,iframe,video,audio,object,[contenteditable]:not([contenteditable="false"]),[hidden],[aria-hidden="true"],[data-wordglide]';
const prose = 'p,h1,h2,h3,h4,h5,h6,li,blockquote,dd,dt,figcaption';

// The usual ways of keeping text for screen readers only: a 1px clipped box, or far off the page.
function screenReaderOnly(css: CSSStyleDeclaration): boolean {
  if (parseFloat(css.width) <= 1 && parseFloat(css.height) <= 1 && (css.overflowX !== 'visible' || css.clip !== 'auto' || css.clipPath !== 'none')) return true;
  return parseFloat(css.textIndent) <= -999 || (css.position === 'absolute' && (parseFloat(css.left) <= -999 || parseFloat(css.top) <= -9999));
}
export function readable(node: Element, root: Element): boolean {
  for (let current: Element | null = node; current; current = current.parentElement) {
    if (current.matches(excluded)) return false;
    const css = getComputedStyle(current);
    if (css.display === 'none' || css.visibility === 'hidden' || screenReaderOnly(css)) return false;
    if (current === root) break;
  }
  return true;
}

// Each element's readable text length, with link text counted low so menus lose to prose.
// One walk skips a hidden or excluded branch whole.
function textWeights(tables: boolean): Map<Element, number> {
  const weights = new Map<Element, number>();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, node => {
    if (!(node instanceof Element)) return NodeFilter.FILTER_ACCEPT;
    if (node.matches(excluded) && !(tables && node.matches('table'))) return NodeFilter.FILTER_REJECT;
    const css = getComputedStyle(node);
    return css.display === 'none' || css.visibility === 'hidden' ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
  });
  while (walker.nextNode()) {
    if (walker.currentNode instanceof Element) continue;
    const parent = walker.currentNode.parentElement!;
    const length = (walker.currentNode as Text).data.trim().length * (parent.closest('a') ? .4 : 1);
    if (length) for (let el: Element | null = parent; el; el = el.parentElement) weights.set(el, (weights.get(el) ?? 0) + length);
  }
  return weights;
}
// The smallest element that still holds nearly all the page's text.
function mainContainer(weights: Map<Element, number>, root: Element = document.body): HTMLElement {
  for (;;) {
    const total = weights.get(root) ?? 0;
    const next = [...root.children].find(child => child instanceof HTMLElement && (weights.get(child) ?? 0) >= total * .8);
    if (!total || !next || next.matches(prose)) return root as HTMLElement;
    root = next;
  }
}

export function detectRoot(): HTMLElement | null {
  // WordGlide's own PDF reader lays each PDF's text out in this layer.
  const pdf = document.getElementById('wordglide-pdf-text');
  if (pdf) return pdf;
  if (location.hostname === 'github.com') {
    const readme = document.querySelector<HTMLElement>('#readme .markdown-body, [aria-label="README"] .markdown-body, article.markdown-body');
    if (readme) return readme;
  }
  const candidates = [...document.querySelectorAll<HTMLElement>('article,main,[role="main"]')].filter(el => readable(el, document.documentElement));
  const score = (el: HTMLElement) => {
    const text = [...el.querySelectorAll<HTMLElement>(prose)].filter(p => readable(p, el)).reduce((n, p) => n + (p.textContent?.length ?? 0), 0);
    const links = [...el.querySelectorAll('a')].reduce((n, a) => n + (a.textContent?.length ?? 0), 0);
    return text - links * .6;
  };
  candidates.sort((a, b) => score(b) - score(a));
  if (!document.body) return null;
  const weights = textWeights(false), total = weights.get(document.body) ?? 0;
  // A semantic container wins unless it is only a small part of the page: a teaser card,
  // or one of many posts.
  const best = candidates[0];
  if (best && score(best) > 40 && (weights.get(best) ?? 0) >= total * .25) return best;
  // No usable markup: take the container that holds the page's text.
  if (total < 200) {
    // Older pages lay the whole article out in a table. Reading starts inside its cell.
    const layout = textWeights(true);
    if ((layout.get(document.body) ?? 0) > Math.max(40, total * 2)) {
      const cell = mainContainer(layout);
      if (!cell.matches('table') && cell.closest('table')) return cell;
      // Several tables share the page: read the one with the most text.
      const [table] = [...document.querySelectorAll('table')].filter(el => !el.parentElement!.closest('table')).sort((a, b) => (layout.get(b) ?? 0) - (layout.get(a) ?? 0));
      if (table && layout.get(table)) return mainContainer(layout, table);
    }
  }
  return total > 40 ? mainContainer(weights) : null;
}

export function indexRoot(root: HTMLElement): Token[] {
  const blocks: Block[] = [];
  let block: Block | undefined;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  while (walker.nextNode()) {
    if (walker.currentNode instanceof Element) {
      if (walker.currentNode.matches('br,hr')) block = undefined;
      continue;
    }
    const node = walker.currentNode as Text;
    const parent = node.parentElement;
    if (!parent || !node.data || !readable(parent, root)) { block = undefined; continue; }
    const element = (parent.closest(prose) ?? parent.closest('div,section,article,main') ?? root) as HTMLElement;
    if (!block || block.element !== element) {
      block = { element, text: '', spans: [], tokens: [] };
      blocks.push(block);
    }
    block.spans.push({ node, start: block.text.length, end: block.text.length + node.length });
    block.text += node.data;
  }
  const tokens: Token[] = [];
  for (const b of blocks) {
    const words = segmentText(b.text);
    for (const word of words) {
      const first = b.spans.find(s => s.end > word.start);
      const last = b.spans.find(s => s.end >= word.end && s.start < word.end);
      if (!first || !last) continue;
      const range = document.createRange();
      range.setStart(first.node, word.start - first.start);
      range.setEnd(last.node, word.end - last.start);
      const token = { ...word, id: tokens.length, block: b, range, paragraphEnd: word === words.at(-1) };
      tokens.push(token); b.tokens.push(token);
    }
  }
  return tokens;
}

export function rectangles(token: Token): DOMRect[] {
  return [...token.range.getClientRects()].filter(r => r.width > .2 && r.height > .2);
}

export function tokenAtPoint(tokens: Token[], x: number, y: number): Token | undefined {
  const doc = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };
  const caret = doc.caretPositionFromPoint?.(x, y);
  const range = !caret ? doc.caretRangeFromPoint?.(x, y) : null;
  const node = caret?.offsetNode ?? range?.startContainer;
  const offset = caret?.offset ?? range?.startOffset ?? 0;
  const near = tokens.filter(t => {
    try { return !!node && t.range.comparePoint(node, offset) === 0; } catch { return false; }
  });
  return near.find(t => rectangles(t).some(r => x >= r.left - 4 && x <= r.right + 4 && y >= r.top - 4 && y <= r.bottom + 4));
}
