# WordGlide

A word-by-word reading guide for articles, GitHub READMEs and PDFs. The page stays in its original layout while a visual cursor, highlight, or outline moves through the passage at your chosen pace.

![WordGlide demo: click a word and press Space, the dot glides through an article and auto-scrolls, a PDF in WordGlide's reader, and the speed going up](docs/demo.gif)

## Install in Chrome or Brave

The ready-to-load extension is in `dist/` after building.

1. Open `chrome://extensions` in Chrome or `brave://extensions` in Brave.
2. Enable **Developer mode**.
3. Click **Load unpacked**, then select this project's **dist** folder.
4. Pin WordGlide using the browser's Extensions menu.
5. Open an article, a GitHub README or a PDF, then click the extension icon. WordGlide selects the page's text and draws a line to the first word.
6. Press **Space** to start reading.

After rebuilding, click **Reload** on the extension card. Reload an already-open article if its old controls are still present; reactivating the extension also removes the old overlay.

Click **?** in the controls, then **Use this page**, for a top-centered on-page walkthrough. It follows your actual actions: pick a word, change WPM, and use **Space to start, pause, and resume**. Esc remains an optional pause/cancel shortcut, not a required tutorial step. Tutorial speed changes are real settings. You can exit or start over anytime.

**Open example blog** opens the linked Substack article only when you choose it. On that new tab, click WordGlide to grant temporary page access and begin. No extra site permissions are requested. A small offline practice passage remains available under **Practise here instead**; it does not change page settings. Subscription dialogs or inaccessible content must be handled by the user; the tutorial does not bypass them.

## Read a passage

- Opening WordGlide selects the whole article and its starting word: the title, or the next paragraph down if you have already scrolled into the page. A line runs from the toolbar to that word; press **Space** to begin. Pages without article markup work too: WordGlide takes the part of the page that holds the text.
- Selecting text before activating uses that selection as the passage when it belongs to the detected article.
- To start somewhere else, **Set start** lets you click any eligible word. **Set end** chooses the inclusive final word. Without an explicit end, reading continues to the end of the article.
- **Area** highlights the prose container under your mouse; click to choose it, then select your first word.
- Choose **Cursor**, **Highlight**, or **Outline**. This is a visual guide; your real mouse remains available.
- In Cursor mode, choose a **Hand** (default), **Dot**, or **Arrow**. Dot size is **1–30 px** (actual visible diameter); hand/arrow size is **12–40 px**. **Stroke** adjusts the hand/arrow or word outline.
- **Hand, Dot, and Arrow** glide continuously across each word and the gap to the next, at an even speed: in Cursor mode a longer word gets proportionally more of the time (the passage still averages your WPM), and the speed eases into and out of punctuation pauses instead of jumping. The dot adds a short fading trail. Cursor tips stay close to the text at every size. Highlight and outline ease into each word/group. Line returns reposition directly without a diagonal trail. System reduced-motion preferences disable travel and trails.
- **Auto** (the default for unset preferences) uses dark green on light article backgrounds and pale green on dark backgrounds. Or choose **green, blue, purple, red, orange, or black**. Saved colors from older versions are preserved; select Auto to enable adaptation. Background images/gradients may need a manual color.
- In Highlight mode, choose a highlight color: **yellow** (default), **green, blue, pink, orange, or purple**.
- **Dark page** shows a light page in dark colors while WordGlide is open, PDFs included, and remembers your choice. Pictures and videos keep their colors, though very saturated ones shift slightly. Pages that are already dark are left alone. Closing WordGlide (**×**) restores the page.
- In Highlight and Outline modes, select **1–4 words at a time**. Groups stop at line/paragraph boundaries and your selected end word. Each group receives the combined reading time of its words, so 250 WPM is still 250 words per minute, not 250 groups.
- Adjust speed between **60 and 1,000 WPM**. Natural pauses add time at punctuation and paragraph ends. Scrolling and browser slowdowns can extend elapsed reading time; words are never deliberately skipped to catch up.
- The toolbar collapses to a translucent circular WordGlide logo during playback. Click it to pause and expand; drag either the circle or the grabber at the top of the panel to reposition it. The circle's transparency uses simple opacity, not background blur. **Set start**, **Set end**, and **Area** choose the passage; **?** reopens the tutorial.
- Turn off **Show page controls** in the extension popup to hide the panel and logo without stopping the reading guide. Restore them with the same switch. The tutorial temporarily shows controls when needed.
- New lines get a **120 ms settling pause** before reading continues, without a diagonal sweep. This adds a little time beyond the base WPM.
- **Pause** saves your place. **Stop** returns to the selected start. **×** removes the guide and ends the session.

With a reading session active, **Space** plays/pauses (when a WordGlide button has keyboard focus, it presses that button), **Escape** pauses or cancels selection, and **Alt+Left / Alt+Right** steps through words. Inputs and editable fields retain their normal typing behavior.

Auto-scroll accelerates and decelerates gently over 450–1,800ms depending on distance. System reduced-motion preferences still use immediate repositioning. The guide pauses when you interact with or manually scroll the page, switch tabs, or open a modal/fullscreen surface. Resume explicitly. If a page edit removes your selected text, select your passage again.

## Supported content

Desktop Chromium browsers, ordinary left-to-right HTML articles, and rendered GitHub README prose. Includes headings, paragraphs, lists, quotations, links, and inline code. Skips navigation, hidden content, controls, fenced code blocks, and tables.

After three uses (a use is 50 words read on a page), WordGlide asks once for a Chrome Web Store rating when you pause. **Not now** asks again after ten more uses, three times at most; **Rate WordGlide** and **Don’t ask again** end it. Chrome does not tell extensions who left a review.

## Read a PDF

Chrome's built-in PDF viewer keeps its text out of reach of extensions, so WordGlide reads PDFs in its own reader. On a PDF tab, click the extension icon (or press the shortcut): the tab turns into the WordGlide reader with the same PDF, and the usual controls appear. **Open a PDF…** in the reader's top bar opens a file from your computer; **Original** goes back to the PDF's own address.

- **Dark background** in the top bar darkens everything around the pages; it follows your system's dark mode until you use it, then remembers your choice. This button leaves the pages themselves as the PDF draws them; to darken those too, turn on **Dark page** in the controls. Unless you do, the reading guide keeps the colors for a white page.
- The PDF is fetched again from inside its own tab, with that site's sign-in, so no extra site permissions are needed. Nothing leaves your computer.
- Running headers, footers and page numbers are skipped, and so are figure labels and lone equations. A word broken by a line-end hyphen ("atten-" / "tion") is read as one word, even across a page break. Sentences continue across page breaks.
- Single-column text reads best. Two-column papers mostly read in order, but tables, sidebars, footnotes and figure captions can land between paragraphs.
- Scanned PDFs (pictures of text) have no text to follow; the reader says so. Password-protected PDFs aren't supported yet.
- Local `file://` PDFs: Chrome doesn't let extensions read them directly, so the reader asks you to choose the file once.
- Reloading the reader fetches the PDF again from its address; for PDFs behind a sign-in, go back to the original and open WordGlide there.

Browser-internal pages, the extension store, canvas text, embedded frames, and closed shadow roots are not supported. Very unusual layouts and text that has not been rendered may require scrolling into view or selecting a smaller reading area. No claim is made about increased comprehension or a universally comfortable reading speed.

## Development

Requires Node.js 22.18+ (or a recent Node version with TypeScript type stripping).

Every pull request and push to `main` runs the same steps in GitHub Actions (`.github/workflows/ci.yml`), then `npm run package`, and attaches the store zip to the run.

```sh
npm install
npm run lint
npm run check
npm test
npm run build
npx playwright install chromium
npm run test:browser
```

The implementation was checked in Playwright Chromium and an isolated local Brave profile. To repeat the Brave run on macOS after building:

```sh
WORDGLIDE_BROWSER='/Applications/Brave Browser.app/Contents/MacOS/Brave Browser' npx playwright test
```

The build uses TypeScript and esbuild, with no runtime UI framework. The popup and floating toolbar share their controls and styling. See [ARCHITECTURE.md](ARCHITECTURE.md) for ownership, timing, and DOM handling.

Browser tests load a temporary extension copy with host permission **only for the local test server** to allow automation to inject. The shipping manifest keeps only `activeTab`, `scripting`, and `storage`. Tests exercise the real extension content runtime and messaging, but browser-toolbar permission gestures still need a manual install smoke test.

They run at **1280×800**, a Chrome Web Store screenshot size — but their screenshots are not the listing's. That fixture exists to prove the extension *excludes* things, so it contains a paragraph reading "Never read this navigation", a block reading "excluded code", and one sentence repeated twenty-eight times. Right for a test, and it looks like a broken draft in a shop window.

`npm run shots` takes the listing's five instead: same harness — the real extension, loaded unpacked, driven through its own service worker — over an article written for the purpose, where every paragraph is different. They land in `store/screenshots/` beside the copy that describes them.

## The toolbar mark

`npm run icons` redraws `icons/` from `scripts/icons.mjs`. It is not a logo with a dot beside it: it is the product's own geometry — a word, and the guide gliding underneath it with its trail behind — where the word happens to be WG. An extension icon is a static PNG, so the motion is depicted rather than played, which suits a product whose trail *is* the motion.

Every value comes from the extension rather than from a decision made for the icon. The ground `#F9EDCA` is `guide.ts`'s `.fragment` fill `#edc961` at alpha `55/255` composited over white — the colour the extension leaves on a word it has lit. `#DC2626` is `core.ts` `palette.red`. The trail marks are the dot's diameter × 12/32, the ratio `guide.ts` drops them at, fading in opacity only because the real trail does not taper. And the dot hangs *under* the letters with its top edge below the baseline, which is how `guide.ts` anchors it against a line of text.

Red measures 4.14:1 on that ground and the ink 14.49:1. It is not the extension's green, tempting as that was: red measures **1.28:1 on `#386c46`** and is unreadable there.

Detail comes off as the canvas shrinks. At 16px two letters are four grey pixels, so that size keeps the dot alone — and since Chrome uses the 32px icon on a HiDPI toolbar, the letters are what most people actually see. The letterforms come from the woff2 beside the script rather than from whatever the rendering machine has installed; it is build-time only, and the extension ships the PNGs, not the font.

## Publishing

Brave is not a second submission. Brave installs from the Chrome Web Store, so one listing covers both.

```sh
npm run package      # release build, no source maps, then the zip
```

That writes `wordglide-<version>.zip` with `manifest.json` at the archive root, and refuses to write one that is missing a declared icon or that carries a source map — the two mistakes that get an upload rejected without saying which it was.

Then, at the [developer dashboard](https://chrome.google.com/webstore/devconsole) (one-time $5 registration):

1. Upload the zip.
2. Screenshots: 1280×800 or 640×400. Upload the five in `store/screenshots/` from `npm run shots`, not the test fixture shots in `test-results/`.
   Promo tiles: the small (440×280) and marquee (1400×560) tiles in `store/promo/` from `npm run promo`.
3. Single purpose: a reading guide that moves a marker through the words of the page you are on, at a pace you set.
4. Permission justifications — `activeTab` and `scripting`: the guide is injected into the current tab only when you click the toolbar button (`chrome.scripting.executeScript` in `background.ts`). There are no `content_scripts` and no host permissions. `storage`: your settings stay in the browser.
5. Data usage: nothing is collected or sent to the developer. The network requests are the PDF you asked to open, from its own address, and the example article, on an explicit button press. The privacy policy URL is [PRIVACY.md](PRIVACY.md) on GitHub.

When the listing is live, the marketing site has two `<span class="btn--store is-pending">` blocks in `public/wordglide.html` (in the [rsvp-reader](https://github.com/6D-pixel/rsvp-reader) repo) that become `<a href>`. Its test fails if only one of them is changed.

## Privacy

See [PRIVACY.md](PRIVACY.md). The extension runs locally on pages where you activate it. It requests temporary access to the current tab, script injection, and local preference storage. It stores speed, guide mode, cursor and highlight appearance, the dark page switch, pause/scroll preferences, and toolbar position. An opt-in example tutorial temporarily stores its tab ID in browser-session storage. It does not send article text to a server, record reading history, or use analytics. Opening the external example blog makes a normal browser request to Substack.
