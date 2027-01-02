/* The notes sheet: turns finished boards into a PDF to print, two boards on a page.

   There is no background at all, so the paper stays white and only the writing uses ink.
   It works in three steps:
     block()  one board: its pen strokes (from ink.js) and the explanation of each step (`recap` in the lesson files)
     pages()  puts two blocks on every page, with a line of text at the top
     pdf()    writes the pages down as a PDF file
   Everything is measured in points: 72 are an inch, and (0, 0) is the top left corner. */
const Sheet = (() => {
  const ink = typeof Ink !== 'undefined' ? Ink : require('./ink.js');

  const PAPER = {w: 612, h: 792};                    // US Letter. On A4 the printer's "fit to page" does the rest.
  const MARGIN = 40, HEAD = 26, GAP = 26;            // HEAD: room for the line at the top. GAP: between the two boards
  const PER_PAGE = 2;
  const SMALL = 9, LINE = 11.6;                      // size of the explanations, and from one line to the next
  const BOARD = {w: 1780, h: 1000, portrait: false}; // always the wide board, whatever the screen looks like
  // The marker colours of the whiteboard (red, green, blue from 0 to 1), also if the lesson was done on the chalkboard.
  const COLORS = {ink: [0, 0, 0], blue: [.14, .31, .68], red: [.75, .21, .18], green: [.12, .52, .33], muted: [.42, .42, .42], line: [.75, .75, .75]};

  /* ---------- Printed text ----------
     Helvetica is built into every PDF reader, so no font has to go into the file. These are the widths of
     its letters from the space to ~, in thousandths of the text size. */
  const WIDTHS = {
    plain: [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584],
    bold: [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584],
  };
  // Signs outside plain ASCII: [their number in the font, their width].
  const EXTRA = {'×': [0xd7, 584], '·': [0xb7, 278], '¹': [0xb9, 333], '²': [0xb2, 333], '³': [0xb3, 333], '÷': [0xf7, 584], '±': [0xb1, 584], '°': [0xb0, 400]};
  // Helvetica has no −, ≤, ≥ and √. The Symbol font does, but it looks different in every PDF reader. So these are drawn as
  // lines (in parts of the text size, y up), with the letter from Symbol invisibly on top: searching and reading aloud still work.
  const SYMBOL = {'−': [0x2d, 584], '≤': [0xa3, 584], '≥': [0xb3, 584], '√': [0xd6, 549],
    'π': [0x70, 549], '∠': [0xd0, 600], '△': [0x44, 612], '≈': [0xbb, 549], '≅': [0x40, 549], '∥': [0x7c, 400], '⊥': [0x5e, 600]};
  const SIGNS = {'√': [[.03, .3, .12, .35, .25, -.02, .42, .74, .55, .74]], '−': [[.07, .345, .51, .345]], '≤': [[.51, .58, .08, .385, .51, .19], [.08, .05, .51, .05]], '≥': [[.07, .58, .5, .385, .07, .19], [.07, .05, .5, .05]],
    'π': [[.04, .46, .12, .5, .52, .5], [.19, .5, .18, .2, .12, .01], [.37, .5, .36, .1, .41, .01, .48, .03]], '∠': [[.48, .62, .07, .02, .55, .02]], '△': [[.3, .66, .05, .02, .56, .02, .3, .66]],
    '≈': [[.05, .4, .15, .47, .27, .42, .39, .37, .5, .44], [.05, .22, .15, .29, .27, .24, .39, .19, .5, .26]], '≅': [[.05, .55, .15, .62, .27, .57, .39, .52, .5, .59], [.05, .36, .5, .36], [.05, .18, .5, .18]],
    '∥': [[.18, .66, .1, 0], [.31, .66, .23, 0]], '⊥': [[.3, .62, .3, .02], [.05, .02, .55, .02]]};

  // Exponents and bases: a normal letter, printed smaller and higher or lower. {small letter: [normal letter, how far up]}
  const TINY = 0.6, SHIFTED = {};
  [...'⁰⁴⁵⁶⁷⁸⁹⁻⁺ᐟⁿᵐˣʸᵗ'].forEach((c, i) => SHIFTED[c] = ['0456789−+/nmxyt'[i], 0.3]);
  [...'₀₁₂₃₄₅₆₇₈₉ₐ'].forEach((c, i) => SHIFTED[c] = ['0123456789a'[i], -0.14]);

  const known = ch => (ch >= ' ' && ch <= '~') || !!EXTRA[ch] || !!SYMBOL[ch] || !!SHIFTED[ch];
  const letter = (ch, bold) => SHIFTED[ch] ? letter(SHIFTED[ch][0], bold) * TINY : (SYMBOL[ch] || EXTRA[ch] || [0, WIDTHS[bold ? 'bold' : 'plain'][ch.charCodeAt(0) - 32]])[1] || 0;
  const PIECES = (ONE => new RegExp(`[${ONE}]|[^${ONE}]+`, 'g'))([...Object.keys(SIGNS), ...Object.keys(SHIFTED)].join(''));
  const textWidth = (text, size, bold) => [...text].reduce((sum, ch) => sum + letter(ch, bold), 0) * size / 1000;

  // Breaks a text into lines. Never inside a formula: there the spaces around a sign don't count as places to break.
  const joined = text => text.replace(/ ?([−+=<>≤≥×·÷±≈≅∥⊥]) /g, m => m.replace(/ /g, '\u00a0'));
  function wrap(text, size, width) {
    const lines = [''];
    for (const word of joined(text).split(' ')) {
      const last = lines[lines.length - 1], longer = last ? last + ' ' + word : word;
      if (last && textWidth(longer.replace(/\u00a0/g, ' '), size) > width) lines.push(word); else lines[lines.length - 1] = longer;
    }
    // No single word on the last line: it gets company from the line above.
    const n = lines.length - 1, cut = n ? lines[n - 1].lastIndexOf(' ') : -1;
    if (cut > 0 && !lines[n].includes(' ')) { lines[n] = lines[n - 1].slice(cut + 1) + ' ' + lines[n]; lines[n - 1] = lines[n - 1].slice(0, cut); }
    return lines.map(l => l.replace(/\u00a0/g, ' '));
  }

  /* ---------- One board ----------
     Returns {strokes: [{pts, width, color}], texts: [{x, y, text, size, bold, color}]} inside the given box. */
  function block(segment, {look = 0, take = 0}, box) {
    const texts = [], strokes = [];

    // The explanations below the board: in two columns, or right across if there's only one (the rule).
    const steps = segment.steps.map((s, i) => ({...s, n: i})).filter(s => s.recap), two = steps.length > 1;
    const colGap = 22, colW = two ? (box.w - colGap) / 2 : box.w, indent = 12;
    const notes = steps.map(s => ({head: s.title, n: s.n, lines: wrap(s.recap.replace(/∛/g, '³√'), SMALL, colW - (s.n ? indent : 0))}));
    const height = list => list.reduce((sum, n) => sum + (n.lines.length + 1) * LINE + 4, 0);
    let split = notes.length;                         // how many go into the left column: as even as possible
    if (two) for (let i = 1, best = Infinity; i <= notes.length; i++) { const tall = Math.max(height(notes.slice(0, i)), height(notes.slice(i))); if (tall < best) { best = tall; split = i; } }
    const columns = [notes.slice(0, split), notes.slice(split)], noteH = Math.max(...columns.map(height));

    // The board, as big as the rest allows. Doodles and margin notes stay out; circles and ticks belong to the math.
    const board = ink.layoutSegment(segment, {...BOARD, look, take});
    const all = [board.title, ...board.items, ...board.sketches, ...board.badges, ...board.marks].flatMap(t => t.ink.strokes);
    const b = ink.bounds(all), room = box.h - noteH - 12, k = Math.min(box.w / b.w, room / b.h);
    const dx = box.x + (box.w - b.w * k) / 2 - b.x * k, dy = box.y - b.y * k;
    for (const s of all) strokes.push({color: s.color, width: Math.max(.35, s.width * k), pts: s.pts.map((v, i) => v * k + (i % 2 ? dy : dx))});

    columns.forEach((list, c) => {
      let y = box.y + b.h * k + 12 + LINE;
      const x = box.x + c * (colW + colGap);
      for (const {head, n, lines} of list) {
        if (n) texts.push({x, y, text: String(n), size: SMALL, bold: true, color: 'green'});
        const left = x + (n ? indent : 0);
        texts.push({x: left, y, text: head, size: SMALL, bold: true, color: 'ink'});
        for (const text of lines) texts.push({x: left, y: y += LINE, text, size: SMALL, color: 'ink'});
        y += LINE + 4;
      }
    });
    return {strokes, texts, scale: k, bottom: box.y + b.h * k + 12 + noteH};
  }

  /* ---------- The pages ----------
     picks: which boards, as [{index, look, take}]: the part of the lesson, and which of its drawings were on the board. */
  function pages(lesson, picks, {topic = ''} = {}) {
    const count = Math.ceil(picks.length / PER_PAGE), w = PAPER.w - 2 * MARGIN, h = (PAPER.h - 2 * MARGIN - HEAD - GAP * (PER_PAGE - 1)) / PER_PAGE;
    return Array.from({length: count}, (_, p) => {
      const blocks = picks.slice(p * PER_PAGE, (p + 1) * PER_PAGE).map((pick, i) =>
        block(lesson.segments[pick.index], pick, {x: MARGIN, y: MARGIN + HEAD + i * (h + GAP), w, h}));
      const right = `Chalkwise · page ${p + 1} of ${count}`;
      return {
        blocks,
        strokes: [...blocks.slice(1).map((_, i) => { const y = MARGIN + HEAD + (i + 1) * (h + GAP) - GAP / 2; return {color: 'line', width: .5, pts: [MARGIN, y, PAPER.w - MARGIN, y]}; }),
          ...blocks.flatMap(b => b.strokes)],
        texts: [
          {x: MARGIN, y: MARGIN + 8, text: (topic ? topic + ': ' : '') + lesson.title, size: 10, bold: true, color: 'ink'},
          {x: PAPER.w - MARGIN - textWidth(right, SMALL), y: MARGIN + 8, text: right, size: SMALL, color: 'muted'},
          ...blocks.flatMap(b => b.texts)],
      };
    });
  }

  /* ---------- The PDF file ----------
     A PDF is a list of numbered objects, then a table that says at which byte each of them starts.
     Its y axis points up, so every y is turned around. */
  const num = v => String(Math.round(v * 100) / 100);
  const bytes = text => Uint8Array.from(text, c => c.charCodeAt(0));

  function drawing({strokes, texts}) {
    const out = ['1 J 1 j'];                          // round ends and corners, like a marker
    const colour = (name, op) => COLORS[name in COLORS ? name : 'ink'].map(num).join(' ') + ' ' + op;
    let color = '', width = '';
    for (const s of strokes) {
      if (s.color !== color) out.push(colour(color = s.color, 'RG'));
      if (num(s.width) !== width) out.push((width = num(s.width)) + ' w');
      let d = '';
      for (let i = 0; i < s.pts.length; i += 2) d += `${num(s.pts[i])} ${num(PAPER.h - s.pts[i + 1])} ${i ? 'l' : 'm'} `;
      if (s.pts.length === 2) d += `${num(s.pts[0])} ${num(PAPER.h - s.pts[1])} l `;   // a dot
      out.push(d + 'S');
    }
    for (const t of texts) {
      let x = t.x;
      out.push(colour(t.color, 'rg'), colour(t.color, 'RG'), `${num(t.size * (t.bold ? .11 : .07))} w`);
      // Pieces that are printed the same way: signs one by one, small letters one by one, and everything between them.
      for (const part of t.text.match(PIECES) || []) {
        const [piece, up] = SHIFTED[part] || [part, 0], size = up ? t.size * TINY : t.size, y = PAPER.h - t.y + up * t.size;
        const sign = SIGNS[piece], codes = [...piece].map(ch => String.fromCharCode((SYMBOL[ch] || EXTRA[ch] || [ch.charCodeAt(0)])[0])).join('');
        for (const line of sign || []) out.push(line.map((v, i) => i % 2 ? num(y + v * size) + (i > 1 ? ' l' : ' m') : num(x + v * size)).join(' ') + ' S');
        out.push(`BT ${sign ? 3 : 0} Tr /${sign ? 'S' : t.bold ? 'B' : 'F'} ${num(size)} Tf ${num(x)} ${num(y)} Td (${codes.replace(/[\\()]/g, '\\$&')}) Tj ET`);
        x += textWidth(piece, size, t.bold);
      }
    }
    return out.join('\n');
  }

  // Makes the file. deflate: a function that packs bytes (zlib), which makes the file about four times smaller. Optional.
  async function pdf(list, {title = 'Notes', deflate = null} = {}) {
    const objects = [], add = (head, stream) => objects.push({head, stream});
    const kids = list.map((_, i) => `${7 + i * 2} 0 R`).join(' ');
    add('<</Type/Catalog/Pages 2 0 R>>');
    add(`<</Type/Pages/Count ${list.length}/Kids[${kids}]>>`);
    add('<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>');
    add('<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold/Encoding/WinAnsiEncoding>>');
    add('<</Type/Font/Subtype/Type1/BaseFont/Symbol>>');
    add(`<</Title(${title.replace(/[^ -~]/g, '').replace(/[\\()]/g, '\\$&')})/Creator(Chalkwise)>>`);
    for (const [i, page] of list.entries()) {
      add(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${PAPER.w} ${PAPER.h}]/Resources<</Font<</F 3 0 R/B 4 0 R/S 5 0 R>>>>/Contents ${8 + i * 2} 0 R>>`);
      const plain = bytes(drawing(page)), packed = deflate ? await deflate(plain) : null, data = packed || plain;
      add(`<</Length ${data.length}${packed ? '/Filter/FlateDecode' : ''}>>`, data);
    }
    const parts = [], starts = [];
    let size = 0;
    const write = part => { const b = typeof part === 'string' ? bytes(part) : part; parts.push(b); size += b.length; };
    write('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
    objects.forEach(({head, stream}, i) => {
      starts.push(size);
      write(`${i + 1} 0 obj\n${head}\n`);
      if (stream) { write('stream\n'); write(stream); write('\nendstream\n'); }
      write('endobj\n');
    });
    const table = size;
    write(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${starts.map(s => String(s).padStart(10, '0') + ' 00000 n \n').join('')}`);
    write(`trailer\n<</Size ${objects.length + 1}/Root 1 0 R/Info 6 0 R>>\nstartxref\n${table}\n%%EOF\n`);
    const file = new Uint8Array(size);
    let at = 0;
    for (const p of parts) { file.set(p, at); at += p.length; }
    return file;
  }

  return {pages, pdf, wrap, textWidth, known, PAPER, MARGIN, PER_PAGE};
})();
if (typeof module !== 'undefined' && module.exports) module.exports = Sheet;
