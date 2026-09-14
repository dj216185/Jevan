# Jeewan — The living manuscript

Status: proposed creative and implementation plan. No interface implementation is part of this pass.

## 1. The experience we should create

A visitor arrives inside a moment of stillness at Kurukshetra. A vast saffron sky, fine dust, the sweep of a banner, and a luminous ivory chariot establish the scene. Krishna turns toward Arjuna, whose lowered posture carries the uncertainty at the heart of the conversation. The atmosphere has depth, scale, and anticipation.

When the visitor chooses **Begin reading**, the scene becomes an illustration on a manuscript page. The camera draws back, a gutter appears, the page turns, and the first shloka is waiting inside an open book.

That transformation is the signature moment: **the world of the Gita becomes a book you can enter.**

The opening earns attention through cinema; the book earns time through beautiful, comfortable reading. Both belong to one visual world.

## 2. What missed the mark in the previous attempt

- The composition remained a conventional headline beside a rounded illustration. It did not feel like arriving inside a scene.
- Simplified SVG figures lacked the anatomy, gesture, clothing, and visual detail needed for an emotionally convincing Krishna–Arjuna tableau.
- Wheels, horses, and figures moved independently without a coherent dramatic event. Movement alone did not create anticipation or meaning.
- The floating question card obscured the artwork, especially on a phone.
- The experience after Begin reading was not redesigned. `OpeningStory.tsx` still presents six centered beats with verses and charts.
- The landing page, opening story, and personal questions did not feel like successive parts of the same journey.

The next design must be judged as a sequence, including the click into the book, rather than as a single attractive screenshot.

## 3. Creative direction

### Cultural and material language

Create a contemporary illuminated edition of the Gita, drawing on the compositional care of Indian narrative painting and the material presence of a treasured clothbound book. This is an original artistic interpretation, not a claimed reconstruction of a particular historical manuscript tradition.

Use richly authored illustrations: expressive profiles, carefully draped garments, an identifiable peacock-feather detail, a considered chariot, believable horses, and distant standards. Krishna and Arjuna should be recognizable through their relationship and attributes, not name labels or generic human shapes.

The figures may be rendered in luminous ivory and warm white, as originally requested, but with etched detail, sculptural shading, and reflected saffron light. Avoid featureless silhouettes. Keep the emotional focus on conversation and hesitation rather than combat spectacle.

### Palette and materials

| Role | Proposed treatment |
| --- | --- |
| Hero atmosphere | Saffron `#D97722`, deep rust `#883510`, warm shadow `#261A14` |
| Figures and highlights | Ivory `#FFF1D6`, softly reflected amber |
| Book cover | Deep saffron woven cloth, a small embossed title, restrained aged-gold detail |
| Reading pages | Warm handmade-paper tone `#F5E9D3`, fine fiber texture, very subtle uneven edges |
| Text | Dark brown-black `#2C211A`; darker burnt saffron for small accent text |
| Structural ornament | One consistent authored foliate border system, thin rules, a saffron ribbon bookmark |

These are starting art-direction values. Text contrast and rendering determine the final tokens.

Texture belongs to materials and margins. Text areas remain clean. Ornament should frame a chapter opening, mark a transition, or guide the eye; every page does not need a decorative frame.

### Typography

Give Sanskrit the dignity of a printed shloka: complete lines, generous leading, intact vowel marks, and unbroken conjuncts. Retain the available Noto Serif Devanagari stack where it performs well. Use the existing Spectral family for English editorial text, and the available Tamil, Telugu, and Malayalam fonts for those languages.

No per-letter scrambling or character-by-character Sanskrit reveal. Reveal whole lines or whole passages. All scripture, translations, labels, and controls remain selectable HTML text; generated artwork must contain no baked-in scripture.

## 4. The opening scene: an actual storyboard

The hero occupies the viewport edge to edge. On desktop the chariot and figures occupy the lower middle/right, with atmosphere and clear text space toward the upper left. Foreground shapes frame the scene and suggest scale. The primary action is easy to find, and remains available throughout the opening.

On mobile, use a separately composed portrait scene: bring the conversation between the two figures closer, with the horizon and banner rising behind them. Do not shrink a landscape image into a postcard below the headline.

