/* When the pen writes what, so the writing appears as the tutor says it.
 *
 * A beat can say when its parts are written, with "when":
 *
 *   "say":   "4 divided by 2 is 2. So the slope is 2.",
 *   "when":  { "write": [["2", "is 2"]], "doodle": "the slope" },
 *   "write": { "answer": "m = 2" }
 *
 *   "write": "some words"                          the pen starts when the voice gets to these words
 *   "write": [["part", "words"], ["part", "words"]]  each part of the line waits for its own words, in order.
 *                                                  What comes before the first part is written right away
 *   "draw", "draw2", "draw3"                       the same for sketches. A part is the number of a shape:
 *                                                  [[0, "words"], [3, "words"]], where 0 is the first shape
 *   "mark", "doodle"                               words
 *   For a graph the parts are: first, second (the points), line, run, rise.
 *
 * Without "when" the pen starts right away. Ticks and doodles come at the end of the sentence.
 *
 *   Timing.clock(speech, seconds, pauses) -> {at(char), char(second)}   where the voice is in the text
 *   Timing.plan(parts, clock, say, speech, seconds, pen) -> {id: [{t0, t1, p0, p1}]}
 *   Timing.progress(pieces, second) -> 0..1             how far a part should be written by then
 */
var Timing = (() => {
  'use strict';
  const QUIET_START = 0.1, QUIET_END = 0.2;      // silence at the ends of every recording
  const LAST = 0.12;                             // the pen is done this long before the sentence ends

  // How long a character takes to say, compared to a letter. "7" is a whole word.
  const weight = ch => /\d/.test(ch) ? 4 : /[,;:]/.test(ch) ? 3 : /[.?!]/.test(ch) ? 7 : 1;

  /* pauses: the silences found in the recording, [[char, from, to], ...], where char is the punctuation
     mark they belong to. Between two pauses the voice moves on evenly. */
  function clock(speech, seconds, pauses = []) {
    const known = pauses.length > 0, sum = [0];
    for (const ch of speech) sum.push(sum[sum.length - 1] + (known && /[^\w\s]/.test(ch) ? 1 : weight(ch)));
    const knots = [[0, Math.min(QUIET_START, seconds / 4)]];
    for (const [char, from, to] of pauses) knots.push([sum[char], from], [sum[char + 1], to]);
    knots.push([sum[speech.length], Math.max(seconds - QUIET_END, seconds * 0.7)]);
    const between = (v, a, b) => {               // a: which side of a knot v is on. b: the other side
      let i = 1;
      while (i < knots.length - 1 && knots[i][a] < v) i++;
      const from = knots[i - 1], to = knots[i], size = to[a] - from[a];
      return from[b] + (to[b] - from[b]) * (size > 0 ? Math.min(1, Math.max(0, (v - from[a]) / size)) : 1);
    };
    return {
      at: char => {
        const v = sum[Math.min(speech.length, Math.max(0, char))];
        const pause = pauses.find(([c]) => c + 1 === char || c + 2 === char);   // the word after a pause starts when it is over
        return pause ? pause[2] : between(v, 0, 1);
      },
      char: second => { const v = between(second, 1, 0); let i = 0; while (i < speech.length && (sum[i + 1] <= v + 1e-6 || speech[i] === ' ')) i++; return i; },   // a space belongs to the next word
    };
  }

  // Where the n-th word starts.
  function wordStart(text, n) {
    const words = /\S+/g;
    let m = words.exec(text);
    while (n-- > 0 && m) m = words.exec(text);
    return m ? m.index : text.length;
  }
  const count = text => (text.match(/\S+/g) || []).length;
  // A place in the subtitle, as a place in what the voice reads: "x²" is two words there.
  const heard = (say, at, speech, spoken) => wordStart(speech, count(spoken(say.slice(0, at))));

  // The first place at or after `from` where the words start (not in the middle of a word). -1 if there is none.
  function find(say, words, from = 0) {
    for (let at = say.indexOf(words, from); at >= 0; at = say.indexOf(words, at + 1)) if (!at || !/[\w²]/.test(say[at - 1])) return at;
    return -1;
  }

  /* Cuts a part into pieces: [{from: stroke, words: place in say or null}]. ink.strokes[i].at says what a stroke
     belongs to: the character of the line, the number of the shape, or the name of the graph's part. */
  function cut(ink, cue, say, plain) {
    const pieces = [{from: 0, place: null}];
    if (typeof cue === 'string') { const place = find(say, cue); if (place >= 0) pieces[0].place = place; return pieces; }
    let place = 0, char = 0;
    for (const [key, words] of cue || []) {
      let from;
      if (plain != null) {
        char = plain.indexOf(key, char);
        if (char < 0) return pieces;
        // the arrow of a note is written together with the first words
        from = /^[→\s]*$/.test(plain.slice(0, char)) ? 0 : ink.strokes.findIndex(s => typeof s.at === 'number' && s.at >= char);
        char += 1;
      } else from = ink.strokes.findIndex(s => String(s.at) === String(key));
      const at = find(say, words, place);
      if (from < 0 || at < 0) continue;
      place = at;
      if (from === pieces[pieces.length - 1].from) pieces[pieces.length - 1].place = at; else pieces.push({from, place: at});
    }
    return pieces;
  }

  // Seconds it takes to carry the lifted pen from one place on the board to another: [x, y] and [x, y].
  const lift = (from, to) => Math.min(0.34, Math.max(0.06, Math.hypot(to[0] - from[0], to[1] - from[1]) / 2600));

  /* parts: what the pen does during one sentence, [{id, ink, before (ink written first: a step number), cue, plain, late}].
     There is one pen, so the pieces are put in a row, each as soon as its words are said and the pen is free.
     They all have to be finished when the sentence ends: if there is not enough time, the pen starts earlier or
     writes faster. */
  function plan(parts, clock, {say, speech, spoken, seconds, pen}) {
    const list = [];
    parts.forEach((part, order) => {
      const {ink} = part, before = part.before || 0, all = before + ink.total || 1;
      const edge = i => i <= 0 ? before : i >= ink.strokes.length ? all : before + ink.ends[i - 1];
      const start = i => ink.strokes[i]?.pts.slice(0, 2), stop = i => ink.strokes[i]?.pts.slice(-2);   // pts is [x, y, x, y, ...]
      if (before) list.push({id: part.id, order, badge: true, want: 0, size: before, p0: 0, p1: before / all, from: start(0), to: start(0)});   // it's next to the line
      const pieces = cut(ink, part.cue, say, part.plain);
      let want = 0;
      pieces.forEach(({from, place}, i) => {
        const a = edge(from), b = i + 1 < pieces.length ? edge(pieces[i + 1].from) : all;
        if (place != null) want = Math.max(want, clock.at(heard(say, place, speech, spoken)));
        else if (part.late && !i) want = seconds;
        list.push({id: part.id, order, want, size: b - a, p0: a / all, p1: b / all,
          from: start(from), to: stop(Math.max(0, (pieces[i + 1]?.from ?? ink.strokes.length) - 1))});
      });
    });
    list.sort((a, b) => a.want - b.want || a.order - b.order);   // stable, so a part's own pieces stay in order
    list.forEach((x, i) => {
      const last = list[i - 1], same = last && last.id === x.id && !last.badge;      // moves within one part are in its ink already
      x.takes = x.size / pen + (same || !x.from ? 0 : last ? lift(last.to, x.from) : 0.2);
    });
    const end = seconds - LAST, need = list.reduce((sum, x) => sum + x.takes, 0), k = Math.min(1, end / (need || 1));
    let left = need * k, free = 0;
    const out = {};
    for (const x of list) {
      const takes = x.takes * k;
      x.t0 = Math.max(free, Math.min(x.want, end - left)); x.t1 = x.t0 + takes;
      free = x.t1; left -= takes;
      (out[x.id] ||= []).push({t0: x.t0, t1: x.t1, p0: x.p0, p1: x.p1});
    }
    return out;
  }

  function progress(pieces, second) {
    let p = 0;
    for (const x of pieces || []) if (second > x.t0) p = x.p0 + (x.p1 - x.p0) * Math.min(1, (second - x.t0) / (x.t1 - x.t0));
    return p;
  }

  return {clock, plan, progress, lift, find, cut, heard, count};
})();
if (typeof module !== 'undefined' && module.exports) module.exports = Timing;
