/* What the voice says. Shared by the page and by the recorder (web/tools/make_voice.py),
 * so a recording is always found by exactly the words it was made from.
 *
 *   Speech.spoken(text)      board text with maths in it, as words: "x² − 1" -> "x squared minus 1"
 *   Speech.lines(lessons)    every line the tutor can say, each one once
 *   Speech.PROMPT            the question for steps that don't have their own
 */
var Speech = (() => {
  'use strict';
  const PROMPT = 'What do you think comes next?';
  // After the right choice: these take turns. After a wrong one first: the last line.
  const PRAISE = ['Yes, exactly.', "That's right.", 'Yes, good thinking.', "That's it, well done."], SECOND_TRY = "Yes, that's the one.";

  /* ---------- Math markup: {top}/{bottom} is a stacked fraction ---------- */
  function parseMarkup(src) {
    const out = []; let plain = '', i = 0;
    const group = from => {
      if (src[from] !== '{') return null;
      let depth = 0, inside = '';
      for (let j = from; j < src.length; j++) {
        const c = src[j];
        if (c === '{') { depth++; if (depth > 1) inside += c; }
        else if (c === '}') { depth--; if (!depth) return [inside, j + 1]; inside += c; }
        else inside += c;
      }
      return null;
    };
    while (i < src.length) {
      const top = src[i] === '{' && group(i), bot = top && src[top[1]] === '/' && group(top[1] + 1);
      if (top && bot) { if (plain) out.push({t: plain}), plain = ''; out.push({n: top[0], d: bot[0]}); i = bot[1]; }
      else plain += src[i++];
    }
    if (plain) out.push({t: plain});
    return out;
  }
  /* ---------- Pronunciation: what the voice reads ---------- */
  // The small characters of exponents and bases in normal size, with signs in words.
  const SMALL = '⁰¹²³⁴⁵⁶⁷⁸⁹ⁿᵐˣʸᵗ₀₁₂₃₄₅₆₇₈₉', NORMAL = '0123456789nmxyt0123456789';
  const small = text => [...text].map((c, i) => c === '⁻' ? (i ? ' minus ' : 'negative ') : c === '⁺' ? ' plus ' : c === 'ᐟ' ? ' over ' : NORMAL[SMALL.indexOf(c)]).join('');
  function spoken(text) {
    let s = parseMarkup(text).map(p => p.t != null ? p.t : `${p.n} over ${p.d}`).join('');
    s = s.replace(/(\d)([√∛])/g, '$1 times $2').replace(/([√∛])\{([^{}]*)\}/g, '$1$2').replace(/√/g, 'the square root of ').replace(/∛/g, 'the cube root of ');
    // log₂ 8 is "log base 2 of 8", and log 50 is "log of 50".
    s = s.replace(/\blog([₀-₉]+)/g, (_, base) => 'log base ' + small(base)).replace(/\b(log|log base \d+)\(([^()]*)\)/g, '$1 of $2')
      .replace(/\b(log base \d+|log)(?: (?=\d|[a-z]\b)|(?=\())/g, '$1 of ');
    // 2⁻³ is "2 to the power of negative 3". Only ² and ³ have their own words, see below.
    s = s.replace(/[⁰¹²³⁴-⁹⁻⁺ᐟⁿᵐˣʸᵗ]+/g, up => up === '²' || up === '³' ? up : ' to the power of ' + small(up));
    // f(3) is "f of 3". From the inside out, so f(g(2)) becomes "f of g of 2".
    for (let old = ''; old !== s;) s = (old = s).replace(/\b([fg])\(([^()]*)\)/g, '$1 of $2');
    // Geometry: "∠A = 60°" is "angle A equals 60 degrees", and the side AB is read letter by letter.
    s = s.replace(/\b[A-Z]{2,4}\b/g, name => [...name].join(' ')).replace(/(\d)π/g, '$1 π').replace(/π(?=[a-z])/g, 'π ');
    for (const [a, b] of [['°',' degrees'],['π','pi'],['∠','angle '],['△','triangle '],[' ≅ ',' is congruent to '],[' ∥ ',' is parallel to '],[' ⊥ ',' is perpendicular to '],[' ≈ ',' is about '],[' ± ',' plus or minus '],['±','plus or minus '],['²',' squared'],['³',' cubed'],[' + ',' plus '],[' − ',' minus '],['−','negative '],[' = ',' equals '],[' < ',' is less than '],[' > ',' is greater than '],[' ≤ ',' is less than or equal to '],[' ≥ ',' is greater than or equal to '],[' · ',' times '],[' × ',' times '],['₁',' 1'],['₂',' 2']]) s = s.split(a).join(b);
    return s.replace(/(\d)ac\b/g, '$1 a c').replace(/(\d)([a-z])(?![a-z])/g, '$1 $2').replace(/ {2,}/g, ' ').trim();
  }

  function lines(lessons) {
    const out = new Set();
    for (const lesson of lessons) for (const segment of lesson.segments) for (const step of segment.steps) {
      if (step.pauseBefore) out.add(spoken(step.prompt || PROMPT));
      if (step.choice) for (const line of [step.choice.why, ...PRAISE, SECOND_TRY]) out.add(spoken(line));
      for (const beat of step.beats) out.add(beat.speech || spoken(beat.say));
    }
    return [...out];
  }

  return {PROMPT, PRAISE, SECOND_TRY, spoken, lines};
})();
if (typeof module !== 'undefined' && module.exports) module.exports = Speech;