| Beat | Approximate timing | What the visitor sees | Dramatic purpose |
| --- | --- | --- | --- |
| A held breath | First paint–0.8 s | A complete, attractive poster frame: chariot in warm shadow, saffron light behind it, Jeewan and Begin reading already usable | Immediate visual promise without waiting for a loader |
| The world emerges | 0.8–2.4 s | A restrained camera drift reveals the figures; dust crosses the foreground and a banner gently catches the light | Establish physical depth and the relationship between Krishna and Arjuna |
| The human question | 2.4–4.5 s | The composition settles on Arjuna’s hesitation and Krishna’s attentive presence; the headline completes its reveal | Connect the scene to the visitor’s own uncertainty |
| The held scene | After 4.5 s | A composed still image; optional ambient motion can be paused | Give the reader room to choose |

The principal motion plays once. It should not repeatedly restart the dramatic reveal. No race across the battlefield and no continuously spinning wheel on a stationary chariot.

Proposed headline, editorial copy rather than a scripture quotation:

> Before the answer, there was a question.

Supporting line:

> Bring yours to the Bhagavad Gita. Read, reflect, and find the verses behind each answer.

Primary action: **Begin reading**. A quiet secondary link can lead to an actual sample conversation lower on the page. Keep the brand, language control, account access, and motion control visually subordinate but readable.

The rest of the landing page continues the same story: one worked question with its cited verse, a compact explanation of asking and listening in the available languages, then an invitation to enter the book. Avoid repeating the epic opening below the fold.

## 5. The click: from scene to manuscript

The transition lasts approximately 1.2–1.6 seconds and is the most carefully choreographed interaction in the experience.

1. The button responds immediately. The scene holds its current pose.
2. The perspective pulls back; the scene’s edges resolve into the border of a painted manuscript illustration.
3. Paper and a facing page become visible. The book gutter emerges from the same composition.
4. The illustrated leaf turns, revealing the opening shloka on the next spread.
5. Navigation and page labels settle into place; the verse remains still for reading.

Use matched imagery and framing so the handoff feels continuous. A hard route cut followed by an unrelated book animation will lose the effect. Fetch the story while the reader is on the landing page so the transition does not depend on a last-second network response.

If the reader clicks during the opening animation, enter the transition directly. Do not make them wait for the opening to finish. Under reduced motion, crossfade to the open book without camera movement or page rotation.

## 6. After Begin reading: six living spreads

The existing content has a useful arc. Preserve its real verses and live corpus data, but give each beat its own composition inside the book.

| Spread | Composition | Interaction and meaning |
| --- | --- | --- |
| I. The hesitation | Left page: a close illustration of Arjuna’s lowered hand and bow. Right page: the supplied Sanskrit of 1.29, transliteration, translation, and a short introduction | Arrive in a human moment; one small cloth or light movement ends as the passage becomes readable |
| II. The conversation becomes a text | The spread opens into a carefully ruled field of marks, arranged by the actual chapters in the corpus; the total is printed as an editorial annotation | Each mark represents a real supplied verse reference; a brief one-time reveal makes the scale tangible |
| III. The voices within it | Keep the same field mounted and change its encoding by speaker; place Krishna and Arjuna in opposing page margins, with all supplied speakers included in the legend | The same text acquires another meaning; support labelled totals and keyboard/touch access rather than relying on colour |
| IV. Eighteen chapters | A contents spread with chapter titles, numbers, and a narrow integrated visualization of verse counts | Choosing a chapter reveals its available details; this behaves like exploring a contents page, with no forced detour from the introduction |
| V. The resolve | Echo the first spread’s composition with a changed posture and clearer light. Set the supplied 18.73 as the focal text | The visual rhyme connects hesitation to resolve. The illustration is an interpretation, not evidence that the verse literally describes picking up a bow |
| VI. Your place in the conversation | A quiet final page with an open margin and a saffron bookmark | Offer **Tell Jeewan about yourself** and **Go straight to the conversation**, preserving both existing paths |

Each spread should feel individually art directed. Do not place every beat inside an identical rectangle with the same centered heading.

### Reading hierarchy

For a verse spread, the order is: chapter/verse reference, Sanskrit, transliteration where provided, translation, then a short editorial note. On desktop these may be distributed over facing pages; the document reading order stays coherent.

Aim for 26–32 px Sanskrit on desktop, 22–26 px on phones, and 17–19 px translation/body text. Final sizes must fit real passages and script shaping, including longer Malayalam and Tamil copy. A page grows vertically when the content needs it.

