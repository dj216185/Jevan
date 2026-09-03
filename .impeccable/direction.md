# Jevan UI direction

## Design read

Contemplative editorial reading companion for spiritually curious readers. Preserve Marigold & Ink, but move from decorative landing-page spectacle and generic cards toward a calm working edition of the text.

## Dials

- DESIGN_VARIANCE: 6
- MOTION_INTENSITY: 4
- VISUAL_DENSITY: 3

## First viewport

The landing viewport proves the mechanism immediately: a reader's real question, Jevan's grounded response, and the supporting verse share one composed frame. The primary action is visible without scrolling. The demonstration is ordinary semantic DOM styled as a CSS 3D paper stack—question and verse planes behind the composed answer—rather than canvas, WebGL, video, or ornamental spectacle. The compact mobile copy and preview keep the verse text, translation, and Bhagavad Gita reference inside the first viewport so source-grounding is evidence, not a below-the-fold promise.

## Surface system

- Warm paper field, deep ink, one marigold accent, subtle botanical/manuscript cues only where they support orientation.
- Serif is justified for scripture and the literary reading context; interface controls remain sans-serif.
- Cards only for independently actionable verse/source objects; prose and settings group through rules and whitespace.
- Desktop conversation uses a generous reading column plus a 22rem source rail from the large breakpoint. Below it, sources fold inline with the response and the composer stays sticky and thumb-reachable above safe-area insets.
- Buttons are at least 44px high. Primary, secondary, quiet, and destructive actions remain visually distinct.

## Motion grammar

Motion communicates state, spatial continuity, or first-run explanation. Frequent chat actions use the 140ms fast token; ordinary transitions use 220ms, and deliberate first-run transitions may reach 360ms with restrained 40–60ms staggering. Sheets and drawers enter once over 280ms with the strong drawer ease. Prefer opacity and transform for spatial motion; color, border, and shadow may transition only as direct state feedback. The Living Scripture constellation is a zero-loop field of real Devanagari DOM nodes positioned and transitioned in CSS: it has no animation timer, requestAnimationFrame loop, canvas, or continuously running parallax. Its displacement and the stack tilt update only in response to pointer events.

Reduced motion is a live OS preference, not a load-time assumption. When requested, React entrance wrappers render without motion, smooth scrolling becomes immediate, and the global CSS backstop collapses remaining animation and transition durations. The Living Scripture effect becomes a flat, non-animated composition: pointer movement is ignored, constellation displacement and 3D layer transforms are removed, and the decorative depth seal is hidden. Touch or focus may still change source emphasis as an instantaneous state, without animated interpolation; the source content stays fully present and readable.

## Signature interaction

The landing preview explains grounded answers as a CSS 3D question/answer/verse stack. On a fine pointer, `pointermove` calculates a bounded tilt (about 5° vertically and 7° horizontally), relocates the local warm highlight, and nudges the surrounding glyph field; there is no idle animation or render loop. Pointer enter, pointer leave, and keyboard focus open or reset the separated layers. On coarse/touch pointers, tapping the non-interactive body toggles a source-focus state without pointer-following tilt: the question and answer recede while the visible verse gains a warm highlight and slight emphasis. Taps on the citation button remain actions and do not toggle the stack. The rear planes, labels, seal, and constellation are decorative and hidden from assistive technology; the front question, answer, verse, translation, and citation remain ordinary readable HTML.

In conversation, sources arrive before prose. Verse cards settle into place once, then citation activation scrolls to and quietly outlines the matching source. Reading content itself never drifts or parallax-scrolls.

## Mobile contract

At 390px, navigation stays on one line, no horizontal overflow exists, the landing headline, compact support copy, actions, composed answer, Sanskrit verse, translation, and source reference fit within the first viewport. The constellation thins to six glyphs and shifts behind the preview rather than competing with the headline. In the working experience, the composer never hides behind browser chrome, actions remain reachable with one thumb, and reading measure stays between roughly 32 and 42 characters.

Modal tools become bottom sheets below 640px: they anchor to the viewport bottom, stop at 88dvh, use rounded top corners, a dimmed dismissible scrim, contained scrolling, and bottom safe-area padding. The small handle is a visual affordance only—do not imply drag behavior until dragging is implemented. At 640px and above, chapter navigation becomes a left drawer, memory becomes a right drawer, and verse search becomes a centered command dialog.

## Accessibility contract

- Preserve semantic controls, landmarks, labels, and state roles; decorative icons and the CSS-3D rear planes stay hidden from assistive technology.
- Every core target is at least 44 by 44 CSS pixels. Visible focus uses the marigold ring, and every pointer interaction has a keyboard path.
- Modal surfaces use `role="dialog"` and `aria-modal`, make the background inert, contain focus, close with Escape or the scrim, and restore focus to the opener.
- Small accent text uses the contrast-safe deep accent token; the brighter marigold is reserved for fills, rules, borders, dots, and sufficiently large display text. Keep status and error language legible in both themes without relying on color alone.
- Sanskrit text keeps `lang="sa"` and the Devanagari type stack; Hindi UI uses the same shaping-aware stack. Preserve IME-safe submission behavior for composed scripts.
- Streaming and state changes announce through restrained polite live regions rather than interruptive alerts. Skip navigation and reduced-motion behavior remain part of every core surface.
