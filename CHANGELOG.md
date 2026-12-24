# Changelog

## 0.8.0

- Opening WordGlide now selects the whole page's text and the starting word by itself, on web pages and PDFs. A line runs from the toolbar to that word; press Space to read. **Set start** still picks another word.
- If you have already scrolled into the page, it starts from the next paragraph in view instead of the top.
- Pages without article markup are detected too, including plain-div and table layouts, instead of asking you to choose an area.
- The popup closes itself once the guide is on the page, so Space works straight away. Open it again for the controls.
- **Dark page**: a switch that shows light pages and PDFs in dark colors while WordGlide is open. Pictures keep their colors, and pages that are already dark are left alone.
- Outline can cover 1–4 words at a time, like Highlight.
- Highlight has six colors.
- Fixes: reading no longer stops on pages whose body has its own overflow, or at text the browser never draws; edits elsewhere on the page keep your place, and text that loads later is read too; settings changed in one tab no longer undo another tab's; Space presses a WordGlide button that has keyboard focus.
- The popup explains pages it can't read, and no longer waits for a page's slowest script. Choosing a second PDF while one is loading replaces it.
- Added a [privacy policy](PRIVACY.md).
- After a few uses, WordGlide asks for a Chrome Web Store rating when you pause. Rating or **Don’t ask again** ends it; **Not now** puts it off.
- The tutorial no longer covers the controls on first use; it is under **?**.

## 0.7.0

- PDFs: on a PDF tab, WordGlide opens the PDF in its own reader (Chrome's viewer exposes no text to extensions), and the cursor, highlight and outline work on it as on an article. The reader draws pages with PDF.js and lays the text over them; it skips running headers, footers, page numbers and figure labels, joins words hyphenated across lines, and carries sentences across page breaks. Local PDFs open through a file picker. Scanned PDFs are detected and reported. The area around the pages goes dark with the system's dark mode, or with the reader's **Dark background** button (remembered); pages stay as drawn. No new permissions. The package grows from about 0.1 MB to 2.4 MB, almost all of it PDF.js.

## 0.6.0

- On the Chrome Web Store, the popup now says WordGlide can’t run there, instead of Chrome’s “The extensions gallery cannot be scripted.”
- The popup, panel, handle, hints and tutorial are restyled after Apple's design in WordGlide's original colors: the system font, capsule segmented controls, iOS-style switches and sliders, and yellow and red traffic-light minimise and close buttons. Controls, their order and their behaviour are unchanged; the reading guide's own colors are unchanged.
- The cursor keeps an even speed: in Cursor mode longer words get proportionally more of the time (the passage still averages the set WPM), and speed is blended across word boundaries instead of stepping. Frame-to-frame speed changes dropped from 25% to 3% of the mean (95th percentile) in a measured run.
- A dragged (saved) toolbar position now steps aside for the words being read, instead of snapping back over them.
- Word timing carries each frame's overshoot, so playback holds the set WPM (it ran up to ~13% slow at 1000 WPM). Frame time never runs backwards on resume.
- Picking survives page updates; choosing an area with no prose keeps area picking open.
- Sentence pauses skip "e.g.", "U.S." and initials, and apply after numbers, "I." and ellipses.
- Space on a focused page button activates it; Esc is left to the page unless reading or picking; held Space no longer repeats.
- Hash-only URL changes (scrollspy, in-page anchors) no longer close the reader.
- Auto color reads `oklch()`, `lab()` and other non-rgb backgrounds.
- A clamped WPM entry shows the real speed; a cancelled drag still saves its position; a scrolling `<body>` is found.

## 0.5.1

- Keyboard shortcut to activate WordGlide on the current page: Alt+Shift+G (Option+Shift+G on Mac), changeable at chrome://extensions/shortcuts.
- Extension name shortened to "WordGlide".
- The speed − and + sit centered in their buttons.

## 0.5.0

- Translucent, draggable circular logo in place of the WPM control pill.
- Popup switch to hide/show floating controls while keeping the reading guide active.
- Auto colors adapt to light/dark article surfaces; manual selections stay saved.
- Top-centered tutorial teaches Space; Esc is optional.
- 120ms settling pause on new lines.

## 0.4.0

- Distance-based smooth auto-scroll with gentle acceleration/deceleration.
- Dot diameter from 1–30px; hand/arrow retain their 12–40px range.
- Real-page tutorial covering selection, speed, Space play/pause/resume, and Esc.
- Opt-in example Substack blog, with explicit extension activation on the new tab; offline practice remains optional.

## 0.3.1

- Hand and arrow now use the same continuous full-word sweep as the dot.
- Cursor tips and the dot's visible edge sit one pixel below the text range at every size.
- Compact 280px controls with shorter labels and no slogans; recovery guidance and the tutorial remain available.

## 0.3.0

- Continuous leading-edge dot sweep with a short fading trail and clean line returns.
- Highlight groups of 1–4 words with per-word timing and inclusive passage boundaries.
- Six standard cursor/outline colors, saved alongside existing appearance preferences.
- Interactive practice walkthrough: select a word, change speed, and try play/pause without altering the page.

## 0.2.0

- Smooth browser-managed motion for cursor, highlight, and outline modes, using the RSVP Reader follow-along timing.
- Same-line fragments from emphasis/links are merged so formatted words do not interrupt the animation.
- Clean line returns; pause freezes in-flight motion and resume continues without rewinding.
- Pointing-hand, dot, and arrow cursor options, with size and stroke controls.
- First-use walkthrough, a persistent help button, and backward-compatible preference migration.

## 0.1.0

- Initial Chrome/Brave extension with article detection, start/end word selection, WPM controls, three guide modes, and automatic scrolling.
