import { highlights, palette, type Command, type Snapshot } from './core.ts';
import { cursorIcon } from './guide.ts';
import { mountWalkthrough, walkthroughHTML } from './walkthrough.ts';

export const controlsHTML = `
  <div class="brand"><span class="logo" aria-hidden="true">↗</span><strong>WordGlide</strong><button class="help" aria-label="How to use WordGlide" title="How to use WordGlide">?</button></div>
  <section class="welcome" aria-label="Welcome to WordGlide" hidden>
    ${walkthroughHTML}
  </section>
  <div class="reader-controls">
  <div class="reading"><span class="status">READY</span><p class="message" role="status" hidden></p></div>
  <div class="progress-track"><div class="progress-fill"></div></div>
  <div class="progress-meta"><span class="position">No passage selected</span><span class="word"></span></div>
  <div class="transport"><button class="primary" data-command="play">▶ <span>Start reading</span></button><button class="secondary stop" data-command="stop" title="Stop and return to start" aria-label="Stop and return to start">■</button></div>
  <div class="speed"><button data-speed="-10" aria-label="Slower"><svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true"><path d="M1 6h10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></button><label><input aria-label="Words per minute" type="number" min="60" max="1000" step="10" value="250"><span>WPM</span></label><button data-speed="10" aria-label="Faster"><svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true"><path d="M1 6h10M6 1v10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></button></div>
  <input class="range" aria-label="Reading speed slider" type="range" min="60" max="1000" step="10" value="250">
  <div class="modes" role="group" aria-label="Reading guide style"><button data-mode="cursor"><span>↗</span>Cursor</button><button data-mode="highlight"><span>▰</span>Highlight</button><button data-mode="outline"><span>▱</span>Outline</button></div>
  <div class="appearance">
    <div class="colors" role="group" aria-label="Guide color"><button class="auto-color" data-color="auto" aria-label="Automatic page color" title="Auto: adapts to light or dark article backgrounds">Auto</button>${Object.entries(palette).map(([name, color]) => `<button data-color="${name}" aria-label="${name}" title="${name}" style="--swatch:${color}"></button>`).join('')}</div>
    <div class="cursor-options"><div class="shapes" role="group" aria-label="Cursor shape"><button data-shape="hand">${cursorIcon('hand')}<span>Hand</span></button><button data-shape="dot">${cursorIcon('dot')}<span>Dot</span></button><button data-shape="arrow">${cursorIcon('arrow')}<span>Arrow</span></button></div>
    <label class="appearance-row">Size <output class="size-value">24 px</output><input type="range" aria-label="Cursor size" data-appearance="cursorSize" min="12" max="40" step="1" value="24"></label></div>
    <label class="appearance-row thickness-row">Stroke <output class="thickness-value">2</output><input type="range" aria-label="Stroke thickness" data-appearance="thickness" min="1" max="4" step="0.5" value="2"></label>
  </div>
  <div class="colors highlight-colors" role="group" aria-label="Highlight color" hidden>${Object.entries(highlights).map(([name, color]) => `<button data-highlight="${name}" aria-label="${name}" title="${name}" style="--swatch:${color}"></button>`).join('')}</div>
  <label class="group-option appearance-row" hidden>Words at a time <select aria-label="Words at a time"><option value="1">1 word</option><option value="2">2 words</option><option value="3">3 words</option><option value="4">4 words</option></select></label>
  <div class="toggles"><label title="Pause longer at punctuation"><span>Natural pauses</span><input type="checkbox" data-setting="natural" checked></label><label><span>Auto-scroll</span><input type="checkbox" data-setting="autoScroll" checked></label></div>
  <label class="switch-row"><span class="dark-label">Dark page</span><input type="checkbox" data-setting="darkPage"></label>
  <label class="switch-row visibility-option"><span>Show page controls</span><input type="checkbox" data-setting="showControls" checked></label>
  <div class="selection"><button data-command="pick-start" aria-label="Set start word">Set start</button><button data-command="pick-end" aria-label="Set end word">Set end</button><button data-command="pick-area" aria-label="Choose a different reading area">Area</button></div>
  </div>
`;