### The book’s physical behavior

- On a large screen, show an open spread with a soft gutter, slight page thickness, restrained edge shadow, and a small page number.
- On a phone, show one full-width folio. Its paired content continues vertically before the Next control; do not squeeze two pages onto the screen.
- Next and Previous are always explicit buttons. Horizontal swipe is an enhancement, with direction locking to preserve vertical reading and text selection.
- Ordinary vertical scrolling reads the current content. Remove the current wheel-to-next-slide behavior.
- Animate the departing decorative leaf; keep the destination text geometrically stable when it becomes readable. No mirroring or warping of text.
- Page turns take roughly 450–650 ms. Backward navigation reverses the direction. Handle rapid taps without stacking multiple transitions.
- Add a visible position label, such as “3 of 6 · The voices,” and a clear route out of the introduction.
- Keyboard controls operate within the book and do not swallow Enter/Space on focused buttons or arrow keys inside another interactive control.

## 7. Carry the atmosphere into the personal questions

After the last spread, turn to a quieter “About the reader” section in the same book. The eight existing optional questions become successive folios, with real form controls and consistent navigation.

Use a small margin illustration on selected pages: a path for arrival, a changing sky for a season of life, or a bookmark for familiarity. The illustration palette and linework must match the opening. Sensitive questions deserve stillness, open space, and an unobtrusive skip action.

Keep the existing fields, choice values, persistence, and summary behavior. Completion leads into the conversation with a short handoff; the ongoing chat remains comfortable to use frequently.

Do not apply elaborate page turns to every chat message or spoken result. The high-expression moments belong to the entrance and introduction.

## 8. Asset production is a first-class part of the work

The quality of the imagery is the largest dependency. Produce and evaluate the artwork before building the finished hero around it.

| Asset | Required deliverable |
| --- | --- |
| Hero establishing scene | Authored landscape master and independently composed portrait master; complete still frames that stand alone |
| Scene layers | Matching background, figures/chariot, foreground, banner, and atmosphere layers with clean edges and consistent perspective |
| Book handoff image | The same hero composition framed as a manuscript illustration, with matching pose and lighting |
| Hesitation and resolve illustrations | Two related images with deliberate compositional rhyme and consistent character identity |
| Book materials | Clean paper fiber, saffron cloth, restrained ornament, and ribbon assets, with no text embedded |
| Fallback frames | Optimized stills for reduced motion, unavailable animation, and slow connections |

Use the same reference artwork across every generated or commissioned scene. Inspect anatomy, reins, wheel geometry, clothing, identifying attributes, and figure continuity before assets are accepted. Do not assemble unrelated images with visibly different faces or costumes.

A premium result requires this artwork pass. Code-drawn placeholder people are not an acceptable final substitute for the promised scene.

## 9. Technical approach for the later implementation

Keep React, Vite, the existing motion package, Hono, shared schemas, and the current route/store structure. The proposed technique is a layered 2.5D scene: authored image layers, controlled transforms, and a continuous camera-to-page composition. It does not require a real-time 3D character engine.

Use the existing motion tools for orchestration and page states; CSS for material details and simple feedback. Prototype the hero-to-book transition first. Introduce a page-deformation shader only if that prototype demonstrates a specific visual gap that cannot be solved with layered perspective and occlusion. No extra animation dependency is assumed at this stage.

| Existing area | Planned responsibility |
| --- | --- |
| `components/landing/LandingPage.tsx` | Full-scene entrance, clear actions, language control, and cohesive lower landing sections |
| `components/landing/KurukshetraHero.tsx` | Replace the simplified artwork with the authored scene and its timeline |
| `components/OpeningStory.tsx` | Book state, six spreads, controlled navigation, source loading, and accessible reading order |
| `components/story/VerseDots.tsx` | Preserve accurate verse mapping and continuous identity between scale and speaker views |
| `components/story/ChapterRidge.tsx` | Recompose chapter data into the contents spread |
| `components/Onboarding.tsx` and `onboarding/CardShell.tsx` | Folio presentation for the existing optional personal questions |
| `App.tsx` and `lib/store.ts` | Continuous handoff, explicit first-run/replay behavior, resume state, and correct exit destination |
| `i18n/strings.ts` and story response rendering | All new labels and editorial copy in the five supported languages |
| `index.css` and illustration assets | Scoped material tokens, responsive layouts, motion preferences, and book styling |

