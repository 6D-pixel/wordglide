import css from '../styles.css';
import { defaults, sanitizeSettings, durationFor, sweepSpan, blendedSlope, sweepEase, travelDuration, scrollDuration, scrollEase, type Settings, type Status, type Command, type Snapshot, type Reply } from './core.ts';
import { detectRoot, indexRoot, rectangles, tokenAtPoint, readable, type Block, type Token } from './text.ts';
import { mountControls } from './ui.ts';
import { Guide, guideCSS } from './guide.ts';
import { DarkPage, isOwnAttribute } from './dark.ts';
import { PageTour } from './page-tour.ts';
import { RatePrompt } from './rate.ts';
import { StartPointer, pointerCSS } from './pointer.ts';

type Runtime = { build: string; dispose: () => void; reveal: () => void };
const context = globalThis as typeof globalThis & { __wordglide?: Runtime };
const existing = context.__wordglide;
if (existing?.build === __BUILD_ID__) existing.reveal();
else { existing?.dispose(); void initialize(); }

async function initialize() {
  const selection = window.getSelection();
  const selected = selection && !selection.isCollapsed && selection.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
  const abort = new AbortController();
  const on = (target: EventTarget, type: string, fn: EventListener, capture = false) => target.addEventListener(type, fn, { signal: abort.signal, capture });
  let settings: Settings = { ...defaults };
  let root: HTMLElement | null = null;
  let tokens: Token[] = [];
  let status: Status = 'idle';
  let index = 0, start = 0, end = 0;
  let activeEnd = 0;
  let endPicked = false; // Otherwise the end is wherever the page's text ends.
  let pointing = 0;
  let message = '';
  let disposed = false;
  let ready!: () => void;
  const initialized = new Promise<void>(resolve => { ready = resolve; });
  let raf = 0;
  let epoch = 0;
  let elapsed = 0, began = 0, wordDuration = 0, lastFrame = 0;
  let lineHold = 0;
  const rectCache = new Map<number, DOMRect[]>();
  let geometryDirty = true;
  let pickingPreview: Token | HTMLElement | undefined;
  let lastBroadcast = 0;
  let rebuildTimer = 0;
  let scrollTask: { scroller: HTMLElement; target: number; expected: number; from: number; began: number; lastFrame?: number; duration: number; done: () => void; epoch: number } | undefined;
  const geometryRecovery = new Set<Block>();
  let lastOwnedScroll: { scroller: HTMLElement; position: number; at: number } | undefined;
  let scrollAttempts = 0;
  let savedPosition: { x: number; y: number } | undefined;
  // Where avoidToolbar moved the collapsed handle; it outranks the saved spot until the controls open.
  let dodgedPosition: { x: number; y: number } | undefined;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  // Hash changes (scrollspy, in-page anchors) stay on the same article.
  const pageURL = () => location.href.split('#')[0];
  const originalURL = pageURL();

  // A DOM event also reaches an orphan from an older extension context.
  document.dispatchEvent(new Event('cursor-follow:dispose')); // Pre-WordGlide builds.
  document.dispatchEvent(new Event('wordglide:dispose'));
  const host = document.createElement('div');
  host.dataset.wordglide = '';
  host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;display:block;';
  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = `${css}
    :host{all:initial}
    .shell{position:fixed;right:20px;bottom:20px;display:flex;flex-direction:column;width:280px;max-width:calc(100vw - 24px);max-height:calc(100vh - 24px);overflow:hidden;pointer-events:auto;border:1px solid var(--border);border-radius:24px;background:var(--surface);box-shadow:0 12px 50px #102a2429;font:13px/1.4 var(--font);letter-spacing:normal;text-align:left;color:var(--label);color-scheme:light;-webkit-font-smoothing:antialiased}
    /* The panel scrolls, not the shell, so the title bar stays put. */
    .shell .panel{flex:1 1 auto;min-height:0;overflow:auto;padding:10px 12px 12px;scrollbar-width:thin}
    .chrome{position:relative;flex:none;display:flex;align-items:center;gap:6px;padding:7px 12px;border-bottom:1px solid var(--bar-edge);background:var(--bar)}
    .drag{flex:1;align-self:stretch;font-size:0;border-radius:8px;cursor:grab;touch-action:none}
    .drag:before{content:"";position:absolute;left:50%;top:calc(50% - 2.5px);width:36px;height:5px;margin-left:-18px;border-radius:3px;background:#7e8c73;opacity:.55}
    /* Minimise and close as macOS traffic lights: a 14px light in a 22px target, glyphs on hover.
       The glyphs are drawn, not typed: a font's − and × sit off the circle's centre. */
    .chrome button:not(.drag){position:relative;width:22px;height:22px;padding:4px;border-radius:50%;background-clip:content-box;background-origin:content-box;background-image:radial-gradient(circle closest-side,transparent calc(100% - 1px),rgba(0,0,0,.16) 100%);font-size:0}
    .chrome button:not(.drag):before,.chrome .close:after{content:"";position:absolute;left:7px;top:10px;width:8px;height:2px;border-radius:1px;background:currentColor;opacity:0;transition:opacity .15s}
    .chrome .close:before{transform:rotate(45deg)}.chrome .close:after{transform:rotate(-45deg)}
    /* Opaque glyph colours, so the ×'s crossing is not darker than its arms. */
    .chrome .collapse{background-color:#febc2e;color:#8f5b00}.chrome .close{background-color:#ff5f57;color:#8d1b14}
    .chrome:hover button:not(.drag):before,.chrome:hover .close:after,.chrome button:not(.drag):focus-visible:before,.chrome .close:focus-visible:after{opacity:1}
    .shell.collapsed{width:auto;overflow:visible;border:0;background:none;box-shadow:none}
    .collapsed .chrome,.collapsed .panel{display:none}
    .handle{display:none}.collapsed .handle{display:block}
    /* Translucent by opacity alone, not background blur. */
    .handle{width:40px;height:40px;border-radius:50%;background:#294e3e;color:#fffdf4;font-size:20px;font-weight:500;line-height:40px;box-shadow:0 5px 25px #19352b30;pointer-events:auto;opacity:.65;transition:opacity .15s,transform .15s}
    .handle:hover,.handle:focus-visible{opacity:1}.handle:active{transform:scale(.94)}
    ${guideCSS}
    ${pointerCSS}
    .preview{position:fixed;display:none;pointer-events:none;border:2px dashed #68875b;border-radius:5px;background:#78945315}
    .hint{position:fixed;left:50%;top:16px;transform:translateX(-50%);display:none;max-width:calc(100vw - 30px);padding:10px 18px;border-radius:18px;background:#294e3e;box-shadow:0 4px 20px #0002;color:#fff;font:500 13px/1.4 var(--font);text-align:center;-webkit-font-smoothing:antialiased;pointer-events:none}
  `;
  shadow.append(style);
  const dark = new DarkPage(host);
  const guide = new Guide(shadow, element => dark.color(element));
  const pointer = new StartPointer(shadow);
  const rate = new RatePrompt(shadow);
  const preview = document.createElement('div'); preview.className = 'preview';
  const hint = document.createElement('div'); hint.className = 'hint'; hint.setAttribute('role', 'status');
  const shell = document.createElement('section'); shell.className = 'shell'; shell.setAttribute('aria-label', 'WordGlide controls');
  shell.innerHTML = '<div class="chrome"><button class="drag" aria-label="Move reading controls">⠿</button><button class="collapse" aria-label="Collapse controls">−</button><button class="close" aria-label="Close reading guide">×</button></div><div class="panel"></div><button class="handle" aria-label="Expand reading controls"><span aria-hidden="true">↗</span></button>';
  shadow.append(preview, hint, shell);
  document.documentElement.append(host);
  const renderUI = mountControls(shell.querySelector('.panel')!, command => { try { dispatch(command); } catch (error) { message = String(error); publish(); } }, () => pause('Paused while you read the quick guide.'));
  const pageTour = new PageTour(shadow, () => { pause(); leavePicking(); setCollapsed(false); publish(); }, () => dispatch({ type: 'tour-start' }));

  function snapshot(): Snapshot {
    return { status, settings, index, start, end, count: tokens.length, word: tokens[index]?.text ?? '', message, title: root?.querySelector('h1,h2')?.textContent?.trim().slice(0, 100) ?? document.title, pageIsDark: dark.pageIsDark };
  }
  function publish(force = true) {
    if (disposed) return;
    const state = snapshot(); renderUI(state);
    if (status !== 'ready') pointer.hide();
    offerRating();
    shell.hidden = !settings.showControls && !pageTour.isActive();
    if (!shell.hidden) clampShell();
    const handle = shell.querySelector('.handle')!;
    handle.setAttribute('title', status === 'playing' ? 'Pause and open WordGlide controls' : 'Open WordGlide controls');
    if (force || performance.now() - lastBroadcast > 180) {
      lastBroadcast = performance.now();
      try { void chrome.runtime.sendMessage({ channel: 'wordglide-state', snapshot: state }).catch(() => { if (!chrome.runtime?.id) dispose(); }); } catch { dispose(); }
    }
  }
  // Ask only once reading has rested: changing a setting pauses and resumes in one go.
  let restTimer = 0;
  function offerRating() {
    clearTimeout(restTimer);
    if (status !== 'paused' && status !== 'finished') { rate.hide(); return; }
    restTimer = window.setTimeout(() => {
      if (!disposed && !document.hidden && settings.showControls && !pageTour.isActive() && !renderUI.isIntroOpen() && !document.querySelector(':modal')) rate.offer();
    }, 700);
  }
  function invalidate() {
    geometryDirty = true; rectCache.clear();
    if (status !== 'playing') drawStatic();
  }
  function rects(token: Token): DOMRect[] {
    if (!rectCache.has(token.id)) rectCache.set(token.id, rectangles(token));
    return rectCache.get(token.id)!;
  }
  function hideGuide() { guide.hide(); }
  function groupEnd() {
    let last = index;
    if (isCursor()) return last;
    const first = rects(tokens[index])[0];
    while (last < end && last - index + 1 < settings.groupSize) {
      const next = tokens[last + 1], box = rects(next)[0];
      if (next.block !== tokens[index].block || !first || !box || Math.abs(first.top - box.top) >= 4) break;
      last++;
    }
    return last;
  }
  function guideRects(last = groupEnd()) { return tokens.slice(index, last + 1).flatMap(rects); }
  function isCursor() { return settings.mode === 'cursor'; }
  let spanCache = { tokens, start: -1, end: -1, mean: 1 };
  function meanSpan() {
    if (spanCache.tokens !== tokens || spanCache.start !== start || spanCache.end !== end) {
      const last = Math.min(end, tokens.length - 1);
      let total = 0;
      for (let i = start; i <= last; i++) total += sweepSpan(tokens[i].text);
      spanCache = { tokens, start, end, mean: total / Math.max(1, last - start + 1) || 1 };
    }
    return spanCache.mean;
  }
  // A word's reading time, without any line hold. The cursor gives longer words more of it.
  function timeFor(token: Token) { return durationFor(token, token.paragraphEnd, settings, isCursor() ? sweepSpan(token.text) / meanSpan() : 1); }
  // One word's sweep: from its leading edge to the next word's (or to its own trailing
  // edge at a line end). A word wrapped across lines has none.
  function sweepSegment(i: number) {
    const list = rects(tokens[i]);
    if (!list.length || list.some(r => Math.abs(r.top - list[0].top) >= 4)) return undefined;
    const left = Math.min(...list.map(r => r.left)), right = Math.max(...list.map(r => r.right));
    const next = i < end ? rects(tokens[i + 1])[0] : undefined;
    const joined = !!next && Math.abs(next.top - list[0].top) < 4 && next.left >= right;
    const span = (joined ? next!.left : right) - left, time = timeFor(tokens[i]);
    return span > 0 && time > 0 ? { speed: span / time, time, joined } : undefined;
  }
  // A linear sweep changes speed abruptly where a short word meets a long one or a pause.
  // Blend the speed across each same-line boundary instead; every word still starts on time.
  function sweepProgress(progress: number) {
    const current = sweepSegment(index);
    if (!current) return progress;
    const before = index > start ? sweepSegment(index - 1) : undefined;
    const after = current.joined ? sweepSegment(index + 1) : undefined;
    const into = before?.joined ? blendedSlope(before.speed, before.time, current.speed, current.time) : current.speed;
    const out = after ? blendedSlope(current.speed, current.time, after.speed, after.time) : current.speed;
    return sweepEase(progress, into / current.speed, out / current.speed);
  }
  function sweepCursor(progress: number, animate = !reduced.matches) {
    guide.sweep(rects(tokens[index]), index < end ? rects(tokens[index + 1])[0] : undefined, reduced.matches ? 0 : sweepProgress(progress), animate);
  }
  function wordProgress(time: number) { return Math.max(0, time - lineHold) / Math.max(1, wordDuration - lineHold); }
  function drawStatic() {
    if (disposed || status.startsWith('picking') || !tokens[index]) return;
    guide.setSurface(tokens[index].block.element);
    if (isCursor()) sweepCursor(wordProgress(elapsed), false);
    else guide.move(guideRects());
    const word = pointer.isVisible() && rects(tokens[index])[0];
    if (word) pointer.place(word, guide.currentColor());
  }
  // Where reading starts when nothing was picked: the title, skipping a breadcrumb or label
  // above it; or, if the reader has scrolled past that, the next paragraph from the top of
  // the view (the last one, from below the text).
  function chooseOpening() {
    start = index = 0; end = Math.max(0, tokens.length - 1); endPicked = false;
    if (!tokens.length) return;
    const title = tokens.find(t => t.block.element.closest('h1'));
    if (title && title.id < Math.max(40, tokens.length * .1) && rects(title)[0]?.right > 0) start = index = title.id;
    const first = rects(tokens[start])[0];
    if (!first) return;
    const bounds = viewport(tokens[start]);
    if (first.bottom > bounds.top) return;
    let block = tokens[start].block, last = tokens[start];
    for (const token of tokens.slice(start)) {
      if (token.block === block) continue;
      block = token.block;
      const r = rects(token)[0];
      if (r) last = token;
      if (r && r.top >= bounds.top) break;
    }
    start = index = last.id;
  }
  // Draw the reader's eye to the start word. Only Space is left to press.
  async function pointToStart() {
    const token = tokens[index], run = ++pointing;
    if (!token || status !== 'ready') return;
    const r = rects(token)[0], bounds = viewport(token);
    if (r && settings.autoScroll && (r.top < bounds.top || r.bottom > bounds.bottom)) {
      const { scroller } = bounds, from = scroller.scrollTop;
      const wantedTop = from + r.top - bounds.top - (bounds.bottom - bounds.top) * .3;
      const distance = Math.max(0, Math.min(scroller.scrollHeight - scroller.clientHeight, wantedTop)) - from;
      const duration = reduced.matches ? 0 : scrollDuration(distance), began = performance.now();
      // Written frame by frame, like playback's own scrolling, so Space or the reader's
      // own scrolling can take over at any point.
      for (let progress = Math.abs(distance) < 1 ? 1 : 0; progress < 1;) {
        const now = await new Promise<number>(requestAnimationFrame);
        if (disposed || run !== pointing || status !== 'ready' || (progress && Math.abs(scroller.scrollTop - lastOwnedScroll!.position) > 3)) return;
        progress = duration ? Math.min(1, Math.max(.001, (now - began) / duration)) : 1;
        scroller.scrollTo({ top: from + distance * scrollEase(progress), behavior: 'instant' });
        lastOwnedScroll = { scroller, position: scroller.scrollTop, at: now };
      }
    }
    if (disposed || run !== pointing || status !== 'ready' || !tokens[index]) return;
    rectCache.clear();
    const list = rects(tokens[index]);
    if (!list.length) return;
    guide.setSurface(tokens[index].block.element);
    avoidToolbar(list);
    pointer.show(list[0], guide.currentColor(), reduced.matches);
  }
  // Judge the page by the text's own surface, sampled along it, not by its header.
  function applyDark() {
    const samples = [.25, .5, .75].flatMap(at => tokens[Math.floor(tokens.length * at)]?.block.element ?? []);
    dark.apply(settings.darkPage, samples.length ? samples : [root ?? document.body ?? document.documentElement]);
  }
  function chooseRoot(next: HTMLElement, useSelection = false) {
    pause(); root = next; tokens = indexRoot(next); geometryRecovery.clear(); rectCache.clear(); chooseOpening();
    if (useSelection && selected) {
      const inside = tokens.filter(t => t.range.compareBoundaryPoints(Range.END_TO_START, selected) < 0 && t.range.compareBoundaryPoints(Range.START_TO_END, selected) > 0);
      if (inside.length) { start = index = inside[0].id; end = inside.at(-1)!.id; endPicked = true; }
    }
    status = tokens.length ? 'ready' : 'idle';
    message = tokens.length ? 'The page is selected. Press Space to start, or Set start to pick another word.' : 'No readable prose here. Choose a different reading area.';
    elapsed = 0; applyDark(); invalidate(); observeRoot(); publish();
  }
  function pause(reason = '') {
    epoch++;
    if (status === 'playing') guide.freeze();
    // Never resume behind what the last frame drew.
    if (status === 'playing' && !scrollTask) elapsed += Math.max(0, Math.max(performance.now(), lastFrame) - began);
    cancelAnimationFrame(raf); scrollTask = undefined;
    if (!status.startsWith('picking') && tokens.length && status !== 'finished') status = 'paused';
    if (reason) message = reason;
    publish();
  }
  function scrollerFor(element: Element): HTMLElement {
    // Unless <html> has its own overflow, <body>'s belongs to the window.
    const page = getComputedStyle(document.documentElement), bodyIsWindow = page.overflowX === 'visible' && page.overflowY === 'visible';
    for (let p = element.parentElement; p && p !== document.documentElement; p = p.parentElement) {
      if (p === document.body && bodyIsWindow) break;
      if (/(auto|scroll)/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight + 2) return p;
    }
    return document.scrollingElement as HTMLElement;
  }
  function viewport(token: Token) {
    const scroller = scrollerFor(token.block.element);
    const box = scroller === document.scrollingElement ? { top: 0, bottom: innerHeight, left: 0, right: innerWidth } : scroller.getBoundingClientRect();
    let top = Math.max(0, box.top), bottom = Math.min(innerHeight, box.bottom);
    const r = rects(token)[0];
    const x = Math.max(1, Math.min(innerWidth - 1, r ? r.left + r.width / 2 : innerWidth / 2));
    for (const edge of ['top', 'bottom'] as const) {
      const y = edge === 'top' ? top + 1 : bottom - 1;
      for (const el of document.elementsFromPoint(x, y)) {
        if (el === host) continue;
        const pos = getComputedStyle(el).position;
        if (pos !== 'fixed' && pos !== 'sticky') continue;
        const bounds = el.getBoundingClientRect();
        if (bounds.height > (bottom - top) * .4) continue;
        if (edge === 'top') top = Math.max(top, bounds.bottom);
        else bottom = Math.min(bottom, bounds.top);
      }
    }
    return { scroller, top: top + 12, bottom: bottom - 14 };
  }
  function avoidToolbar(list: DOMRect[]) {
    if (!list.length) return;
    const bounds = shell.getBoundingClientRect();
    if (list.some(r => r.right >= bounds.left && r.left <= bounds.right && r.bottom >= bounds.top && r.top <= bounds.bottom)) {
      setCollapsed(true);
      const r = list[0];
      const box = shell.getBoundingClientRect();
      dodgedPosition = { x: r.left > innerWidth / 2 ? 12 : innerWidth - box.width - 12, y: innerHeight - box.height - 12 };
      clampShell();
    }
  }
  function scrollToToken(token: Token, done: () => void): boolean {
    let list = rects(token);
    if (!list.length && settings.autoScroll && !geometryRecovery.has(token.block)) {
      geometryRecovery.add(token.block);
      // Bringing the block near the viewport lets content-visibility render lazily.
      const blockRect = token.block.element.getBoundingClientRect();
      if (blockRect.height > 0) list = [blockRect];
    }
    if (!list.length) { pause('This word is not rendered yet. Scroll it into view, then resume.'); return true; }
    const bounds = viewport(token); const r = list[0];
    const height = bounds.bottom - bounds.top;
    if (r.top >= bounds.top && r.bottom <= bounds.top + height * .75) { scrollAttempts = 0; return false; }
    if (!settings.autoScroll) { pause('The next word is outside the reading area. Scroll to it, then resume.'); return true; }
    const delta = r.top - (bounds.top + height * .55);
    const from = bounds.scroller.scrollTop;
    const target = Math.max(0, Math.min(bounds.scroller.scrollHeight - bounds.scroller.clientHeight, from + delta));
    if (Math.abs(target - from) < 1) {
      if (r.top < bounds.top || r.bottom > bounds.bottom) { pause('This word is obscured. Adjust the page, then resume.'); return true; }
      return false;
    }
    if (scrollAttempts >= 2) { pause('The page is preventing scrolling. Move to the word manually, then resume.'); return true; }
    scrollAttempts++;
    scrollTask = { scroller: bounds.scroller, target, from, expected: from, began: performance.now(), duration: reduced.matches ? 0 : scrollDuration(target - from), done, epoch };
    raf = requestAnimationFrame(animateScroll); return true;
  }
  function animateScroll(now: number) {
    const task = scrollTask;
    if (!task || task.epoch !== epoch || status !== 'playing') return;
    // Start on the first rendered frame; a delayed callback must not skip the
    // gentle acceleration. Freeze time across long main-thread stalls too.
    if (task.lastFrame === undefined) task.began = now;
    else if (now - task.lastFrame > 100) task.began += now - task.lastFrame;
    task.lastFrame = now;
    const progress = task.duration ? Math.min(1, (now - task.began) / task.duration) : 1;
    const eased = scrollEase(progress);
    task.expected = task.from + (task.target - task.from) * eased;
    // Instant writes give us an exact owned trajectory that manual deltas can interrupt.
    task.scroller.scrollTo({ top: task.expected, behavior: 'instant' });
    task.expected = task.scroller.scrollTop;
    lastOwnedScroll = { scroller: task.scroller, position: task.expected, at: now };
    rectCache.clear(); geometryDirty = true; drawStatic();
    if (progress < 1) raf = requestAnimationFrame(animateScroll);
    else { scrollTask = undefined; elapsed = 0; task.done(); }
  }
  function beginWord(at = performance.now()) {
    if (disposed || status !== 'playing') return;
    if (!tokens[index]?.range.startContainer.isConnected) { pause('The passage changed. Choose your start word again.'); return; }
    // Text the browser is not drawing (an unused slot, a collapsed part) has nowhere to point at.
    // A block outside the view may only be waiting to be scrolled to.
    while (!rects(tokens[index]).length) {
      const box = tokens[index].block.element.getBoundingClientRect();
      if (box.height > 0 && (box.bottom <= 0 || box.top >= innerHeight)) break;
      if (index >= end) { finish(); return; }
      index++; elapsed = 0;
    }
    const token = tokens[index];
    began = at; // A pause before timing starts must not bill the previous word.
    if (scrollToToken(token, () => beginWord())) return;
    rectCache.clear(); geometryDirty = false;
    activeEnd = groupEnd();
    const list = guideRects(activeEnd);
    if (!list.length) { pause('This word has no visible position. Scroll it into view and resume.'); return; }
    guide.setSurface(token.block.element);
    avoidToolbar(list);
    const previousLine = index > start ? rects(tokens[index - 1]).at(-1) : undefined;
    lineHold = previousLine && Math.abs(previousLine.top - list[0].top) >= 4 ? 120 : 0;
    wordDuration = lineHold + tokens.slice(index, activeEnd + 1).reduce((total, t) => total + timeFor(t), 0);
    // Measuring above takes time; the word still starts when the previous one ended.
    began = at; lastFrame = began;
    if (isCursor()) sweepCursor(wordProgress(elapsed));
    else guide.move(list, reduced.matches ? 0 : Math.min(travelDuration(wordDuration, false), Math.max(0, wordDuration - elapsed)));
    publish(false); raf = requestAnimationFrame(frame);
  }
  function finish() { index = end; status = 'finished'; elapsed = 0; message = 'Passage complete. Take a breath, or read it again.'; publish(); }
  function frame(now: number) {
    if (status !== 'playing' || disposed) return;
    if (!chrome.runtime?.id) { dispose(); return; }
    if (document.hidden) { pause('Paused while this tab is hidden.'); return; }
    if (pageURL() !== originalURL || !root?.isConnected) { dispose(); return; }
    if (document.fullscreenElement || document.querySelector(':modal')) { pause('Paused while fullscreen or a dialog is open.'); return; }
    // A frame that began before beginWord ran carries an earlier timestamp; time never runs backwards.
    now = Math.max(now, lastFrame);
    // After a blocked main thread, preserve the unseen portion instead of catching up.
    if (now - lastFrame > 100) began += now - lastFrame;
    lastFrame = now;
    const needsLayout = geometryDirty;
    if (geometryDirty) { rectCache.clear(); geometryDirty = false; }
    const list = guideRects(activeEnd);
    if (!list.length) { pause('The current word is not visible. Scroll to it and resume.'); return; }
    if (needsLayout) guide.setSurface(tokens[index].block.element);
    if (isCursor()) sweepCursor(wordProgress(elapsed + now - began));
    else if (needsLayout) guide.move(list);
    if (elapsed + now - began >= wordDuration) {
      rate.read(activeEnd - index + 1);
      if (activeEnd >= end) { finish(); return; }
      // Carry the part of a frame that ran past this word, or every word runs long.
      const overshoot = Math.min(50, elapsed + now - began - wordDuration);
      index = activeEnd + 1; elapsed = overshoot; scrollAttempts = 0; beginWord(now);
    } else raf = requestAnimationFrame(frame);
  }
  function play() {
    leavePicking();
    if (!tokens.length) {
      const candidate = detectRoot();
      if (candidate) chooseRoot(candidate, true);
      if (!tokens.length) { pick('picking-area'); return; }
    }
    if (status === 'playing') return;
    if (status === 'finished') { index = start; elapsed = 0; }
    if (document.hidden) { pause('Return to this tab to resume.'); return; }
    status = 'playing'; message = settings.natural ? 'Following your pace, with a breath at punctuation.' : 'Steady pace, without punctuation pauses. Scrolling can add a short pause.';
    setCollapsed(true); epoch++; scrollAttempts = 0; publish(); beginWord();
  }
  function leavePicking() { preview.style.display = 'none'; hint.style.display = 'none'; pickingPreview = undefined; if (status.startsWith('picking')) status = tokens.length ? 'ready' : 'idle'; }
  function pick(next: Status) {
    pause(); status = next; hideGuide(); setCollapsed(true);
    message = next === 'picking-area' ? 'Hover over an article area and click to choose it. Esc cancels.' : next === 'picking-start' ? 'Click the word to start from. Esc cancels.' : 'Click the last word to read. Esc cancels.';
    hint.textContent = message; hint.style.display = 'block'; publish();
  }
  function dispatch(command: Command): Snapshot {
    switch (command.type) {
      case 'snapshot': break;
      case 'tour-start':
        renderUI.closeIntro(); pageTour.start();
        dispatch({ type: 'pick-start' });
        break;
      case 'play': play(); break;
      case 'pause': pause('Paused. Resume whenever you are ready.'); break;
      case 'stop': pause(); leavePicking(); index = start; elapsed = 0; status = tokens.length ? 'ready' : 'idle'; message = 'Back at the beginning of your passage.'; drawStatic(); break;
      case 'pick-start': if (!root) { const found = detectRoot(); if (found) chooseRoot(found); } pick(tokens.length ? 'picking-start' : 'picking-area'); break;
      case 'pick-end': if (!tokens.length) { message = 'Choose a start word first.'; } else pick('picking-end'); break;
      case 'pick-area': pick('picking-area'); break;
      case 'step': pause(); leavePicking(); index = Math.max(start, Math.min(end, index + Math.sign(command.delta ?? 1))); elapsed = 0; drawStatic(); break;
      case 'settings': {
        const previous = settings;
        const playing = status === 'playing';
        if (playing) pause();
        settings = sanitizeSettings({ ...settings, ...command.settings });
        saveSettings(command.settings);
        guide.configure(settings);
        if (settings.darkPage !== previous.darkPage) applyDark();
        if (settings.mode !== previous.mode || settings.groupSize !== previous.groupSize) elapsed = 0;
        if (playing) play(); else drawStatic();
        if (settings.wpm !== previous.wpm) pageTour.advance('speed');
        break;
      }
      case 'dispose': dispose(); break;
    }
    publish(); return snapshot();
  }
  // Save only what changed: another tab may have saved other settings since this one started.
  let saving: Promise<unknown> = Promise.resolve();
  function saveSettings(change: Partial<Settings> = {}) {
    saving = saving.then(async () => {
      const stored = await chrome.storage.local.get('settings') as { settings?: Partial<Settings> };
      await chrome.storage.local.set({ settings: sanitizeSettings({ ...stored.settings, ...change }) });
    }).catch(() => {});
  }
  function setCollapsed(value: boolean) { if (!value) dodgedPosition = undefined; shell.classList.toggle('collapsed', value); clampShell(); }
  function clampShell() {
    const position = dodgedPosition ?? savedPosition;
    if (!position) { for (const side of ['left', 'top', 'right', 'bottom'] as const) shell.style[side] = ''; return; }
    const r = shell.getBoundingClientRect();
    shell.style.left = `${Math.max(12, Math.min(innerWidth - r.width - 12, position.x))}px`;
    shell.style.top = `${Math.max(12, Math.min(innerHeight - r.height - 12, position.y))}px`;
    shell.style.right = 'auto'; shell.style.bottom = 'auto';
  }
  const listener = (msg: { channel?: string; command?: Command }, _sender: chrome.runtime.MessageSender, respond: (reply: Reply) => void) => {
    if (msg?.channel !== 'wordglide' || !msg.command) return;
    void initialized.then(() => {
      try { respond({ ok: true, snapshot: dispatch(msg.command!) }); } catch (error) { respond({ ok: false, error: error instanceof Error ? error.message : String(error) }); }
    });
    return true;
  };
  function dispose() {
    if (disposed) return;
    disposed = true; epoch++; cancelAnimationFrame(raf); clearTimeout(rebuildTimer); clearTimeout(restTimer); abort.abort();
    observer.disconnect(); navigationObserver.disconnect(); resizeObserver.disconnect(); themeObserver.disconnect();
    renderUI.dispose();
    guide.hide(); pointer.hide(); clearTimeout(themeTimer); dark.dispose();
    try { chrome.runtime.onMessage.removeListener(listener); } catch { /* An extension update may have invalidated this context. */ }
    host.remove();
    if (context.__wordglide?.build === __BUILD_ID__) delete context.__wordglide;
  }
  const observer = new MutationObserver(records => {
    if (!root) return;
    invalidate();
    if (!records.some(r => r.type === 'characterData' || r.type === 'childList')) return;
    clearTimeout(rebuildTimer);
    if (status === 'playing') pause('The passage changed. Checking your position…');
    rebuildTimer = window.setTimeout(() => {
      if (!root?.isConnected) { dispose(); return; }
      const fresh = indexRoot(root);
      const find = (t?: Token) => t && fresh.find(n => n.text === t.text && n.range.startContainer === t.range.startContainer && n.range.startOffset === t.range.startOffset && n.range.endContainer === t.range.endContainer && n.range.endOffset === t.range.endOffset);
      const [first, now, last] = [tokens[start], tokens[index], tokens[end]].map(find);
      tokens = fresh; rectCache.clear(); geometryRecovery.clear();
      // Picking and a finished passage outlive a rebuild; only the positions move.
      const picking = status.startsWith('picking');
      if (now) {
        index = now.id; start = Math.min(index, first?.id ?? index);
        endPicked &&= !!last;
        end = endPicked ? Math.max(index, last!.id) : tokens.length - 1;
        // More of the article arrived after its last word was read.
        if (status === 'finished' && index < end) { index++; status = 'paused'; }
        if (status === 'paused') message = 'Page updated. Your place is saved; press Resume.';
      } else {
        chooseOpening();
        if (!picking) { status = tokens.length ? 'ready' : 'idle'; message = tokens.length ? 'The passage changed. Press Space to start, or Set start to pick another word.' : 'No readable prose here. Choose a different reading area.'; }
      }
      elapsed = 0; drawStatic(); publish();
    }, 180);
  });
  // The page may have switched its own theme. Settle first: some pages touch these attributes on every scroll.
  let themeTimer = 0;
  function themeChanged(records?: MutationRecord[] | Event) {
    if (Array.isArray(records) && records.every(r => isOwnAttribute(r.attributeName))) return;
    invalidate(); clearTimeout(themeTimer);
    themeTimer = window.setTimeout(() => { if (!disposed) { applyDark(); invalidate(); publish(); } }, 200);
  }
  const resizeObserver = new ResizeObserver(invalidate);
  const themeObserver = new MutationObserver(themeChanged);
  const navigationObserver = new MutationObserver(() => {
    if (pageURL() !== originalURL || (root && !root.isConnected)) dispose();
  });
  navigationObserver.observe(document.documentElement, { childList: true, subtree: true });
  function observeRoot() {
    observer.disconnect(); resizeObserver.disconnect(); themeObserver.disconnect();
    if (root) { observer.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'open'] }); resizeObserver.observe(root); }
    // Sites name their theme attribute as they like, so watch them all.
    for (let el: HTMLElement | null = root; el; el = el.parentElement) themeObserver.observe(el, { attributes: true });
  }
  on(document, 'wordglide:dispose', dispose);
  // The page can reach into an open shadow root. Its scripted clicks are not the reader's.
  for (const el of shadow.children) on(el, 'click', event => { if (!event.isTrusted) { event.preventDefault(); event.stopImmediatePropagation(); } }, true);
  on(shell.querySelector('.collapse')!, 'click', () => setCollapsed(true));
  let draggedHandle = false;
  on(shell.querySelector('.handle')!, 'click', () => { if (draggedHandle) { draggedHandle = false; return; } if (status === 'playing') pause('Paused while you adjust your controls.'); setCollapsed(false); });
  on(shell.querySelector('.close')!, 'click', dispose);
  for (const drag of shell.querySelectorAll<HTMLButtonElement>('.drag,.handle')) {
    let dragging: { x: number; y: number; left: number; top: number; moved: boolean } | undefined;
    on(drag, 'pointerdown', event => {
      const e = event as PointerEvent; if (e.button !== 0) return;
      const r = shell.getBoundingClientRect(); draggedHandle = false;
      dragging = { x: e.clientX, y: e.clientY, left: r.left, top: r.top, moved: false }; drag.setPointerCapture(e.pointerId); e.preventDefault();
    });
    on(drag, 'pointermove', event => {
      if (!dragging) return;
      const e = event as PointerEvent, dx = e.clientX - dragging.x, dy = e.clientY - dragging.y;
      if (!dragging.moved && Math.hypot(dx, dy) < 4) return;
      dragging.moved = true; dodgedPosition = undefined; savedPosition = { x: dragging.left + dx, y: dragging.top + dy }; clampShell();
    });
    const release = (event: Event) => {
      if (dragging?.moved) { draggedHandle = event.type === 'pointerup' && drag.classList.contains('handle'); void chrome.storage.local.set({ toolbarPosition: savedPosition }).catch(() => {}); }
      else draggedHandle = false;
      dragging = undefined;
    };
    on(drag, 'pointerup', release); on(drag, 'pointercancel', release);
  }
  on(document, 'pointermove', event => {
    if (!status.startsWith('picking')) return;
    const e = event as PointerEvent; if (e.composedPath().includes(host)) return;
    if (status === 'picking-area') {
      const target = (e.target as Element).closest<HTMLElement>('article,main,section,div,p,li');
      pickingPreview = target && readable(target, document.documentElement) ? target : undefined;
    } else pickingPreview = tokenAtPoint(tokens, e.clientX, e.clientY);
    const r = pickingPreview instanceof HTMLElement ? pickingPreview.getBoundingClientRect() : pickingPreview ? rectangles(pickingPreview)[0] : undefined;
    preview.style.display = r ? 'block' : 'none';
    if (r) preview.style.cssText = `display:block;left:${r.left - 2}px;top:${r.top - 2}px;width:${r.width + 4}px;height:${r.height + 4}px`;
  }, true);
  on(document, 'click', event => {
    if ((event as MouseEvent).composedPath().includes(host)) return;
    if (status.startsWith('picking')) {
      event.preventDefault(); event.stopImmediatePropagation();
      const e = event as MouseEvent;
      if (status === 'picking-area') {
        const target = (e.target as Element).closest<HTMLElement>('article,main,section,div,p,li');
        if (!target || !readable(target, document.documentElement)) return;
        if (!indexRoot(target).length) { hint.textContent = 'No readable prose there. Choose a different area.'; return; }
        leavePicking(); chooseRoot(target); pick('picking-start');
      } else {
        const token = tokenAtPoint(tokens, e.clientX, e.clientY);
        if (!token) return;
        if (status === 'picking-end' && token.id < start) { hint.textContent = 'Choose an end word after your start word.'; return; }
        if (status === 'picking-start') { start = index = token.id; if (end < start) { end = tokens.length - 1; endPicked = false; } }
        else { end = token.id; endPicked = true; index = start; }
        elapsed = 0; leavePicking(); status = 'ready'; message = 'Passage selected. Press Play when you are ready.'; setCollapsed(false); drawStatic(); publish();
        pageTour.advance('selected');
      }
    } else if (status === 'playing') pause('Paused while you interact with the page.');
    else pointer.hide();
  }, true);
  const manual = (event: Event) => { if (status === 'playing' && !event.composedPath().includes(host)) pause('Paused because you moved the page.'); };
  on(document, 'wheel', manual, true); on(document, 'touchstart', manual, true);
  on(document, 'pointerdown', event => {
    if (status === 'playing' && !event.composedPath().includes(host)) manual(event);
  }, true);
  on(document, 'scroll', event => {
    rectCache.clear(); geometryDirty = true;
    const scroller = event.target === document ? document.scrollingElement : event.target;
    if (!(scroller instanceof HTMLElement) || scroller === host || host.contains(scroller)) return;
    const own = scrollTask?.scroller === scroller && Math.abs(scroller.scrollTop - scrollTask.expected) < 3;
    const recent = lastOwnedScroll?.scroller === scroller && performance.now() - lastOwnedScroll.at < 100 && Math.abs(scroller.scrollTop - lastOwnedScroll.position) < 3;
    if (status === 'playing' && !own && !recent) pause('Paused because the page moved.');
    if (status !== 'playing') drawStatic();
  }, true);
  // Whether the keyboard, not the mouse, put the focus where it is. (:focus-visible also matches after some clicks.)
  let tabbed = false;
  on(document, 'pointerdown', () => { tabbed = false; }, true);
  on(document, 'keydown', event => {
    const e = event as KeyboardEvent;
    if (e.key === 'Tab') tabbed = true;
    const target = e.composedPath()[0] as Element;
    if (renderUI.isIntroOpen()) return;
    // In WordGlide's own controls, Space presses what the keyboard has focused. After a mouse
    // click, or in the speed field, where a space means nothing, it still plays.
    const own = target instanceof HTMLElement && e.composedPath().includes(host);
    if (own && e.code === 'Space') {
      if (target.matches('input[type=number]')) target.blur();
      else if (target.matches('button,input,select') && tabbed) return;
    } else if (target instanceof Element && target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"])')) return;
    // Leave the page's own controls their Space key. Links don't use Space, so they keep the shortcut.
    const pageControl = target instanceof Element && !e.composedPath().includes(host) && target.closest('button,summary,video,audio,[role="button"],[role="checkbox"],[role="switch"],[role="tab"],[role="menuitem"],[role="textbox"]');
    if (e.key === 'Escape') {
      if (status !== 'playing' && !status.startsWith('picking')) return; e.preventDefault(); pause(); leavePicking(); message = 'Paused. Press Space to resume.'; pageTour.advance('escape'); publish(); }
    else if (e.code === 'Space' && !e.altKey && !e.ctrlKey && !e.metaKey && !pageControl) { e.preventDefault(); if (e.repeat) return; if (status === 'playing') { pause('Paused. Press Space to resume.'); pageTour.advance('space-pause'); } else { play(); if (snapshot().status === 'playing') pageTour.advance('space-play'); } }
    else if (e.altKey && ['ArrowLeft', 'ArrowRight'].includes(e.key)) { e.preventDefault(); dispatch({ type: 'step', delta: e.key === 'ArrowLeft' ? -1 : 1 }); }
    else if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End'].includes(e.key)) manual(e);
  }, true);
  on(document, 'visibilitychange', () => { if (document.hidden && status === 'playing') pause('Paused while this tab is hidden.'); });
  on(window, 'resize', () => { invalidate(); clampShell(); });
  on(matchMedia('(prefers-color-scheme: dark)'), 'change', themeChanged);
  on(window, 'popstate', () => { if (pageURL() !== originalURL) dispose(); }); on(window, 'pagehide', dispose);
  on(document, 'transitionend', event => { if ((event as TransitionEvent).propertyName === 'background-color' && root && (event.target as Node).contains(root)) themeChanged(); }, true);
  on(document, 'load', invalidate, true);
  on(document.fonts, 'loadingdone', invalidate);
  if (window.visualViewport) { on(window.visualViewport, 'resize', invalidate); on(window.visualViewport, 'scroll', invalidate); }
  context.__wordglide = { build: __BUILD_ID__, dispose, reveal: () => { setCollapsed(false); publish(); void pointToStart(); } };
  chrome.runtime.onMessage.addListener(listener);
  try {
    const stored = await chrome.storage.local.get(['settings', 'toolbarPosition']) as { settings?: Partial<Settings>; toolbarPosition?: { x: number; y: number } };
    if (disposed) return;
    settings = sanitizeSettings(stored.settings);
    guide.configure(settings);
    if (Number.isFinite(stored.toolbarPosition?.x) && Number.isFinite(stored.toolbarPosition?.y)) savedPosition = stored.toolbarPosition;
  } catch { /* Defaults remain available if storage is unavailable. */ }
  const detected = detectRoot();
  if (detected) chooseRoot(detected, true);
  else { message = 'No text found on this page. Use Area to point at it yourself.'; applyDark(); publish(); }
  clampShell();
  // Space should reach the reader, not a search box the page focused on load.
  if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) document.activeElement.blur();
  window.focus();
  void pointToStart();
  ready();
}
