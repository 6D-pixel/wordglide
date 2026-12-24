let probe: CanvasRenderingContext2D | null | undefined;
// Computed colors keep their authored space (oklch(), lab(), color(...)); a canvas pixel
// converts any of them to sRGB.
function channelsOf(css: string): number[] | undefined {
  if (css.startsWith('rgb')) {
    const channels = css.match(/[\d.]+/g)?.map(Number);
    return channels && channels.length >= 3 ? [channels[0], channels[1], channels[2], channels[3] ?? 1] : undefined;
  }
  probe ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!probe) return undefined;
  probe.clearRect(0, 0, 1, 1);
  probe.fillStyle = '#0000'; probe.fillStyle = css;
  probe.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data;
  return [r, g, b, a / 255];
}
const brightness = (rgb: number[]) => .2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2];
export function isDarkSurface(element: Element): boolean {
  // Read the article's surface rather than assuming the browser's theme matches
  // the website. Composite translucent ancestor backgrounds over the page canvas.
  const layers: number[][] = [];
  let opaque = false;
  for (let node: Element | null = element; node; node = node.parentElement) {
    const channels = channelsOf(getComputedStyle(node).backgroundColor);
    if (!channels) continue;
    const alpha = channels[3];
    if (alpha > 0) layers.push([...channels.slice(0, 3), alpha]);
    if (alpha >= 1) { opaque = true; break; }
  }
  const scheme = getComputedStyle(document.documentElement).colorScheme;
  const darkCanvas = scheme === 'dark' || (scheme.includes('dark') && matchMedia('(prefers-color-scheme: dark)').matches);
  let rgb = darkCanvas ? [0, 0, 0] : [255, 255, 255];
  for (const layer of layers.reverse()) rgb = rgb.map((v, i) => layer[i] * layer[3] + v * (1 - layer[3]));
  if (brightness(rgb) < 145) return true;
  if (opaque) return false;
  // Nothing solid behind the text: a gradient, a picture or a backdrop layer. Light text means it is dark.
  const text = channelsOf(getComputedStyle(element).color);
  return !!text && text[3] > .5 && brightness(text) > 160;
}
// `inverted`: WordGlide's dark page shows every surface with its lightness flipped.
export function surfaceColor(element: Element, inverted = false): string {
  return isDarkSurface(element) !== inverted ? '#b7f58b' : '#386c46';
}