Potential new presentation components: `CinematicEntrance`, `SceneToBookTransition`, `ManuscriptBook`, `VerseSpread`, `ContentsSpread`, and `BookNavigation`. Final component boundaries should follow the transition prototype.

### Existing implementation details to address

- The keyed story subtree currently remounts between beats. The verse field must actually persist between spreads II and III for its transformation to work.
- Opening-story body copy currently comes directly from the response; translating only headings leaves a mixed-language page.
- Tamil, Telugu, and Malayalam currently have partial interface translations, while the question cards fall back to English. Finish localization of this journey rather than treating a language picker as complete support.
- The current story waits on corpus loading with a blank surface. Use a visible book state and a bounded loading path.
- Preserve `fromCollection` checks. Missing live data must never become invented counts or a misleading zero-filled visualization.
- Persist the active spread explicitly if resume is promised. Closing, skipping, replaying, and completing are distinct events.

The ElevenLabs integration is outside this visual rework. A later Listen action in the book should generate speech only when requested, identify which text it reads, and reuse the existing playback infrastructure. Sound must never be required to understand the opening.

## 10. Performance, accessibility, and recovery

- Serve a complete compressed poster immediately; defer secondary artwork and optional motion until the primary action and text work.
- Starting budgets: first poster at or below 350 KB mobile / 600 KB desktop; initial decorative media below 1.5 MB mobile / 2.5 MB desktop. These are targets to measure, not claims about current performance.
- Pause animation in background tabs and off-screen sections. Avoid animating blur across a full viewport.
- The entrance settles within about 4.5 seconds. Provide a motion control for any continued ambient effect; remember the choice.
- Reduced motion gets the same artwork, text, and narrative with static frames and short crossfades.
- Start silent. Any later ambient audio requires an explicit Sound control; do not spend TTS credits on automatic introductory narration.
- Keep 44 px touch targets, visible keyboard focus, semantic headings, selectable verse text, and tested contrast.
- Test 360/390 px phones, a 1366×768 laptop, a large desktop, 200% zoom, all five language selections, and longer text.
- If story data fails, present a readable retry/continue state. If only statistics are unavailable, omit those spreads while retaining available source-backed passages.
- If artwork fails, preserve text, controls, and the book route. Never leave a black canvas or block Begin reading.

## 11. Implementation sequence and reviewable deliverables

1. **Art direction and storyboard.** Produce separate, readable still compositions for the desktop hero, portrait hero, transition midpoint, first verse spread, contents spread, and one personal-question folio. Evaluate these against this plan before final UI work.
2. **Signature-transition prototype.** Build a small working entrance-to-first-spread sequence using accepted artwork. Review a recording at normal speed on desktop and mobile; the continuous transformation is the primary proof.
3. **Book and data integration.** Build the six spreads, keep accurate corpus values, implement navigation and resume behavior, and integrate full-script typography.
4. **Onboarding and landing continuity.** Carry the book into the optional personal questions and recompose the supporting landing sections in the same visual language.
5. **Localization and resilient states.** Finish translated journey copy, real overflow behavior, source failure states, image failure states, and reduced motion.
6. **Verification and handoff.** Capture a complete first-visit recording, a return/replay recording, and desktop/mobile stills. Verify the routes, skip/finish choices, keyboard behavior, source accuracy, loading behavior, and production build.

The first meaningful deliverable after this plan is the visual storyboard and transition prototype. The rest of the build follows once the imagery and signature moment demonstrate the intended quality.

## 12. What success looks like

- After seeing the first screen, someone remembers the moment between Krishna and Arjuna and understands that Jeewan helps them read and question the Gita.
- The opening feels deliberately directed even with sound off. It remains compelling as a still image.
- Begin reading visibly carries the same scene into a book; the visitor can describe the transformation without an explanation.
- Shlokas have the prominence and readability of a carefully typeset edition. Source text is never an image or a decorative background.
- Each spread adds a new idea through composition and interaction, rather than repeating a slide template.
- The book works comfortably on a small phone, including long translations and larger text.
- A returning reader can get to the conversation promptly; the dramatic entrance remains an invitation, not an obligation.

This document proposes the direction for review. No new artwork, motion prototype, UI changes, dependency installation, or deployment was performed in this planning pass.
