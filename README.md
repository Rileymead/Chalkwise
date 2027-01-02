# Chalkwise

A patient math tutor for iPhone and iPad. It writes each problem on a virtual
whiteboard (a chalkboard in Dark Mode) while it talks, and stops before every
major step to ask *"What do you think comes next?"*.

Built for the 2027 Swift Student Challenge: SwiftUI, Apple frameworks only,
fully offline, English.

**Status:** prototype. Three classes are complete. Algebra: linear equations, slope,
factoring quadratics, inequalities and systems of equations. Algebra 2: functions, the
quadratic formula, complex numbers, exponents and roots, and logarithms. Geometry: angles,
congruent triangles, similar triangles, the Pythagorean theorem and circles. Each topic has
a basic problem, the rule, and two harder problems. The other six classes show as
"Coming soon".

## Try it

1. Open `Chalkwise.xcodeproj` in Xcode 27.
2. Pick the **Chalkwise** scheme and an iPhone or iPad simulator, then press **⌘R**.
3. Tap **Algebra** → **Linear equations**. The basic problem takes about two minutes.
4. When the note asks *"What do you think comes next?"*, think, then tap it (or anywhere on the board).
5. Try the controls: subtitles, mute, pause, replay step, and speed (0.75×–1.5×).
6. Switch the simulator to Dark Mode (**⇧⌘A**) to see the chalkboard.

Run the tests with **⌘U**. To build on a device, choose your team under
*Signing & Capabilities*.

## Try it in a browser (no Xcode needed)

`web/index.html` is a browser version of the same app: the same lesson files and
the same playback state machine, ported to JavaScript. Open the file in Safari or
Chrome. After changing a lesson, rebuild it with `python3 web/build.py`.

- **Voices.** A man and a woman, recorded once with the open Kokoro voice model (Apache 2.0) and kept
  in `web/audio/`, one file per line. After changing a `say` or `prompt`, run
  `web/tools/make_voice.py` (its first lines say how): it records only what is new. A line
  without a recording is read by the device's own voice.
- **Putting it online.** `web/build.py` also joins the recordings into one file per problem and
  voice, in `web/packs/` (not in git), because an online page may only have 512 files. Upload
  `index.html` and `packs/`. The page fetches a problem's file and cuts out each line.
- **Pen and voice.** Each thing is written when the tutor says it. The lesson files say which
  words belong to which writing (see *Timing* below), and `voice.json` knows where each
  recording pauses. `web/timing.js` turns that into a schedule for the one pen. If a sentence
  is too short for all its writing, the pen starts a little earlier or writes faster.
- **Questions.** Before a step the tutor asks what comes next. After 2 quiet seconds
  (`THINK_TIME` in `web/template.html`) two sticky notes appear: one right, one common mistake.
  A wrong pick is crossed out and explained, then you pick the other one. See *Choices* below.
- **Speed.** The slider goes from 0.5× to 2× and works in the middle of a sentence.
- **Fonts.** The printed letters (buttons, subtitles) come from `web/fonts/` and are built into the page,
  so opening `index.html` needs no internet.
- **Handwriting.** `web/ink.js` writes every letter as pen strokes. Common characters have
  a few shapes (`OTHER`), and each one is bent, tilted and sized a little differently.
  `MESS` sets how much: 0 is neat, 1 is natural, 1.6 is loose.
- **Looks.** Every replay is written by hand again and shows the next set of sketches
  (see *Sketches* below).
- **Tests.** `node --test web/tests/` (a few seconds) and `node web/tests/e2e.mjs`, which
  plays every lesson in a real browser (add `--part 1/2` and `--part 2/2` to split it).

## How it's put together

```
Chalkwise/
├── App/ChalkwiseApp.swift       RootView: loads lessons, picks the theme, navigation
├── Model/                       Plain Swift data (no UI): Lesson, BoardItem, Curriculum,
│                                MathMarkup (fractions), Pronunciation, LessonValidation
├── Content/
│   ├── LessonLibrary.swift      Loads the JSON below from the app bundle
│   └── Lessons/                 curriculum.json + one lesson-<id>.json per concept
├── Playback/
│   ├── LessonPlayer.swift       The state machine that plays a lesson
│   ├── Narrator.swift           Protocol: "speak this, tell me your progress"
│   ├── SpeechNarrator.swift     AVSpeechSynthesizer voice (offline)
│   └── SilentNarrator.swift     Keeps time when muted
├── Board/                       The look: theme, background, sketchy shapes,
│                                handwritten reveal, math text, graph
└── Screens/                     Home, concepts, lesson, controls, cards
ChalkwiseTests/                  Swift Testing, in SETT format
```

### 1. Lessons are data

A lesson is **Segments → Steps → Beats**:

```json
{
  "pauseBefore": true,
  "prompt": "How could we check that 4 is right?",
  "beats": [
    { "say": "We check by putting 4 back in, everywhere we saw x.",
      "write": { "math": "2(4) + 3 = 11" } }
  ]
}
```