export function mountControls(container: HTMLElement, send: (command: Command) => void, onHelp: () => void = () => {}) {
  container.innerHTML = controlsHTML;
  let snapshot: Snapshot | undefined;
  let introOpen = false;
  // A committed WPM field shows the clamped value even while it keeps focus, until typing resumes.
  let committed: HTMLInputElement | undefined;
  const welcome = container.querySelector<HTMLElement>('.welcome')!;
  const controls = container.querySelector<HTMLElement>('.reader-controls')!;
  const tour = mountWalkthrough(welcome);
  // Range tracks tint up to the knob; the stylesheet reads the position from --fill.
  const fill = (input: HTMLInputElement) => input.style.setProperty('--fill', String(Math.min(1, Math.max(0, (Number(input.value) - Number(input.min)) / (Number(input.max) - Number(input.min) || 1)))));
  function showIntro(show: boolean) {
    if (show && !introOpen) tour.reset();
    if (!show) tour.stop();
    introOpen = show; welcome.hidden = !show; controls.hidden = show;
  }
  container.addEventListener('click', async event => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button');
    if (!button) return;
    if (button.classList.contains('help')) { onHelp(); showIntro(true); welcome.scrollIntoView({ block: 'nearest' }); return; }
    if (button.classList.contains('tour-current')) { showIntro(false); send({ type: 'tour-start' }); return; }
    if (button.classList.contains('tour-example')) {
      button.disabled = true;
      try {
        const reply = await chrome.runtime.sendMessage({ type: 'open-tutorial' });
        if (!reply?.ok) throw new Error('Could not open the example');
      } catch { button.textContent = 'Could not open — try again'; }
      finally { button.disabled = false; }
      return;
    }
    if (button.classList.contains('intro-dismiss') || button.classList.contains('intro-start')) {
      showIntro(false);
      if (button.classList.contains('intro-start')) send({ type: 'pick-start' });
      else container.querySelector<HTMLButtonElement>('.primary[data-command]')?.focus({ preventScroll: true });
      return;
    }
    if (welcome.contains(button)) return;
    if (button.dataset.color) send({ type: 'settings', settings: { color: button.dataset.color as Snapshot['settings']['color'] } });
    if (button.dataset.highlight) send({ type: 'settings', settings: { highlightColor: button.dataset.highlight as Snapshot['settings']['highlightColor'] } });
    if (button.dataset.command) {
      let type = button.dataset.command as Command['type'];
      if (type === 'play' && snapshot?.status === 'playing') type = 'pause';
      send({ type });
    }
    if (button.dataset.mode) send({ type: 'settings', settings: { mode: button.dataset.mode as 'cursor' } });
    if (button.dataset.shape) send({ type: 'settings', settings: { cursorShape: button.dataset.shape as 'hand' } });
    if (button.dataset.speed) send({ type: 'settings', settings: { wpm: (snapshot?.settings.wpm ?? 250) + Number(button.dataset.speed) } });
  });
  container.addEventListener('change', event => {
    const input = event.target as HTMLInputElement;
    if (welcome.contains(input)) return;
    if (input.matches('.group-option select')) send({ type: 'settings', settings: { groupSize: Number(input.value) } });
    if (!input.dataset.appearance && (input.type === 'number' || input.type === 'range')) { committed = input; send({ type: 'settings', settings: { wpm: Number(input.value) } }); }
    if (input.dataset.setting) send({ type: 'settings', settings: { [input.dataset.setting]: input.checked } });
  });
  container.addEventListener('input', event => {
    const input = event.target as HTMLInputElement;
    if (input.type === 'range') fill(input);
    if (input === committed) committed = undefined;
    if (input.dataset.appearance) send({ type: 'settings', settings: { [input.dataset.appearance]: Number(input.value) } });
  });
  const update = (next: Snapshot) => {
    snapshot = next;
    const set = (selector: string, value: string) => { container.querySelector(selector)!.textContent = value; };
    set('.status', next.status.replaceAll('-', ' ').toUpperCase());
    set('.message', next.message || next.title || 'Choose a word. Follow the flow.');
    // Keep recovery/selection instructions visible; omit routine status prose.
    (container.querySelector('.message') as HTMLElement).hidden = !(['idle', 'paused', 'picking-start', 'picking-end', 'picking-area'].includes(next.status));
    set('.position', next.count ? `${Math.max(0, next.index - next.start + 1)} / ${next.end - next.start + 1} words` : 'No passage selected');
    set('.word', next.word.slice(0, 24));
    set('.primary[data-command="play"]', next.status === 'playing' ? 'Ⅱ Pause' : next.status === 'finished' ? '↻ Restart' : next.status === 'paused' ? '▶ Resume' : '▶ Play');
    (container.querySelector('.progress-fill') as HTMLElement).style.width = `${next.count ? Math.min(100, 100 * (next.index - next.start + 1) / (next.end - next.start + 1)) : 0}%`;
    controls.querySelectorAll<HTMLInputElement>('input[type="number"],input[type="range"]:not([data-appearance])').forEach(el => { if (el === committed || el !== (container.getRootNode() as Document | ShadowRoot).activeElement) el.value = String(next.settings.wpm); });
    container.querySelectorAll<HTMLInputElement>('[data-appearance]').forEach(el => { if (el !== (container.getRootNode() as Document | ShadowRoot).activeElement) el.value = String(next.settings[el.dataset.appearance as 'cursorSize' | 'thickness']); });
    set('.size-value', `${next.settings.cursorSize} px`); set('.thickness-value', String(next.settings.thickness));
    const sizeInput = container.querySelector<HTMLInputElement>('[data-appearance="cursorSize"]')!;
    sizeInput.min = next.settings.cursorShape === 'dot' ? '1' : '12';
    sizeInput.max = next.settings.cursorShape === 'dot' ? '30' : '40';
    sizeInput.value = String(next.settings.cursorSize);
    container.querySelectorAll<HTMLButtonElement>('[data-shape]').forEach(el => el.setAttribute('aria-pressed', String(el.dataset.shape === next.settings.cursorShape)));
    container.querySelectorAll<HTMLButtonElement>('[data-color]').forEach(el => el.setAttribute('aria-pressed', String(el.dataset.color === next.settings.color)));
    (container.querySelector('.group-option') as HTMLElement).hidden = next.settings.mode === 'cursor';
    (container.querySelector('.highlight-colors') as HTMLElement).hidden = next.settings.mode !== 'highlight';
    container.querySelectorAll<HTMLButtonElement>('[data-highlight]').forEach(el => el.setAttribute('aria-pressed', String(el.dataset.highlight === next.settings.highlightColor)));
    (container.querySelector('.group-option select') as HTMLSelectElement).value = String(next.settings.groupSize);
    (container.querySelector('.appearance') as HTMLElement).hidden = next.settings.mode === 'highlight';
    (container.querySelector('.cursor-options') as HTMLElement).hidden = next.settings.mode !== 'cursor';
    (container.querySelector('.thickness-row') as HTMLElement).hidden = next.settings.mode === 'cursor' && next.settings.cursorShape === 'dot';
    container.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach(el => { el.setAttribute('aria-pressed', String(el.dataset.mode === next.settings.mode)); });
    container.querySelectorAll<HTMLInputElement>('[data-setting]').forEach(el => { el.checked = next.settings[el.dataset.setting as 'natural' | 'autoScroll' | 'showControls' | 'darkPage']; });
    container.querySelector<HTMLInputElement>('[data-setting="darkPage"]')!.disabled = next.pageIsDark;
    set('.dark-label', next.pageIsDark ? 'Dark page (already dark)' : 'Dark page');
    container.querySelectorAll<HTMLInputElement>('input[type="range"]').forEach(fill);
  };
  return Object.assign(update, { closeIntro: () => showIntro(false), isIntroOpen: () => introOpen, dispose: () => { tour.dispose(); } });
}
