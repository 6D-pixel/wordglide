# Chrome Web Store listing

Paste-ready copy for the developer dashboard. Every claim here is true of the
code in this repo — if a feature changes, this file is the copy that is wrong.

Brave needs no second submission: it installs from this listing.

---

## Upload

`wordglide-<version>.zip`, from `npm run package`. Not `dist/`, not a folder.

## Name

    WordGlide

## Short description  (from manifest.json, 92 chars, cap is 132)

    Find your reading rhythm. A gentle word-by-word guide for articles, GitHub READMEs and PDFs.

## Category

Productivity → Workflow & Planning

## Detailed description

    WordGlide moves a guide through the words of the page you are already on,
    at a pace you set. Nothing is extracted or rearranged: the
    layout, the images, the links and the code stay exactly where the author
    put them. Only your attention moves.

    Click the toolbar button on any article, GitHub README or PDF. WordGlide
    selects the text, draws a line to the first word, and waits for Space.

    THREE GUIDE STYLES
    · Cursor — a marker under the line, sweeping the whole word and the gap
      after it
    · Highlight — words lit behind, in six colours
    · Outline — words ringed, for dense or technical text
    Highlight and Outline can cover one to four words at a time.

    THE CURSOR, YOUR WAY
    Hand, dot or arrow. Size and stroke to taste. The dot leaves a short
    fading trail so a fast pace still reads as one motion.

    COLOUR THAT READS
    Auto senses the article's own background and picks a dark or a pale green
    to suit it, so the guide stays visible on a light page and on a dark one.
    Or choose green, blue, purple, red, orange or black yourself.

    DARK PAGE
    One switch shows a light article or PDF in dark colours. Pictures keep
    theirs, a page that is already dark is left alone, and closing WordGlide
    puts the page back.

    PACE
    60 to 1000 words per minute. Natural pauses give a comma a longer beat
    than a word, a sentence longer than a comma, and a paragraph break longest
    of all — so it reads like reading rather than a metronome. Auto-scroll
    keeps the line you are on in a comfortable band and stops the moment you
    scroll yourself.

    YOU CHOOSE THE PASSAGE
    It starts at the title, or where you have scrolled to. Or click any word
    to start there. Set an end. If it grabs the wrong block, point it at the
    right one. Space plays and pauses, Esc pauses, and Alt with the arrow
    keys steps a word at a time.

    PDFS TOO
    The browser's PDF viewer shows no text to extensions, so on a PDF tab
    WordGlide reopens the same file in its own reader: the pages drawn as
    they are, with the guide moving over their words. Running headers, page
    numbers and figure labels are skipped, words hyphenated across lines are
    joined, and sentences carry across page breaks. Local PDFs open through a
    file picker. The pages, or only the area around them, can go dark. Scanned PDFs, which hold pictures of text rather than text, are
    detected and reported.

    IT GETS OUT OF THE WAY
    The on-page panel collapses to a small circle you can drag anywhere, or
    hide entirely while the guide keeps running.

    A WALKTHROUGH ON A REAL PAGE
    Press ? and the tutorial runs on the page you are actually on rather than
    a mock-up. It waits for you to pick a word, change the
    speed and press Space — and the speed you set during it is a real setting,
    not a rehearsal.

    PRIVACY
    No account, no tracking, no analytics, no reading history. Article text is
    never sent anywhere, because there is nowhere for it to be sent. Your
    settings are stored in your own browser.

    It asks for exactly three things: temporary access to the current tab when
    you click the button, permission to inject its script, and local storage
    for your settings. It requests no standing access to any site.

    WHERE IT WON'T WORK
    Desktop Chromium browsers, on left-to-right pages. It cannot run where
    extensions are not allowed to: the browser's own pages, the extension
    store, text drawn into a canvas, embedded frames and closed shadow roots.
    In PDFs, multi-column layouts can read captions or footnotes out of
    order, and password-protected PDFs are not supported.

## Single purpose

    A reading guide: it moves a visual marker through the words of the page
    you are on, at a pace you set, so your eye can follow a line without
    losing its place.

## Permission justifications

activeTab

    The guide is drawn into the page you are reading. activeTab grants that
    access only for the tab you are on and only because you clicked the
    toolbar button or pressed its shortcut — the extension holds no standing access to any site.

scripting

    The guide's code is injected into the current tab on that click
    (chrome.scripting.executeScript in background.ts). On a PDF tab it first
    injects a short check that reads the PDF's bytes from inside that tab, so
    its own reader can show the file you already have open. The extension
    declares no content_scripts and no host permissions, so nothing runs
    anywhere until you ask for it.

storage

    Your settings — speed, guide style, cursor shape, size, colour, natural
    pauses, auto-scroll, dark page and panel position — are kept in the browser so they survive a restart. So is
    a local count of uses, which times a request for a rating. Session
    storage briefly holds one tab ID when you open the example article.

## Data usage

Google counts data handled only on the device, so WordGlide's reading of page
text is disclosed in the privacy policy. Nothing is collected or transmitted to
the developer. Read the form's wording for "Website content" before leaving it
unticked, and certify the three limited-use statements.

    WordGlide reads the text of the page you open it on, inside the browser,
    to place the guide. Nothing is saved or sent to the developer. Its only
    network requests fetch a PDF you asked it to open, from that PDF's own
    address. An example article opens in a new tab only when you press that
    button.

## Screenshots  (1280×800, `store/screenshots/`, from `npm run shots`)

Upload in this order. The first is the listing thumbnail, so it carries both
halves of the pitch: the guide on the words, and the controls you can reach.

1. `1-reading.png`          the guide under a line, panel open
2. `2-dot-trail.png`        the dot at 550 wpm with its trail behind it
3. `3-highlight-group.png`  highlight mode over three words at once
4. `4-dark-article.png`     Dark page on: a light article shown dark
5. `5-press-space.png`      the opening: a line to the first word, waiting for Space

NOT the shots in `test-results/`. Those come from the browser tests, whose
fixture exists to prove the extension *excludes* things — it contains a
paragraph reading "Never read this navigation", a block reading "excluded
code", and one sentence repeated twenty-eight times. Right for a test, and it
looks like a broken draft in a listing.

## Promo tiles  (`store/promo/`, from `npm run promo`)

- Small promo tile, 440×280: `small-440x280.png`
- Marquee promo tile, 1400×560: `marquee-1400x560.png`

Both are 24-bit PNGs with no alpha, which is what the dashboard asks for; the
script refuses to finish if either is the wrong size or carries alpha. The
marquee's right half is the real extension mid-sweep, not a drawing.

## Privacy policy URL

    https://github.com/6D-pixel/wordglide/blob/main/PRIVACY.md

---

## When it is live

`public/wordglide.html` in the rsvp-reader repo has TWO `<span
class="btn--store is-pending">` blocks. Both become `<a href="THE_LISTING_URL">`,
minus `is-pending` and the "Coming soon" text beside them.
`test/wordglide.mjs` fails if only one of them is changed.