- A **beat** is one sentence (`say`, spoken and shown as a subtitle) plus, optionally,
  one thing written on the board while it is said (`write`).
- A **step** groups beats. `pauseBefore: true` makes the tutor stop and ask
  `prompt` (default: *"What do you think comes next?"*) until the learner taps.
- A **segment** is `basic`, `rule` or `challenge`. Each starts on a clean board.

Board items: `math`, `answer` (circled), `note` (margin note), `text`, `rule`
(boxed) and `graph`. Write `{top}/{bottom}` for a stacked fraction, and `<`, `>`, `≤`, `≥`
for inequalities. An answer with two parts is written `x = 2, y = 3`, and one with two
solutions `x = 1 or x = 4`. A square root is `√49`, or `√{x + 1}` if more than a number is under it
(also inside a fraction: `{−b ± √{b² − 4ac}}/{2a}`). A cube root is `∛27` or `∛{x + 1}`.
Exponents and log bases are small characters: `2⁻³`, `xᵐ⁺ⁿ`, `27²ᐟ³` (copy the raised slash
`ᐟ` from here), `log₂ 8`. A log without a base has base 10. `i` is the imaginary unit.

If the solutions are complex numbers, list them in `verify`: `"solutions": ["3i", "−3i"]`.
The tests then put each one in for x.

Geometry has `°`, `π`, `∠`, `△`, `≅`, `∥`, `⊥` and `≈` (right if the number after it is rounded
correctly). Capital letters in a row are one name, so a side or an angle can have a value in
`verify`: `"cases": [{ "AB": 5, "∠A": 60 }]`. Statements like `AB ∥ CD` go into a `text` item.

A lesson with functions says in `verify` what they do, so the tests can work out lines
like `f(4) = 11`: `"verify": { "cases": [{ "x": 4 }], "functions": { "f": "2x + 3" } }`.

#### Sketches

A beat can also have a `draw`: a small picture the pen draws while the sentence
is said (after `write`, if the beat has both). Only the browser version shows
sketches; the iOS app skips them. So a sentence must make sense without its picture.

```json
{ "say": "Think of the equals sign as a balance.",
  "draw": {
    "id": "scale",
    "size": [640, 300],
    "alt": "A level balance scale with a box marked x on the left.",
    "shapes": [
      { "line": [40, 130, 600, 130] },
      { "poly": [320, 134, 372, 230, 268, 230], "closed": true },
      { "rect": [110, 56, 72, 72], "color": "blue" },
      { "label": "x", "at": [146, 92], "color": "blue" }
    ] } }
```

How to make one:

1. **Pick a `size`**, `[width, height]`. That is your drawing paper: `0,0` is the
   top left corner and y grows *downwards*. The widest that fits is about 640. The
   board makes room for the picture and shrinks it if needed.
