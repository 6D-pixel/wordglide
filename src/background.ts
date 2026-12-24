import { isWebStore, plainError, webStoreMessage } from './core.ts';

type Activation = { ok: true; tabId: number; reader?: true };
const readerPage = () => chrome.runtime.getURL('reader.html');
// PDF bytes waiting for the reader tab that asked for them, keyed by a one-time id.
const pdfData = new Map<string, string>();

// Runs inside the PDF's tab, on the PDF's own origin, so the fetch carries the page's
// cookies and needs no host permission. Returns base64, which survives the message.
type Probe = { pdf: boolean; data?: string; tooLarge?: boolean; html?: boolean };
async function readPdf(): Promise<Probe> {
  if (document.contentType !== 'application/pdf') {
    // Give a page that is still arriving a moment, but never wait for its slowest script.
    if (document.readyState === 'loading') await new Promise<void>(resolve => { document.addEventListener('DOMContentLoaded', () => resolve(), { once: true }); setTimeout(resolve, 2000); });
    return { pdf: false, html: document.documentElement instanceof HTMLElement && !!document.body };
  }
  try {
    const response = await fetch(location.href, { credentials: 'include', cache: 'force-cache' });
    if (!response.ok) return { pdf: true };
    const blob = await response.blob();
    // Chrome drops messages over 64 MiB, and base64 adds a third.
    if (blob.size > 47_000_000) return { pdf: true, tooLarge: true };
    const data = await new Promise<string | undefined>(resolve => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1]);
      reader.onerror = () => resolve(undefined);
      reader.readAsDataURL(blob);
    });
    return { pdf: true, data };
  } catch { return { pdf: true }; }
}

async function openReader(tabId: number, url: string, { data, tooLarge }: Partial<Probe> = {}): Promise<Activation> {
  let query = `?file=${encodeURIComponent(url)}`;
  if (data) {
    const key = crypto.randomUUID();
    pdfData.set(key, data); query += `&key=${key}`;
    setTimeout(() => pdfData.delete(key), 5 * 60_000);
  }
  if (tooLarge) query += '&large=1';
  await chrome.tabs.update(tabId, { url: readerPage() + query });
  return { ok: true, tabId, reader: true };
}

async function activateTab(): Promise<Activation> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) throw new Error('Open an article, README or PDF to begin.');
  const url = tab.url ?? '';
  // Without the tabs permission an extension page's address can read as empty; the
  // reader answers a ping either way.
  if (!url || url.startsWith(readerPage())) {
    // The reader page runs its own reading runtime once a PDF is open.
    try { await chrome.tabs.sendMessage(tab.id, { channel: 'wordglide', command: { type: 'snapshot' } }); }
    catch { throw new Error('WordGlide can’t run on this page. Open an article or a PDF.'); }
    return { ok: true, tabId: tab.id };
  }
  if (url.startsWith('file:') && /\.pdf$/i.test(new URL(url).pathname)) return openReader(tab.id, url);
  if (!/^https?:/.test(url)) throw new Error('Open an article, README or PDF on a regular website to begin. Browser pages are not supported.');
  if (isWebStore(url)) throw new Error(webStoreMessage);
  let probe: Probe | undefined;
  try { [{ result: probe }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: readPdf, injectImmediately: true }); }
  catch (error) {
    // A PDF tab that can't be scripted still opens in the reader by its address.
    if (/\.pdf$/i.test(new URL(url).pathname)) return openReader(tab.id, url);
    throw error;
  }
  if (probe?.pdf) return openReader(tab.id, url, probe);
  if (!probe?.html) throw new Error('There is no article on this page. Open a web page or a PDF.');
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'], injectImmediately: true });
  const pending = await chrome.storage.session.get('tutorialTab');
  if (pending.tutorialTab === tab.id) {
    await chrome.tabs.sendMessage(tab.id, { channel: 'wordglide', command: { type: 'tour-start' } });
    await chrome.storage.session.remove('tutorialTab');
  }
  return { ok: true, tabId: tab.id };
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type === 'open-tutorial') {
    // Fixed destination and explicit button consent; no new host permissions.
    void chrome.tabs.create({ url: 'https://quospiculum250256.substack.com/p/what-happens-when-you-pay-over-lightning' }).then(async tab => {
      await chrome.storage.session.set({ tutorialTab: tab.id }); respond({ ok: true });
    }).catch(error => respond({ ok: false, error: String(error) }));
    return true;
  }
  if (message?.type === 'open-review') {
    // Fixed destination, on the reader's own click. The store id, not runtime.id: an unpacked build has another.
    void chrome.tabs.create({ url: 'https://chromewebstore.google.com/detail/wordglide/ibghkeejkgpilefhjnddglhkbjcpggdd/reviews' });
    return;
  }
  if (message?.type === 'pdf-data') {
    // Only the extension's own reader page collects; each key is used once.
    if (!sender.url?.startsWith(readerPage())) return;
    const data = pdfData.get(message.key); pdfData.delete(message.key);
    respond({ data });
    return;
  }
  if (message?.type !== 'activate') return;
  activateTab().then(respond).catch(error => respond({ ok: false, error: plainError(String(error.message ?? error)) }));
  return true;
});

chrome.commands.onCommand.addListener(command => {
  if (command !== 'activate') return;
  // No popup is open to surface activation errors; they land in the service worker console.
  activateTab().catch(error => console.error(error.message ?? error));
});