2. **List the `shapes`** in the order a teacher would draw them:

   | Shape | Numbers |
   |---|---|
   | `line` | `[x1, y1, x2, y2]` |
   | `arrow` | the same, or more points for a bent arrow. `"both": true`: a head on each end |
   | `rect` | `[x, y, width, height]` |
   | `circle`, `ellipse` | `[centre x, centre y, radius]`, `[centre x, centre y, radius x, radius y]` |
   | `arc` | `[centre x, centre y, radius, from, to]` in degrees: 0 is right, 90 is up |
   | `poly` | `[x1, y1, x2, y2, ...]` with straight sides. `"closed": true` joins the ends |
   | `curve` | `[x1, y1, x2, y2, ...]`, a smooth line through the points |
   | `label` | the text, plus `"at": [x, y]` for its middle. `"size"` is 40 if you leave it out |

   Any shape can have a `color` (`ink`, `blue`, `red`, `green` or `muted`) and
   `"dashed": true`. Closed shapes can have `"hatch": true` to fill them with
   slanted lines (don't put a label on top: it gets hard to read).
3. **Describe it in `alt`**, one sentence for people who can't see the picture.
4. **Build it up.** Give the sketch an `id`. A later beat in the same segment can
   add to it with `"draw": { "into": "scale", "alt": "...", "shapes": [...] }`, using
   the same coordinates. That is how the 3 weights on each side get crossed out.

5. **Draw it another way.** `draw2` and `draw3` work just like `draw`, but belong to the
   second and third look. Replaying a part shows the next look. Give every look its own ids.

**Doodles** are the small extras in the margin: `"doodle": { "star": "ans" }`, where `ans`
is the `id` of something on the board. There are `star`, `smile`, `bang` (!!), `rays`,
`wave` (a wavy line below) and `note`, which adds a `"text"` with an arrow. A list gives
each look its own. A doodle finds its own free spot, and is left out if there is none.

**Choices.** A step with `"pauseBefore": true` asks a question first. Its `choice` has the two notes:

```json
"pauseBefore": true,
"choice": {
  "right": "Subtract 3 from both sides",
  "wrong": "Add 3 to both sides",
  "why": "Adding 3 would give 2x + 6, so there would still be a number next to 2x. To undo plus 3, we need the opposite."
}
```

- `right` should be what the step then does. `wrong` works best as a mistake people really make.
- `why` is what the tutor says after the wrong pick. Explain that mistake, without reading out the answer.
- The sides change by themselves, so `right` isn't always on the left.
- Fractions work like everywhere else: `"{2 − 5}/{4 − (−2)}"`.
- After changing `why`, record it with `web/tools/make_voice.py`. The praise is in `web/speech.js` (`PRAISE`).
- Without a `choice`, the question waits for a tap on the board, as in the iPhone app.

**Timing.** Without help the pen starts when the sentence starts. Add `when` to a beat to make
it wait for certain words of `say`:

```json
"say": "4 divided by 2 is 2. For every 1 step across, the line goes up 2.",
"when": {"write": [["2", "is 2"]], "draw": [[0, "For every 1 step"], [2, "goes up 2"]]},
"write": { "answer": "m = 2" }
```

- `"write": [["2", "is 2"]]` writes `m =` right away, and the `2` when the tutor says "is 2".
  List as many pairs as you like, in the order they are written and said.
- `"draw": [[0, "..."], [2, "..."]]` does the same for a sketch. The numbers count its shapes,
  and the first one is 0. `draw2` and `draw3` have their own times.
- For a graph, the parts are `first` and `second` (the points), `line`, `run` and `rise`.
- One piece of text instead of a list is enough if the whole thing can wait for the same words:
  `"mark": "Both sides match"`. Ticks and doodles come at the end if you say nothing.

The words must be copied exactly from `say`. The tests tell you if they aren't. The iPhone app
ignores `when` for now.

Keep it to a few big shapes and short labels, and check every number against the
problem. Then run `python3 web/build.py` and `node --test web/tests/`: the tests
tell you if a shape is misspelled, sticks out, or doesn't fit on the board.

**To add a concept:** add `Content/Lessons/lesson-<id>.json`, then set
`"lesson": "<id>"` on the concept in `curriculum.json`. No Swift changes are needed.
The tests then check its structure and every math line automatically.

### 2. `LessonPlayer`: the position is the only state

The player stores *where* it is (segment, step, beat, and how far through the
sentence the voice is). The board is **computed** from that position: earlier
beats are fully written, the current one is partly written. "Replay step" just
moves the position back, so the board can't drift out of sync with the voice.

```
start → narrating → (sentence ends) → next beat …
                   ↘ next step pauses? → waitingForTap → (tap) → narrating
                   ↘ no steps left     → segmentFinished
```

### 3. Voice and writing stay in sync

`AVSpeechSynthesizer` tells its delegate which word it is about to speak.
`SpeechNarrator` turns that into a 0…1 fraction, and `HandwrittenReveal` uses it
to wipe the line in from left to right, so the pen keeps pace with the voice.
When muted, `SilentNarrator` produces the same events on a timer. Each `speak`
carries a token, so late events from cancelled speech are ignored.

`Pronunciation` rewrites subtitles for the voice ("2x" → "2 x", "x²" → "x squared",
"{4}/{2}" → "4 over 2"). A beat can also set `"speech"` to override it.

### 4. The look

`BoardTheme` holds every colour and font. Light Mode is a whiteboard (blue, red
and green markers, *Noteworthy*); Dark Mode is a slate chalkboard (white, yellow
and mint chalk, *Chalkboard SE*). Both fonts ship with iOS. Outlines are drawn
with a seeded wobble (`SketchyRect`), so they look hand-drawn but never jitter.
On iPad the lesson outline becomes a sidebar. Reduce Motion swaps the writing
animation for a fade.

## Tests (SETT)

Every test is laid out as **Setup · Execute · Test · Teardown**.

- **MathCheckTests** evaluates every `math`/`answer` line exactly as written on the
  board, using each problem's `verify` values. Equations must balance, rewritten
  expressions must equal the original, factorings must expand back, and slopes
  must match their plotted points. A deliberate typo (for example `2x = 9`) fails.
  Every line of an inequality must be true for exactly the same numbers as its answer
  (list some that work and some that don't in `verify`), and a system must have its
  answer as the only solution. A quadratic must have exactly the two solutions in its answer.
- **LessonDataTests** covers the curriculum order, "Coming soon" states, lesson
  structure, JSON decoding, fraction markup and pronunciation.
- **LessonPlayerTests** drives `LessonPlayer` with a fake narrator: pauses, taps,
  replay, mute, speed, stale events, and every real lesson played end to end.

## Submitting

Zip the folder that contains `Chalkwise.xcodeproj`, leaving out build output:

```bash
zip -r Chalkwise.zip Chalkwise.xcodeproj Chalkwise ChalkwiseTests README.md -x "*.DS_Store" -x "*xcuserdata*"
```
