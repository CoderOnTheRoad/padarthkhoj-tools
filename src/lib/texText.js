// ─────────────────────────────────────────────────────────────────────────────
// LaTeX-style text for every plotter (Data Plotter, Free Energy, DOS, PDOS, XRD).
// One engine: parse → lay out → draw on a canvas or on the vector context (SVG/PDF), or write HTML / plain text.
//
//  Text mode (outside $…$) is upright, as LaTeX text; $…$ is math mode: letters italic, digits and \mathrm upright,
//  spacing around + − = < > as in LaTeX. Everywhere:
//   • ~400 symbols: \alpha … \Omega, \pm \times \cdot \leq \approx \propto \rightarrow \rightleftharpoons \partial
//     \nabla \infty \sum \int \hbar \AA \degree \ddagger …
//   • scripts that nest and stack: e^{-E_{a}/k_{B}T}, x_i^2, \Delta G_{N_2}^{\ddagger} (in text mode a script needs
//     braces: _{x}; old projects may keep the short _x rule)
//   • fonts \mathrm \mathit \mathbf \mathsf \mathtt \mathcal \text \textbf \textit \emph \boldsymbol; *italic*, **bold**
//   • accents \hat \bar \overline \tilde \vec \dot \ddot, primes x'; \frac \dfrac \tfrac, \sqrt[n]{}, \overset \underset
//   • \ce{Fe^{3+}} \ce{H2O} (chemistry), \SI{1.25}{eV} \si{kJ.mol^{-1}} \qty \unit \num \ang (units)
//   • spacing \, \; \: \! \quad \qquad ~; \textcolor{red}{…} \color{…}; \tiny … \Huge; \underline \sout
//   • line breaks \\ (and the old \n); escapes \_ \^ \{ \} \$ \* \% \& \# \textbackslash
//  Unknown commands are drawn as typed (texCheck reports them).
// ─────────────────────────────────────────────────────────────────────────────

// ── symbols ──────────────────────────────────────────────────────────────────
const GREEK_LOWER = { alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ', varkappa: 'ϰ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', omicron: 'ο', pi: 'π', varpi: 'ϖ', rho: 'ρ', varrho: 'ϱ', sigma: 'σ', varsigma: 'ς', tau: 'τ', upsilon: 'υ', phi: 'φ', varphi: 'ϕ', chi: 'χ', psi: 'ψ', omega: 'ω', digamma: 'ϝ' };
const GREEK_UPPER = { Alpha: 'Α', Beta: 'Β', Gamma: 'Γ', Delta: 'Δ', Epsilon: 'Ε', Zeta: 'Ζ', Eta: 'Η', Theta: 'Θ', Iota: 'Ι', Kappa: 'Κ', Lambda: 'Λ', Mu: 'Μ', Nu: 'Ν', Xi: 'Ξ', Omicron: 'Ο', Pi: 'Π', Rho: 'Ρ', Sigma: 'Σ', Tau: 'Τ', Upsilon: 'Υ', Phi: 'Φ', Chi: 'Χ', Psi: 'Ψ', Omega: 'Ω', varGamma: 'Γ', varDelta: 'Δ', varTheta: 'Θ', varLambda: 'Λ', varXi: 'Ξ', varPi: 'Π', varSigma: 'Σ', varPhi: 'Φ', varPsi: 'Ψ', varOmega: 'Ω' };
const BIN = { pm: '±', mp: '∓', times: '×', div: '÷', cdot: '·', ast: '∗', star: '⋆', circ: '∘', bullet: '•', oplus: '⊕', ominus: '⊖', otimes: '⊗', oslash: '⊘', odot: '⊙', cup: '∪', cap: '∩', vee: '∨', wedge: '∧', land: '∧', lor: '∨', setminus: '∖', dagger: '†', ddagger: '‡', amalg: '⨿', bigcirc: '◯', diamond: '⋄', triangleleft: '◁', triangleright: '▷', uplus: '⊎', sqcup: '⊔', sqcap: '⊓', wr: '≀' };
const REL = { leq: '≤', le: '≤', geq: '≥', ge: '≥', neq: '≠', ne: '≠', approx: '≈', simeq: '≃', sim: '∼', cong: '≅', equiv: '≡', propto: '∝', ll: '≪', gg: '≫', lesssim: '≲', gtrsim: '≳', leqslant: '⩽', geqslant: '⩾', prec: '≺', succ: '≻', preceq: '⪯', succeq: '⪰', doteq: '≐', asymp: '≍', parallel: '∥', perp: '⊥', mid: '∣', nmid: '∤', in: '∈', notin: '∉', ni: '∋', subset: '⊂', supset: '⊃', subseteq: '⊆', supseteq: '⊇', sqsubseteq: '⊑', sqsupseteq: '⊒', models: '⊨', vdash: '⊢', dashv: '⊣', bowtie: '⋈', smile: '⌣', frown: '⌢', coloneqq: '≔', triangleq: '≜', approxeq: '≊', ncong: '≇', nsim: '≁', nleq: '≰', ngeq: '≱', nless: '≮', ngtr: '≯' };
const ARROW = { rightarrow: '→', to: '→', leftarrow: '←', gets: '←', leftrightarrow: '↔', Rightarrow: '⇒', Leftarrow: '⇐', Leftrightarrow: '⇔', iff: '⇔', implies: '⇒', uparrow: '↑', downarrow: '↓', updownarrow: '↕', Uparrow: '⇑', Downarrow: '⇓', mapsto: '↦', longrightarrow: '⟶', longleftarrow: '⟵', longleftrightarrow: '⟷', Longrightarrow: '⟹', Longleftarrow: '⟸', Longleftrightarrow: '⟺', rightleftharpoons: '⇌', leftrightharpoons: '⇋', rightleftarrows: '⇄', leftrightarrows: '⇆', rightharpoonup: '⇀', rightharpoondown: '⇁', leftharpoonup: '↼', leftharpoondown: '↽', nearrow: '↗', searrow: '↘', swarrow: '↙', nwarrow: '↖', hookrightarrow: '↪', hookleftarrow: '↩', circlearrowleft: '↺', circlearrowright: '↻', leadsto: '⇝', rightrightarrows: '⇉', leftleftarrows: '⇇' };
const MISC = { infty: '∞', partial: '∂', nabla: '∇', hbar: 'ℏ', hslash: 'ℏ', ell: 'ℓ', wp: '℘', Re: 'ℜ', Im: 'ℑ', aleph: 'ℵ', beth: 'ℶ', emptyset: '∅', varnothing: '∅', forall: '∀', exists: '∃', nexists: '∄', neg: '¬', lnot: '¬', angle: '∠', measuredangle: '∡', triangle: '△', square: '□', Box: '□', blacksquare: '■', checkmark: '✓', top: '⊤', bot: '⊥', prime: '′', dprime: '″', backprime: '‵', degree: '°', deg: '°', celsius: '℃', AA: 'Å', aa: 'å', AE: 'Æ', ae: 'æ', OE: 'Œ', oe: 'œ', O: 'Ø', o: 'ø', ss: 'ß', L: 'Ł', l: 'ł', S: '§', P: '¶', copyright: '©', textregistered: '®', texttrademark: '™', pounds: '£', euro: '€', yen: '¥', cent: '¢', textdegree: '°', textmu: 'µ', micro: 'µ', permil: '‰', textperthousand: '‰', minus: '−', ldots: '…', dots: '…', cdots: '⋯', vdots: '⋮', ddots: '⋱', therefore: '∴', because: '∵', sharp: '♯', flat: '♭', natural: '♮', clubsuit: '♣', diamondsuit: '♢', heartsuit: '♡', spadesuit: '♠', dag: '†', ddag: '‡', textbullet: '•', textendash: '–', textemdash: '—', textasciitilde: '~', textbackslash: '\\', textbar: '|', textless: '<', textgreater: '>', lbrace: '{', rbrace: '}', langle: '⟨', rangle: '⟩', lceil: '⌈', rceil: '⌉', lfloor: '⌊', rfloor: '⌋', vert: '|', Vert: '‖', lvert: '|', rvert: '|', lVert: '‖', rVert: '‖', backslash: '\\', imath: 'ı', jmath: 'ȷ', complement: '∁', mho: '℧', Finv: 'Ⅎ', eth: 'ð', diagup: '╱', diagdown: '╲', varpropto: '∝', surd: '√', spadesuitx: '♠', bigstar: '★', lozenge: '◊', textsection: '§', textparagraph: '¶', textdagger: '†', textdaggerdbl: '‡', female: '♀', male: '♂' };
const BIGOP = { sum: '∑', prod: '∏', coprod: '∐', int: '∫', iint: '∬', iiint: '∭', oint: '∮', bigcup: '⋃', bigcap: '⋂', bigoplus: '⨁', bigotimes: '⨂', bigvee: '⋁', bigwedge: '⋀', bigsqcup: '⨆' };
const FUNCS = ['sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh', 'coth', 'exp', 'log', 'ln', 'lg', 'lim', 'liminf', 'limsup', 'max', 'min', 'sup', 'inf', 'det', 'dim', 'ker', 'arg', 'gcd', 'Pr', 'hom', 'erf', 'erfc', 'sgn', 'tr', 'Tr', 'rank', 'mod', 'bmod'];

/** Every symbol command and its character. */
export const TEX_SYMBOLS = Object.freeze({ ...GREEK_LOWER, ...GREEK_UPPER, ...BIN, ...REL, ...ARROW, ...MISC, ...BIGOP });
const BIN_CHARS = new Set(['+', '−', '±', '∓', '×', '÷', '·', '∗', '⋆', '∘', '•', '⊕', '⊖', '⊗', '⊘', '⊙', '∪', '∩', '∨', '∧', '∖', '⨿', '⊎', '⊔', '⊓']);
const REL_CHARS = new Set(['=', '<', '>', ...Object.values(REL), ...Object.values(ARROW), ':']);
const OPEN_CHARS = new Set(['(', '[', '{', '⟨', '|', '‖']);
const SIZES = { tiny: 0.5, scriptsize: 0.7, footnotesize: 0.8, small: 0.9, normalsize: 1, large: 1.2, Large: 1.44, LARGE: 1.728, huge: 2.074, Huge: 2.488 };
const FONT_CMDS = { mathrm: { it: false, bf: false, fam: '' }, textrm: { it: false, bf: false, fam: '' }, text: { it: false, bf: false, fam: '', textMode: true }, mbox: { it: false, fam: '', textMode: true }, textup: { it: false }, textnormal: { it: false, bf: false, fam: '' }, operatorname: { it: false, bf: false, fam: '' },
  mathit: { it: true }, textit: { it: true, textMode: true }, emph: { it: true, textMode: true }, textsl: { it: true }, mathbf: { bf: true, it: false }, textbf: { bf: true, textMode: true }, boldsymbol: { bf: true, it: true }, bm: { bf: true, it: true },
  mathsf: { fam: 'sf', it: false }, textsf: { fam: 'sf', textMode: true }, mathtt: { fam: 'tt', it: false }, texttt: { fam: 'tt', textMode: true }, mathcal: { cal: true }, mathscr: { cal: true }, mathbb: { bb: true }, mathfrak: { it: false } };
const ACCENTS = { hat: 'hat', widehat: 'hat', check: 'check', breve: 'breve', bar: 'bar', overline: 'over', tilde: 'tilde', widetilde: 'tilde', vec: 'vec', overrightarrow: 'vec', overleftarrow: 'lvec', dot: 'dot', ddot: 'ddot', dddot: 'dddot', acute: 'acute', grave: 'grave', mathring: 'ring', underline: 'under', underbar: 'under', sout: 'strike', st: 'strike', cancel: 'cancel' };
const SPACES = { ',': 0.167, thinspace: 0.167, ':': 0.222, '>': 0.222, medspace: 0.222, ';': 0.278, thickspace: 0.278, '!': -0.167, negthinspace: -0.167, quad: 1, qquad: 2, enspace: 0.5, ' ': 0.25, space: 0.25 };
const IGNORE = new Set(['left', 'right', 'middle', 'big', 'Big', 'bigg', 'Bigg', 'bigl', 'bigr', 'Bigl', 'Bigr', 'biggl', 'biggr', 'Biggl', 'Biggr', 'displaystyle', 'textstyle', 'scriptstyle', 'limits', 'nolimits', 'relax', 'noindent', 'centering', 'protect', 'ensuremath', 'mathstrut', 'strut', 'nonumber', 'notag']);
const CAL = { A: '𝒜', B: 'ℬ', C: '𝒞', D: '𝒟', E: 'ℰ', F: 'ℱ', G: '𝒢', H: 'ℋ', I: 'ℐ', J: '𝒥', K: '𝒦', L: 'ℒ', M: 'ℳ', N: '𝒩', O: '𝒪', P: '𝒫', Q: '𝒬', R: 'ℛ', S: '𝒮', T: '𝒯', U: '𝒰', V: '𝒱', W: '𝒲', X: '𝒳', Y: '𝒴', Z: '𝒵' };
const BB = { R: 'ℝ', N: 'ℕ', Z: 'ℤ', Q: 'ℚ', C: 'ℂ', P: 'ℙ', H: 'ℍ', E: '𝔼', '1': '𝟙' };
// siunitx-like units and prefixes
const SI_UNITS = { metre: 'm', meter: 'm', second: 's', gram: 'g', mole: 'mol', kelvin: 'K', joule: 'J', electronvolt: 'eV', volt: 'V', ampere: 'A', hertz: 'Hz', pascal: 'Pa', bar: 'bar', angstrom: 'Å', degreeCelsius: '°C', degree: '°', percent: '%', liter: 'L', litre: 'L', hour: 'h', minute: 'min', day: 'd', watt: 'W', newton: 'N', coulomb: 'C', ohm: 'Ω', siemens: 'S', farad: 'F', tesla: 'T', weber: 'Wb', henry: 'H', candela: 'cd', lumen: 'lm', lux: 'lx', becquerel: 'Bq', gray: 'Gy', sievert: 'Sv', electron: 'e', dalton: 'Da', atomicmassunit: 'u', calorie: 'cal', torr: 'Torr', atmosphere: 'atm', molar: 'M', rpm: 'rpm', barn: 'b', astronomicalunit: 'au', hartree: 'E_{h}', bohr: 'a_{0}', planckbar: 'ℏ', clight: 'c', radian: 'rad', steradian: 'sr', arcminute: '′', arcsecond: '″' };
const SI_PREFIX = { yocto: 'y', zepto: 'z', atto: 'a', femto: 'f', pico: 'p', nano: 'n', micro: 'µ', milli: 'm', centi: 'c', deci: 'd', deca: 'da', deka: 'da', hecto: 'h', kilo: 'k', mega: 'M', giga: 'G', tera: 'T', peta: 'P', exa: 'E' };
/** Commands drawn here as small vector shapes (no glyph in the PDF fonts): only where they are used as symbols. */
const DRAWN = new Set(['ℏ', '∓', '⇌']);
const ARG_CMDS = new Set(['frac', 'dfrac', 'tfrac', 'cfrac', 'sqrt', 'overset', 'underset', 'stackrel', 'textcolor', 'color', 'colorbox', 'ce', 'SI', 'qty', 'si', 'unit', 'num', 'ang', 'hspace', 'vspace', 'phantom', 'hphantom', 'vphantom', 'boxed', 'fbox', 'binom', 'tbinom', 'dbinom', 'not', 'pmb', 'textsuperscript', 'textsubscript', 'mathop', 'mathbin', 'mathrel', 'overbrace', 'underbrace']);

/** Every command the engine knows (for autocomplete and checks). */
export const TEX_COMMANDS = Object.freeze([...new Set([...Object.keys(TEX_SYMBOLS), ...FUNCS, ...Object.keys(SIZES), ...Object.keys(FONT_CMDS), ...Object.keys(ACCENTS), ...Object.keys(SPACES).filter(k => /^[a-z]+$/i.test(k)), ...IGNORE, ...ARG_CMDS, 'textcolor'])].sort());
const KNOWN = new Set(TEX_COMMANDS);

// Projects from before 2026-11-25 used bare _x / ^x as scripts in text; the Data Plotter switches this per project.
let SHORT = false;
export function setTexShortScripts(on) { const was = SHORT; SHORT = Boolean(on); return was; }
export const texShortScripts = () => SHORT;

// ── parsing ──────────────────────────────────────────────────────────────────
// Nodes: { k:'t', s, st } text · { k:'sc', base, sub, sup } · { k:'frac', n, d, bar } · { k:'sqrt', b, i }
//        { k:'acc', a, b } · { k:'sp', em } · { k:'g', b } · { k:'draw', ch, st } · { k:'over', top, b, under }
// st = { it, bf, fam ('' | 'sf' | 'tt'), col, sc (size factor), cal, bb }
const ST0 = Object.freeze({ it: false, bf: false, fam: '', col: '', sc: 1, cal: false, bb: false });

/** Split a label into lines: real newlines, \\ and the old \n (when not the start of a command such as \nu or \nabla). */
export function texLines(text) {
  const s = String(text ?? ''), out = []; let cur = '', depth = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '{') depth++; else if (c === '}') depth = Math.max(0, depth - 1);
    if (c === '\n') { out.push(cur); cur = ''; continue; }
    if (c === '\\' && s[i + 1] === '\\' && depth === 0) { out.push(cur); cur = ''; i++; continue; }
    if (c === '\\' && s[i + 1] === 'n' && depth === 0) {
      const m = /^[A-Za-z]+/.exec(s.slice(i + 1))[0];
      if (!KNOWN.has(m)) { out.push(cur); cur = ''; i++; continue; }
    }
    if (c === '\\' && i + 1 < s.length) { cur += c + s[i + 1]; i++; continue; }
    cur += c;
  }
  out.push(cur);
  return out;
}

function parse(src, { chem = false, bare = false, stars = true } = {}) {
  const s = String(src ?? ''), problems = [];
  let i = 0;
  const readName = () => { const m = /^[A-Za-z]+/.exec(s.slice(i)); if (m) { i += m[0].length; return m[0]; } const c = s[i]; i++; return c ?? ''; };
  const skipSp = () => { while (s[i] === ' ') i++; };
  const readGroupRaw = () => {   // {…} as raw text (for colours, units, chemistry), or one token
    skipSp();
    if (s[i] !== '{') { if (s[i] === '\\') { const st = i; i++; readName(); return s.slice(st, i); } return s[i++] ?? ''; }
    let d = 0; const st = i + 1;
    for (; i < s.length; i++) { if (s[i] === '\\') { i++; continue; } if (s[i] === '{') d++; else if (s[i] === '}') { d--; if (!d) { i++; return s.slice(st, i - 1); } } }
    problems.push({ at: st - 1, msg: 'A { is not closed.' }); return s.slice(st);
  };
  const readOpt = () => { if (s[i] !== '[') return null; const e = s.indexOf(']', i); if (e < 0) return null; const v = s.slice(i + 1, e); i = e + 1; return v; };

  function seq(st, math, end, scriptBody = false) {
    const out = [];
    let star = 0;   // *italic* / **bold** toggles in text mode
    const pushText = (t, sty = st) => {
      if (!t) return;
      if (scriptBody) t = t.replace(/-/g, '−');
      let sx = { ...sty };
      if (star & 1) sx.it = true; if (star & 2) sx.bf = true;
      if (sx.cal) t = [...t].map(c => CAL[c] || c).join('');
      if (sx.bb) t = [...t].map(c => BB[c] || c).join('');
      const last = out[out.length - 1];
      if (last && last.k === 't' && same(last.st, sx)) last.s += t; else out.push({ k: 't', s: t, st: sx });
    };
    const mathChar = (c, sty) => {   // a character in math mode: italic letters, operator spacing
      if (c === ' ' || c === '\t') return;   // spaces are not printed in math mode (as in LaTeX)
      if (/[A-Za-z]/.test(c) && !sty.fam && !sty.cal && !sty.bb && !sty.rmSet) return pushText(c, { ...sty, it: true });
      if (c === '-') c = '−';
      if (c === "'") return pushText('′', sty);
      if (BIN_CHARS.has(c) || REL_CHARS.has(c)) {
        const prev = out[out.length - 1], lastCh = prev?.k === 't' ? prev.s.slice(-1) : prev ? 'x' : '';
        const unary = BIN_CHARS.has(c) && (!lastCh || BIN_CHARS.has(lastCh) || REL_CHARS.has(lastCh) || OPEN_CHARS.has(lastCh) || prev?.k === 'sp');
        const em = REL_CHARS.has(c) ? 0.278 : unary ? 0 : 0.222;
        if (em && out.length) out.push({ k: 'sp', em: em * st.sc });
        if (DRAWN.has(c)) out.push({ k: 'draw', ch: c, st: sty }); else pushText(c, { ...sty, it: false });
        if (em) out.push({ k: 'sp', em: em * st.sc });
        return;
      }
      pushText(c, /[0-9]/.test(c) ? { ...sty, it: false } : sty);
    };
    const symbol = (ch, name) => {
      if (DRAWN.has(ch)) { out.push({ k: 'draw', ch, st }); return; }
      if (math && GREEK_LOWER[name] && !st.rmSet && !st.bf) return pushText(ch, { ...st, it: true });
      if (math) return mathChar(ch, { ...st, it: false });
      pushText(ch);
    };
    const attachScript = (kind) => {
      // the base is the last character (or the last node)
      let base;
      const last = out[out.length - 1];
      if (last && last.k === 't' && [...last.s].length > 1) { const cs = [...last.s]; const ch = cs.pop(); last.s = cs.join(''); base = [{ k: 't', s: ch, st: last.st }]; }
      else if (last && last.k === 'sc' && !last[kind]) { // x_i^2: the other script on the same base
        last[kind] = scriptArg(); return;
      } else if (last && last.k === 'g' && last.b.at(-1)?.k === 'sc' && !last.b.at(-1)[kind] && last.auto) { last.b.at(-1)[kind] = scriptArg(); return; }   // SO4^{2-} (automatic chemistry)
      else base = last ? [out.pop()] : [];
      const node = { k: 'sc', base, sub: null, sup: null };
      node[kind] = scriptArg();
      out.push(node);
    };
    const scriptArg = () => {
      const sub = { ...st, sc: st.sc * 0.7 };
      if (s[i] === '{') { i++; return seq(sub, math, '}', true); }
      if (s[i] === '\\') { const save = out.length; i++; const name = readName(); const ch = TEX_SYMBOLS[name]; if (ch) return [{ k: 't', s: ch === '-' ? '−' : ch, st: { ...sub, it: math && Boolean(GREEK_LOWER[name]) } }]; i -= name.length + 1; void save; return seq(sub, math, null, true, 1); }
      const c = s[i++] ?? '';
      return [{ k: 't', s: c === '-' ? '−' : c, st: { ...sub, it: math && /[A-Za-z]/.test(c) } }];
    };
    let count = 0;
    while (i < s.length) {
      if (end === null && arguments[4] && count >= arguments[4]) break;
      const c = s[i];
      if (end && c === end) { i++; return out; }
      count++;
      if (c === '}') { problems.push({ at: i, msg: 'A } without its {.' }); i++; continue; }
      if (c === '{') { i++; out.push({ k: 'g', b: seq({ ...st }, math, '}') }); continue; }
      if (c === '$') { i++; if (math && end === '$') return out; out.push({ k: 'g', b: seq({ ...st }, true, '$') }); continue; }
      if ((c === '_' || c === '^') && i + 1 < s.length && (math || s[i + 1] === '{' || SHORT || chem || bare || scriptBody)) { i++; attachScript(c === '_' ? 'sub' : 'sup'); continue; }
      if (c === '*' && !math && stars) {
        if (s[i + 1] === '*') { star ^= 2; i += 2; continue; }
        if (s[i + 1] !== ' ') { star ^= 1; i++; continue; }
      }
      if (c === '~') { pushText(' '); i++; continue; }
      if (c === '\\') {
        i++;
        const nx = s[i];
        if (nx === undefined) { pushText('\\'); continue; }
        if ('_^*{}$%&#~'.includes(nx)) { pushText(nx); i++; continue; }
        if (nx === '\\') { i++; out.push({ k: 'sp', em: 0.5 }); continue; }   // a line break inside a group: a space
        if (',:;!> '.includes(nx)) { out.push({ k: 'sp', em: SPACES[nx] * st.sc }); i++; continue; }
        const at = i - 1, name = readName();
        if (/^[A-Za-z]+$/.test(name) && KNOWN.has(name)) skipSp();   // as in LaTeX, spaces after a command word are not printed
        command(name, at);
        continue;
      }
      if (math) { mathChar(c, st); i++; continue; }
      if (chem) {   // automatic chemistry: digits after a letter are subscripts, a trailing +/− is a charge
        const prev = s[i - 1] ?? '', next = s[i + 1] ?? '';
        if (/\d/.test(c) && /[A-Za-z)\]]/.test(prev)) { let j = i; while (j < s.length && /\d/.test(s[j])) j++; const t = s.slice(i, j); i = j; const last = out.pop(); out.push(scriptOf(last, 'sub', t, st)); continue; }
        if ((c === '+' || c === '-' || c === '−') && /[A-Za-z0-9)\]]/.test(prev) && (next === '' || /[\s+\-−,;)]/.test(next))) { i++; const last = out.pop(); out.push(scriptOf(last, 'sup', c === '+' ? '+' : '−', st)); continue; }
      }
      pushText(c); i++;
    }
    if (end === '}') problems.push({ at: i, msg: 'A { is not closed.' });
    if (end === '$') problems.push({ at: i, msg: 'A $ is not closed.' });
    return out;

    function command(name, at) {
      if (TEX_SYMBOLS[name] !== undefined) { symbol(TEX_SYMBOLS[name], name); return; }
      if (FUNCS.includes(name)) { if (math && out.length) out.push({ k: 'sp', em: 0.167 * st.sc }); pushText(name === 'bmod' ? 'mod' : name, { ...st, it: false }); if (math) out.push({ k: 'sp', em: 0.167 * st.sc }); return; }
      if (SPACES[name] !== undefined) { out.push({ k: 'sp', em: SPACES[name] * st.sc }); return; }
      if (IGNORE.has(name)) return;
      if (SIZES[name]) {
        skipSp();
        if (s[i] === '{') { i++; out.push({ k: 'g', b: seq({ ...st, sc: st.sc * SIZES[name] }, math, '}') }); }
        else { st = { ...st, sc: st.sc * SIZES[name] }; }
        return;
      }
      if (FONT_CMDS[name]) {
        const f = FONT_CMDS[name], st2 = { ...st, ...('it' in f ? { it: f.it } : {}), ...('bf' in f ? { bf: f.bf } : {}), ...('fam' in f ? { fam: f.fam } : {}), cal: Boolean(f.cal), bb: Boolean(f.bb), rmSet: f.it === false ? true : f.it === true ? false : st.rmSet };
        skipSp();
        if (s[i] === '{') { i++; out.push({ k: 'g', b: seq(st2, f.textMode ? false : math, '}') }); }
        else { const save = st; st = st2; const n0 = out.length; const c1 = s[i]; if (c1 !== undefined) { if (c1 === '\\') { i++; command(readName(), i); } else { if (math) mathChar(c1, st); else pushText(c1); i++; } } st = save; void n0; }
        return;
      }
      if (ACCENTS[name]) {
        skipSp();
        const b = s[i] === '{' ? (i++, seq({ ...st }, math, '}')) : (() => { const one = []; const c1 = s[i++]; if (c1 === '\\') { const nm = readName(); const ch = TEX_SYMBOLS[nm]; one.push({ k: 't', s: ch ?? `\\${nm}`, st: { ...st, it: math && Boolean(GREEK_LOWER[nm]) } }); } else if (c1 !== undefined) one.push({ k: 't', s: c1, st: { ...st, it: math && /[A-Za-z]/.test(c1) } }); return one; })();
        out.push({ k: 'acc', a: ACCENTS[name], b });
        return;
      }
      switch (name) {
        case 'frac': case 'dfrac': case 'tfrac': case 'cfrac': case 'binom': case 'tbinom': case 'dbinom': {
          const fs = name === 'dfrac' || name === 'cfrac' ? st.sc : st.sc * 0.75, sub = { ...st, sc: fs };
          const n = argNodes(sub, math), d = argNodes(sub, math);
          out.push({ k: 'frac', n, d, bar: !name.includes('binom'), paren: name.includes('binom') });
          return;
        }
        case 'sqrt': { const ix = readOpt(); const b = argNodes({ ...st }, math); out.push({ k: 'sqrt', b, i: ix ? parseInline(ix, { ...st, sc: st.sc * 0.55 }, math) : null }); return; }
        case 'overset': case 'stackrel': { const top = argNodes({ ...st, sc: st.sc * 0.7 }, math), b = argNodes({ ...st }, math); out.push({ k: 'over', top, b }); return; }
        case 'underset': { const bot = argNodes({ ...st, sc: st.sc * 0.7 }, math), b = argNodes({ ...st }, math); out.push({ k: 'over', under: bot, b }); return; }
        case 'overbrace': case 'underbrace': { out.push({ k: 'g', b: argNodes({ ...st }, math) }); return; }
        case 'textcolor': case 'colorbox': { const col = readGroupRaw().trim(); out.push({ k: 'g', b: argNodes({ ...st, col }, math) }); return; }
        case 'color': { const col = readGroupRaw().trim(); st = { ...st, col }; return; }
        case 'textsuperscript': case 'textsubscript': { const kind = name === 'textsuperscript' ? 'sup' : 'sub'; const n = { k: 'sc', base: [], sub: null, sup: null }; n[kind] = argNodes({ ...st, sc: st.sc * 0.7 }, false); out.push(n); return; }
        case 'not': { const b = argNodes({ ...st }, math); out.push({ k: 'acc', a: 'cancel', b }); return; }
        case 'boxed': case 'fbox': case 'pmb': case 'mathop': case 'mathbin': case 'mathrel': { out.push({ k: 'g', b: argNodes({ ...st, ...(name === 'pmb' ? { bf: true } : {}) }, math) }); return; }
        case 'phantom': case 'hphantom': case 'vphantom': { argNodes(st, math); out.push({ k: 'sp', em: 0.5 }); return; }
        case 'hspace': case 'vspace': { const v = readGroupRaw(); const m = /(-?[\d.]+)\s*(em|ex|pt|mm|cm)?/.exec(v); if (m && name === 'hspace') out.push({ k: 'sp', em: Number(m[1]) * ({ em: 1, ex: 0.43, pt: 0.1, mm: 0.28, cm: 2.8 }[m[2] || 'em']) * st.sc }); return; }
        case 'ce': { out.push({ k: 'g', b: parseInline(chemSource(readGroupRaw()), { ...st, it: false }, false, true) }); return; }
        case 'si': case 'unit': { out.push({ k: 'g', b: parseInline(unitSource(readGroupRaw()), { ...st, it: false, rmSet: true }, false) }); return; }
        case 'num': { out.push({ k: 'g', b: parseInline(numSource(readGroupRaw()), { ...st, it: false, rmSet: true }, false) }); return; }
        case 'ang': { out.push({ k: 'g', b: parseInline(`${numSource(readGroupRaw())}°`, { ...st, it: false, rmSet: true }, false) }); return; }
        case 'SI': case 'qty': { const n = numSource(readGroupRaw()), u = unitSource(readGroupRaw()); out.push({ k: 'g', b: parseInline(`${n}\\,${u}`, { ...st, it: false, rmSet: true }, false) }); return; }
        default:
          problems.push({ at, msg: `Unknown command \\${name}.`, name });
          pushText(`\\${name}`);
      }
    }
  }
  function argNodes(st, math) {
    skipSp();
    if (s[i] === '{') { i++; return seq(st, math, '}'); }
    if (s[i] === '\\') { const st0 = i; i++; const nm = readName(); const ch = TEX_SYMBOLS[nm]; return ch ? [{ k: 't', s: ch, st: { ...st, it: math && Boolean(GREEK_LOWER[nm]) } }] : [{ k: 't', s: s.slice(st0, i), st }]; }
    const c = s[i++] ?? '';
    return [{ k: 't', s: c, st: { ...st, it: math && /[A-Za-z]/.test(c) } }];
  }
  function parseInline(text, st, math, chemOn = false) {
    const sub = parse(text, { chem: chemOn, stars: !chemOn });
    problems.push(...sub.problems.map(p => ({ ...p, at: -1 })));
    return restyle(sub.nodes, st, math);
  }
  const nodes = seq({ ...ST0 }, false, null);
  return { nodes, problems };
}
/** Re-apply a style to nodes parsed on their own (units, chemistry, numbers). */
function restyle(nodes, st, math) {
  return nodes.map(n => {
    if (n.k === 't') return { ...n, st: { ...n.st, sc: n.st.sc * st.sc, col: n.st.col || st.col, bf: n.st.bf || st.bf, it: math ? n.st.it : n.st.it && !st.rmSet } };
    if (n.k === 'sp') return { ...n, em: n.em * st.sc };
    if (n.k === 'draw') return { ...n, st: { ...n.st, sc: n.st.sc * st.sc, col: n.st.col || st.col } };
    const out = { ...n };
    ['base', 'sub', 'sup', 'n', 'd', 'b', 'i', 'top', 'under'].forEach(k => { if (Array.isArray(n[k])) out[k] = restyle(n[k], st, math); });
    return out;
  });
}
const same = (a, b) => a.it === b.it && a.bf === b.bf && a.fam === b.fam && a.col === b.col && a.sc === b.sc && a.cal === b.cal && a.bb === b.bb;
function scriptOf(last, kind, text, st) {
  const scr = [{ k: 't', s: text, st: { ...st, sc: st.sc * 0.7 } }];
  if (last && last.k === 't' && [...last.s].length > 1) {   // split off the base character, keep the rest as text
    const cs = [...last.s], ch = cs.pop();
    return { k: 'g', auto: true, b: [{ k: 't', s: cs.join(''), st: last.st }, { k: 'sc', base: [{ k: 't', s: ch, st: last.st }], sub: kind === 'sub' ? scr : null, sup: kind === 'sup' ? scr : null }] };
  }
  if (last && last.k === 'sc' && !last[kind]) { last[kind] = scr; return last; }
  return { k: 'sc', base: last ? [last] : [], sub: kind === 'sub' ? scr : null, sup: kind === 'sup' ? scr : null };
}
// \ce{…}: arrows, then the automatic chemistry rules
const chemSource = t => String(t).replace(/<=>/g, '\\rightleftharpoons{}').replace(/<->/g, '\\leftrightarrow{}').replace(/->/g, '\\rightarrow{}').replace(/<-/g, '\\leftarrow{}').replace(/\^\s*(\d*[+-])(?![{\w])/g, '^{$1}');
/** siunitx-style units: \kilo\joule\per\mole, kJ.mol^{-1}, V~s^-1 → upright units with thin spaces. */
function unitSource(t) {
  let s = String(t).trim(), perNext = false;
  const parts = [];
  // macros first
  const re = /\\([A-Za-z]+)|([^\\]+)/g; let m;
  while ((m = re.exec(s))) {
    if (m[1]) {
      const n = m[1];
      if (n === 'per') { perNext = true; continue; }
      if (n === 'squared' || n === 'cubed') { const p = parts[parts.length - 1]; if (p) p.pow = n === 'squared' ? '2' : '3'; continue; }
      if (n === 'square' || n === 'cubic') { parts.push({ pre: '', u: '', pow: n === 'square' ? '2' : '3', pending: true }); continue; }
      if (SI_PREFIX[n]) { const p = parts[parts.length - 1]; if (p && p.pending && !p.u) { p.pre += SI_PREFIX[n]; } else parts.push({ pre: SI_PREFIX[n], u: '', pending: true, per: perNext }); perNext = false; continue; }
      const u = SI_UNITS[n] ?? TEX_SYMBOLS[n] ?? `\\${n}`;
      const p = parts[parts.length - 1];
      if (p && p.pending && !p.u) { p.u = u; p.pending = false; p.per = p.per || perNext; } else parts.push({ pre: '', u, per: perNext });
      perNext = false;
    } else parts.push({ raw: m[2] });
  }
  if (parts.every(p => p.raw !== undefined)) {   // a plain unit string: separators . ~ and spaces become thin spaces
    return s.replace(/\s*[.~]\s*|\s+/g, '\\,').replace(/\^\s*(-?\d+)/g, '^{$1}').replace(/\^\{-/g, '^{−').replace(/(^|[^\\])-/g, '$1−');
  }
  return parts.map(p => (p.raw !== undefined ? p.raw.replace(/[.~]/g, '') : `${p.pre}${p.u}${p.per ? `^{−${p.pow || 1}}` : p.pow ? `^{${p.pow}}` : ''}`)).filter(Boolean).join('\\,');
}
/** \num{1.2e-3} → 1.2 × 10^{−3}; minus signs; ± kept. */
function numSource(t) {
  return String(t).trim().replace(/\s+/g, '').replace(/([0-9.]+)[eE]([+-]?\d+)/g, (m, a, e) => `${a}\\times 10^{${e.replace('+', '').replace('-', '−')}}`).replace(/\+-|\\pm/g, '\\pm ').replace(/(^|[^{])-/g, '$1−').replace(/x/g, '\\times ');
}

/** Problems in a label, as [{ at, msg }] (unknown commands, unclosed { or $). */
export function texCheck(text, opts = {}) { return texLines(text).flatMap(l => parse(l, opts).problems); }

// ── layout ───────────────────────────────────────────────────────────────────
// Boxes are measured from a reference line: the canvas 'middle' line (mode 'middle', the Data Plotter's way) or the
// alphabetic baseline (mode 'alphabetic', the Free Energy plotter's way). up / down = extent above / below it.
const PROFILE = {
  middle: { sub: 0.28, sup: -0.36, B: 0.3, axis: 0.04 },
  alphabetic: { sub: 0.22, sup: -0.36, B: 0, axis: -0.27 },
};
/** The CSS font of a run: the plotter's own shorthand, with italic / bold / family changes. */
export function texFont(size, st, family = 'Arial', weight = 'normal', italic = false) {
  const fam = st.fam === 'tt' ? '"Courier New", Courier, monospace' : st.fam === 'sf' ? 'Arial, Helvetica, sans-serif' : family;
  return `${st.it || italic ? 'italic ' : ''}${st.bf || weight === 'bold' ? 'bold ' : ''}${size.toFixed(2)}px ${fam}`;
}

function layout(ctx, nodes, P, size) {
  const items = []; let x = 0, up = 0, down = 0;
  const pr = PROFILE[P.mode] || PROFILE.middle;
  const textUp = s => s * (0.75 - pr.B), textDown = s => s * (0.22 + pr.B);
  const add = (box, dx, dy) => {
    box.items.forEach(it => items.push({ ...it, x: (it.x || 0) + dx, y: (it.y || 0) + dy, ...(it.x2 !== undefined ? { x2: it.x2 + dx, y2: it.y2 + dy } : {}) }));
    up = Math.max(up, box.up - dy); down = Math.max(down, box.down + dy);
  };
  for (const n of nodes) {
    if (n.k === 't') {
      const s = size * n.st.sc, font = P.fontOf(s, n.st);
      ctx.font = font; const w = ctx.measureText(n.s).width;
      items.push({ kind: 'text', text: n.s, font, x, y: 0, w, color: n.st.col || '', size: s, st: n.st });
      up = Math.max(up, textUp(s)); down = Math.max(down, textDown(s)); x += w;
    } else if (n.k === 'sp') { x += n.em * size; }
    else if (n.k === 'g') { const b = layout(ctx, n.b, P, size); add(b, x, 0); x += b.w; }
    else if (n.k === 'draw') {
      const s = size * n.st.sc, b = drawnBox(ctx, n.ch, s, n.st, P, pr); add(b, x, 0); x += b.w;
    } else if (n.k === 'sc') {
      const base = layout(ctx, n.base, P, size); add(base, x, 0);
      const baseSize = size * (n.base.length ? scOf(n.base) : scOf(n.sub || n.sup) / 0.7);
      const sub = n.sub ? layout(ctx, n.sub, P, size) : null, sup = n.sup ? layout(ctx, n.sup, P, size) : null;
      const tall = base.up > textUp(baseSize) * 1.15 || base.down > textDown(baseSize) * 1.3;
      let supDy = pr.sup * baseSize, subDy = pr.sub * baseSize;
      if (tall) { if (sup) supDy = Math.min(supDy, -base.up + sup.down * 0.9); if (sub) subDy = Math.max(subDy, base.down - sub.up * 0.6); }
      if (sub && sup) { const gap = (subDy - sub.up) - (supDy + sup.down); if (gap < 0.1 * baseSize) { supDy -= (0.1 * baseSize - gap) / 2; subDy += (0.1 * baseSize - gap) / 2; } }
      const at = x + base.w;
      if (sup) add(sup, at, supDy);
      if (sub) add(sub, at, subDy);
      x = at + Math.max(sup?.w || 0, sub?.w || 0);
    } else if (n.k === 'frac') {
      const nb = layout(ctx, n.n, P, size), db = layout(ctx, n.d, P, size), pad = 0.12 * size, w = Math.max(nb.w, db.w) + 2 * pad;
      const axis = pr.axis * size, lw = Math.max(0.35, 0.055 * size), gap = 0.1 * size;
      const ny = axis - gap - nb.down, dy = axis + gap + db.up;
      const parenW = n.paren ? 0.35 * size : 0;
      if (n.paren) { items.push({ kind: 'text', text: '(', font: P.fontOf(size * 1.25, ST0), x, y: axis + 0.05 * size, size: size * 1.25, st: ST0, color: '' }); }
      add(nb, x + parenW + (w - nb.w) / 2, ny);
      add(db, x + parenW + (w - db.w) / 2, dy);
      if (n.bar) items.push({ kind: 'line', x: x + parenW + pad * 0.4, y: axis, x2: x + parenW + w - pad * 0.4, y2: axis, lw, color: nb.items[0]?.color || '' });
      if (n.paren) items.push({ kind: 'text', text: ')', font: P.fontOf(size * 1.25, ST0), x: x + parenW + w, y: axis + 0.05 * size, size: size * 1.25, st: ST0, color: '' });
      x += w + 2 * parenW;
    } else if (n.k === 'sqrt') {
      const b = layout(ctx, n.b, P, size), top = -b.up - 0.12 * size, bot = b.down + 0.05 * size, lw = Math.max(0.35, 0.06 * size);
      const ib = n.i ? layout(ctx, n.i, P, size) : null, iw = ib ? Math.max(0, ib.w - 0.25 * size) : 0;
      if (ib) add(ib, x, (top + bot) / 2 - ib.down - 0.05 * size);
      const x0 = x + iw, hw = 0.55 * size;
      items.push({ kind: 'poly', pts: [[x0, (top + bot) / 2 + 0.05 * size], [x0 + 0.15 * size, (top + bot) / 2 - 0.02 * size], [x0 + 0.3 * size, bot], [x0 + hw, top], [x0 + hw + b.w + 0.1 * size, top]], lw, color: b.items[0]?.color || '' });
      add(b, x0 + hw + 0.05 * size, 0);
      up = Math.max(up, -top + lw); down = Math.max(down, bot);
      x = x0 + hw + b.w + 0.15 * size;
    } else if (n.k === 'acc') {
      const b = layout(ctx, n.b, P, size); add(b, x, 0);
      const s = size * scOf(n.b), col = b.items[0]?.color || '', lw = Math.max(0.3, 0.05 * s), it = b.items.some(q => q.st?.it) ? 0.08 * s : 0;
      const yTop = -Math.max(b.up, textUp(s) * 0.92) - 0.08 * s, cx = x + b.w / 2 + it, a = n.a;
      if (a === 'under') { const y = b.down + 0.02 * s; items.push({ kind: 'line', x, y, x2: x + b.w, y2: y, lw, color: col }); down = Math.max(down, y + lw); }
      else if (a === 'strike') { const y = pr.axis * s; items.push({ kind: 'line', x, y, x2: x + b.w, y2: y, lw, color: col }); }
      else if (a === 'cancel') { items.push({ kind: 'line', x, y: b.down, x2: x + b.w, y2: -b.up, lw, color: col }); }
      else {
        const hw = a === 'over' || a === 'vec' || a === 'lvec' ? b.w / 2 : Math.min(b.w / 2, 0.24 * s), y = yTop;
        if (a === 'hat' || a === 'check') { const d = a === 'hat' ? -1 : 1; items.push({ kind: 'poly', pts: [[cx - hw, y + 0.0 * s], [cx, y + d * 0.14 * s], [cx + hw, y]].map(([px, py]) => [px, py + (a === 'hat' ? 0.06 * s : -0.06 * s)]), lw, color: col }); }
        else if (a === 'bar' || a === 'over') { items.push({ kind: 'line', x: cx - hw, y, x2: cx + hw, y2: y, lw, color: col }); }
        else if (a === 'tilde') { items.push({ kind: 'curve', pts: [[cx - hw, y + 0.03 * s], [cx - hw / 2, y - 0.09 * s], [cx + hw / 2, y + 0.09 * s], [cx + hw, y - 0.03 * s]], lw, color: col }); }
        else if (a === 'vec' || a === 'lvec') { const d = a === 'vec' ? 1 : -1, tip = cx + d * hw; items.push({ kind: 'line', x: cx - hw, y, x2: cx + hw, y2: y, lw, color: col }); items.push({ kind: 'poly', pts: [[tip - d * 0.12 * s, y - 0.07 * s], [tip, y], [tip - d * 0.12 * s, y + 0.07 * s]], lw, color: col }); }
        else if (a === 'dot' || a === 'ddot' || a === 'dddot') { const n2 = { dot: 1, ddot: 2, dddot: 3 }[a]; for (let k = 0; k < n2; k++) items.push({ kind: 'dot', x: cx + (k - (n2 - 1) / 2) * 0.16 * s, y, r: 0.05 * s, color: col }); }
        else if (a === 'acute' || a === 'grave') { const d = a === 'acute' ? 1 : -1; items.push({ kind: 'line', x: cx - d * 0.06 * s, y: y + 0.04 * s, x2: cx + d * 0.08 * s, y2: y - 0.1 * s, lw, color: col }); }
        else if (a === 'breve') { items.push({ kind: 'curve', pts: [[cx - hw, y - 0.06 * s], [cx - hw / 2, y + 0.08 * s], [cx + hw / 2, y + 0.08 * s], [cx + hw, y - 0.06 * s]], lw, color: col }); }
        else if (a === 'ring') { items.push({ kind: 'ring', x: cx, y: y - 0.02 * s, r: 0.07 * s, lw, color: col }); }
        up = Math.max(up, -y + 0.16 * s);
      }
      x += b.w;
    } else if (n.k === 'over') {
      const b = layout(ctx, n.b, P, size), t = n.top ? layout(ctx, n.top, P, size) : null, u = n.under ? layout(ctx, n.under, P, size) : null;
      const w = Math.max(b.w, t?.w || 0, u?.w || 0);
      add(b, x + (w - b.w) / 2, 0);
      if (t) add(t, x + (w - t.w) / 2, -b.up - t.down - 0.05 * size);
      if (u) add(u, x + (w - u.w) / 2, b.down + u.up + 0.05 * size);
      x += w;
    }
  }
  return { w: x, up, down, items: mergeText(items) };
}
/** Neighbouring text pieces in the same font, colour and line are drawn as one (as the text was typed). */
function mergeText(items) {
  const out = [];
  for (const it of items) {
    const p = out[out.length - 1];
    if (it.kind === 'text' && p?.kind === 'text' && p.font === it.font && p.color === it.color && Math.abs(p.y - it.y) < 1e-9 && Math.abs(p.x + p.w - it.x) < 1e-6) { out[out.length - 1] = { ...p, text: p.text + it.text, w: p.w + it.w }; continue; }
    out.push(it);
  }
  return out;
}
const scOf = nodes => { for (const n of nodes || []) { if (n.st) return n.st.sc; const k = ['b', 'base', 'n', 'sub', 'sup'].find(q => n[q]); if (k) return scOf(n[k]); } return 1; };

/** ℏ, ∓ and ⇌ drawn as shapes (they have no glyph in the PDF fonts). */
function drawnBox(ctx, ch, s, st, P, pr) {
  const col = st.col || '', lw = Math.max(0.35, 0.06 * s), items = [], axis = pr.axis * s;
  const font = P.fontOf(s, st);
  if (ch === 'ℏ') {
    ctx.font = P.fontOf(s, { ...st, it: true }); const w = ctx.measureText('h').width;
    items.push({ kind: 'text', text: 'h', font: P.fontOf(s, { ...st, it: true }), x: 0, y: 0, size: s, st: { ...st, it: true }, color: col });
    const y = -s * (0.75 - pr.B) + 0.3 * s;
    items.push({ kind: 'line', x: 0.05 * s, y: y + 0.06 * s, x2: 0.42 * s, y2: y - 0.08 * s, lw, color: col });
    return { w, up: s * (0.75 - pr.B), down: s * (0.22 + pr.B), items };
  }
  if (ch === '∓') {
    ctx.font = font; const w = ctx.measureText('+').width;
    items.push({ kind: 'text', text: '+', font, x: 0, y: 0.12 * s, size: s, st, color: col });
    items.push({ kind: 'line', x: 0.08 * w, y: axis - 0.3 * s, x2: 0.92 * w, y2: axis - 0.3 * s, lw, color: col });
    return { w, up: s * (0.75 - pr.B), down: s * (0.22 + pr.B), items };
  }
  // ⇌: two harpoons
  const w = 1.0 * s, y1 = axis - 0.09 * s, y2 = axis + 0.09 * s;
  items.push({ kind: 'poly', pts: [[0.05 * s, y1], [w - 0.05 * s, y1], [w - 0.28 * s, y1 - 0.16 * s]], lw, color: col });
  items.push({ kind: 'poly', pts: [[w - 0.05 * s, y2], [0.05 * s, y2], [0.28 * s, y2 + 0.16 * s]], lw, color: col });
  return { w, up: s * 0.5, down: s * 0.5, items };
}

/**
 * Lay out a label (one or more lines). opts: { size, family, weight, italic, mode: 'middle' | 'alphabetic',
 * fontOf(size, st) (optional), chem }. Returns { w, h, lines: [{ box, w }], lineH }.
 */
export function texLayout(ctx, text, { size = 8, family = 'Arial', weight = 'normal', italic = false, mode = 'middle', fontOf = null, chem = false, bare = false, stars = true, lineH = 1.25 } = {}) {
  const P = { mode, fontOf: fontOf || ((s, st) => texFont(s, st, family, weight, italic)) };
  ctx.save?.();
  const lines = texLines(text).map(l => { const b = layout(ctx, parse(l, { chem, bare, stars }).nodes, P, size); return { box: b, w: b.w }; });
  ctx.restore?.();
  return { w: Math.max(0, ...lines.map(l => l.w)), h: lines.length * size * lineH, lines, lineH: size * lineH, size };
}

/** Draw laid-out items at (x, y) (y on the reference line of the mode). */
function paint(ctx, box, x, y, color, mode, halo) {
  for (const it of box.items) {
    const col = it.color || color;
    if (it.kind === 'text') {
      ctx.font = it.font; ctx.fillStyle = col; ctx.textAlign = 'left'; ctx.textBaseline = mode;
      if (halo) { ctx.save(); ctx.strokeStyle = halo.color; ctx.lineWidth = halo.width; ctx.lineJoin = 'round'; ctx.strokeText?.(it.text, x + it.x, y + it.y); ctx.restore(); }
      ctx.fillText(it.text, x + it.x, y + it.y);
    } else if (it.kind === 'line') {
      ctx.save(); ctx.strokeStyle = col; ctx.lineWidth = it.lw; ctx.setLineDash?.([]); ctx.lineCap = 'butt'; ctx.beginPath(); ctx.moveTo(x + it.x, y + it.y); ctx.lineTo(x + it.x2, y + it.y2); ctx.stroke(); ctx.restore();
    } else if (it.kind === 'poly' || it.kind === 'curve') {
      ctx.save(); ctx.strokeStyle = col; ctx.lineWidth = it.lw; ctx.setLineDash?.([]); ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.beginPath();
      const P = it.pts.map(([px, py]) => [x + it.x + px, y + it.y + py]);
      ctx.moveTo(...P[0]);
      if (it.kind === 'curve') ctx.bezierCurveTo(...P[1], ...P[2], ...P[3]); else P.slice(1).forEach(p => ctx.lineTo(...p));
      ctx.stroke(); ctx.restore();
    } else if (it.kind === 'dot') { ctx.save(); ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x + it.x, y + it.y, it.r, 0, Math.PI * 2); ctx.fill(); ctx.restore(); }
    else if (it.kind === 'ring') { ctx.save(); ctx.strokeStyle = col; ctx.lineWidth = it.lw; ctx.beginPath(); ctx.arc(x + it.x, y + it.y, it.r, 0, Math.PI * 2); ctx.stroke(); ctx.restore(); }
  }
}

/**
 * Draw a label. align 'left' | 'center' | 'right'; y = the label's middle (mode 'middle') or the alphabetic
 * baseline of its first line (mode 'alphabetic'). rotate: radians about (x, y). Returns the layout.
 */
export function drawTex(ctx, text, x, y, opts = {}) {
  const { color = '#000', align = 'left', rotate = 0, mode = 'middle', halo = null, underline = false } = opts;
  const L = opts.layout || texLayout(ctx, text, opts);
  ctx.save();
  ctx.translate(x, y); if (rotate) ctx.rotate(rotate);
  const n = L.lines.length, y0 = mode === 'middle' ? -((n - 1) * L.lineH) / 2 : 0;
  L.lines.forEach((ln, k) => {
    const lx = align === 'center' ? -ln.w / 2 : align === 'right' ? -ln.w : 0, ly = y0 + k * L.lineH;
    paint(ctx, ln.box, lx, ly, color, mode, halo);
    if (underline) { const s = L.size; ctx.strokeStyle = color; ctx.lineWidth = Math.max(0.4, s * 0.07); ctx.setLineDash?.([]); ctx.beginPath(); ctx.moveTo(lx, ly + s * (mode === 'middle' ? 0.62 : 0.15)); ctx.lineTo(lx + ln.w, ly + s * (mode === 'middle' ? 0.62 : 0.15)); ctx.stroke(); }
  });
  ctx.restore();
  return L;
}

// ── plain text and HTML ──────────────────────────────────────────────────────
const SUBS = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉', '+': '₊', '−': '₋', '-': '₋', '=': '₌', '(': '₍', ')': '₎' };
const SUPS = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '+': '⁺', '−': '⁻', '-': '⁻', '=': '⁼', '(': '⁽', ')': '⁾', n: 'ⁿ', i: 'ⁱ' };
const flat = nodes => nodes.map(n => (n.k === 't' ? n.s : n.k === 'sp' ? (n.em > 0.2 ? ' ' : '') : n.k === 'draw' ? n.ch : n.k === 'sc' ? flat(n.base) + (n.sub ? script(flat(n.sub), SUBS, '_') : '') + (n.sup ? script(flat(n.sup), SUPS, '^') : '')
  : n.k === 'frac' ? `${wrap(flat(n.n))}/${wrap(flat(n.d))}` : n.k === 'sqrt' ? `√${wrap(flat(n.b))}` : n.k === 'acc' ? flat(n.b) + ({ hat: '̂', bar: '̄', over: '̅', tilde: '̃', vec: '⃗', dot: '̇', ddot: '̈' }[n.a] || '') : n.k === 'over' ? flat(n.b) : flat(n.b || []))).join('');
const wrap = t => ([...t].length > 1 ? `(${t})` : t);
const script = (t, map, mark) => ([...t].every(c => map[c]) ? [...t].map(c => map[c]).join('') : `${mark}${[...t].length > 1 ? `{${t}}` : t}`);
/** Plain text of a label (Unicode sub/superscripts where they exist), e.g. for file names, tooltips and CSV. */
export function texPlain(text, opts = {}) { return texLines(text).map(l => flat(parse(l, opts).nodes)).join(' '); }

const escH = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeCol = c => (/^[#\w(),.\s%-]+$/.test(c) ? c : '');
const htmlNodes = nodes => nodes.map(n => {
  if (n.k === 't') {
    const st = n.st, css = [st.col && safeCol(st.col) ? `color:${safeCol(st.col)}` : '', st.sc !== 1 && !n.inScript ? '' : '', st.fam === 'tt' ? 'font-family:monospace' : st.fam === 'sf' ? 'font-family:sans-serif' : ''].filter(Boolean).join(';');
    let h = escH(n.s); if (st.bf) h = `<b>${h}</b>`; if (st.it) h = `<i>${h}</i>`;
    return css ? `<span style="${css}">${h}</span>` : h;
  }
  if (n.k === 'sp') return n.em > 0.2 ? ' ' : n.em > 0 ? ' ' : '';
  if (n.k === 'draw') return escH(n.ch);
  if (n.k === 'g') return htmlNodes(n.b);
  if (n.k === 'sc') {
    if (n.sub && n.sup) return `${htmlNodes(n.base)}<span class="tx-ss"><sup>${htmlNodes(n.sup)}</sup><sub>${htmlNodes(n.sub)}</sub></span>`;
    return `${htmlNodes(n.base)}${n.sub ? `<sub>${htmlNodes(n.sub)}</sub>` : ''}${n.sup ? `<sup>${htmlNodes(n.sup)}</sup>` : ''}`;
  }
  if (n.k === 'frac') return `<span class="tx-frac">${n.paren ? '(' : ''}<span>${htmlNodes(n.n)}</span><span${n.bar ? '' : ' class="tx-nobar"'}>${htmlNodes(n.d)}</span>${n.paren ? ')' : ''}</span>`;
  if (n.k === 'sqrt') return `${n.i ? `<sup>${htmlNodes(n.i)}</sup>` : ''}√<span class="tx-sqrt">${htmlNodes(n.b)}</span>`;
  if (n.k === 'acc') {
    const inner = htmlNodes(n.b);
    if (n.a === 'under') return `<u>${inner}</u>`;
    if (n.a === 'strike' || n.a === 'cancel') return `<s>${inner}</s>`;
    if (n.a === 'over' || n.a === 'bar') return `<span class="tx-over">${inner}</span>`;
    return `${inner}${{ hat: '̂', check: '̌', tilde: '̃', vec: '⃗', lvec: '⃖', dot: '̇', ddot: '̈', dddot: '⃛', acute: '́', grave: '̀', breve: '̆', ring: '̊' }[n.a] || ''}`;
  }
  if (n.k === 'over') return htmlNodes(n.b);
  return '';
}).join('');
/** A label as HTML (worksheet headers, lists, previews). plain: text only, for <option>s. */
export function texHtml(text, { plain = false, chem = false, bare = false, stars = true } = {}) {
  if (plain) return escH(texPlain(text, { chem, bare, stars }));
  return texLines(text).map(l => htmlNodes(parse(l, { chem, bare, stars }).nodes)).join('<br>');
}
/** CSS for texHtml output (stacked scripts, fractions, roots, overlines). */
export const TEX_CSS = '.tx-ss{display:inline-flex;flex-direction:column;vertical-align:-0.45em;line-height:1;font-size:0.75em}.tx-ss sup,.tx-ss sub{position:static;font-size:1em;line-height:1}.tx-frac{display:inline-flex;flex-direction:column;vertical-align:middle;text-align:center;font-size:0.8em;line-height:1.05}.tx-frac>span:last-child{border-top:1px solid currentColor}.tx-frac>span.tx-nobar{border-top:0}.tx-sqrt{border-top:1px solid currentColor;padding-left:1px}.tx-over{text-decoration:overline}';

/** Text from data shown literally: every markup character escaped. */
export const texLiteral = t => String(t ?? '').split('\\').map(p => p.replace(/([_^*{}$~%&#])/g, '\\$1')).join('\\textbackslash{}');

/** Back-compatible runs (first level only): [{ text, sub, sup, bold, italic }]. */
export function texRuns(text, opts = {}) {
  const out = [];
  const walk = (nodes, sub, sup) => nodes.forEach(n => {
    if (n.k === 't') { const r = { text: n.s, sub, sup, bold: n.st.bf, italic: n.st.it }; const l = out[out.length - 1]; if (l && l.sub === r.sub && l.sup === r.sup && l.bold === r.bold && l.italic === r.italic) l.text += r.text; else out.push(r); }
    else if (n.k === 'sp') { if (n.em > 0.2) walk([{ k: 't', s: ' ', st: ST0 }], sub, sup); }
    else if (n.k === 'draw') walk([{ k: 't', s: n.ch, st: n.st }], sub, sup);
    else if (n.k === 'sc') { walk(n.base, sub, sup); if (n.sub) walk(n.sub, true, false); if (n.sup) walk(n.sup, false, true); }
    else ['b', 'n', 'd', 'top'].forEach(k => n[k] && walk(n[k], sub, sup));
  });
  texLines(text).forEach((l, k) => { if (k) out.push({ text: ' ', sub: false, sup: false, bold: false, italic: false }); walk(parse(l, opts).nodes, false, false); });
  return out;
}

/** Commands for autocomplete: [{ name, char, kind }] where the name starts with prefix. */
export function texComplete(prefix, n = 12) {
  const p = String(prefix || '');
  const kindOf = name => (GREEK_LOWER[name] || GREEK_UPPER[name] ? 'Greek' : BIN[name] || REL[name] ? 'operator' : ARROW[name] ? 'arrow' : BIGOP[name] ? 'big operator' : MISC[name] ? 'symbol' : FONT_CMDS[name] ? 'font' : ACCENTS[name] ? 'accent' : SIZES[name] ? 'size' : FUNCS.includes(name) ? 'function' : ARG_CMDS.has(name) ? 'command' : 'spacing');
  const rank = name => (name === p ? 0 : name.startsWith(p) ? 1 : name.toLowerCase().startsWith(p.toLowerCase()) ? 2 : 3);
  return TEX_COMMANDS.filter(c => rank(c) < 3 && !IGNORE.has(c)).sort((a, b) => rank(a) - rank(b) || a.length - b.length || a.localeCompare(b)).slice(0, n).map(name => ({ name, char: TEX_SYMBOLS[name] || '', kind: kindOf(name) }));
}

/** The symbol palette: tabs of [command, character] (inserted as \command). */
export const TEX_PALETTE = Object.freeze({
  Greek: Object.entries({ ...GREEK_LOWER, ...Object.fromEntries(Object.entries(GREEK_UPPER).filter(([k]) => !k.startsWith('var') && !['Alpha', 'Beta', 'Epsilon', 'Zeta', 'Eta', 'Iota', 'Kappa', 'Mu', 'Nu', 'Omicron', 'Rho', 'Tau', 'Chi'].includes(k))) }),
  Operators: Object.entries({ ...BIN, ...REL }).filter(([k]) => !['land', 'lor', 'le', 'ge', 'ne'].includes(k)),
  Arrows: Object.entries(ARROW).filter(([k]) => !['to', 'gets', 'iff', 'implies'].includes(k)),
  Symbols: Object.entries({ ...MISC, ...BIGOP }).filter(([k]) => !/^text|^(dag|ddag|deg|lnot|hslash|varnothing)$/.test(k)),
  Accents: [['hat{x}', 'x̂'], ['bar{x}', 'x̄'], ['overline{AB}', 'AB̅'], ['tilde{x}', 'x̃'], ['vec{v}', 'v⃗'], ['dot{x}', 'ẋ'], ['ddot{x}', 'ẍ'], ['frac{a}{b}', 'a⁄b'], ['sqrt{x}', '√x'], ['underline{x}', 'x̲'], ['sout{x}', 'x̶']],
  Fonts: [['mathrm{d}', 'rm'], ['mathit{x}', 'it'], ['mathbf{F}', 'bf'], ['mathsf{A}', 'sf'], ['mathtt{x}', 'tt'], ['mathcal{L}', '𝓛'], ['mathbb{R}', 'ℝ'], ['text{ text }', 'T'], ['textcolor{red}{x}', '●'], ['small{x}', 'small'], ['large{x}', 'large']],
  Chemistry: [['ce{H2O}', 'H₂O'], ['ce{Fe^{3+}}', 'Fe³⁺'], ['ce{SO4^{2-}}', 'SO₄²⁻'], ['ce{A <=> B}', '⇌'], ['ce{A -> B}', '→'], ['ddagger', '‡'], ['circ', '∘'], ['AA', 'Å']],
  Units: [['SI{1.25}{eV}', '1.25 eV'], ['si{kJ.mol^{-1}}', 'kJ mol⁻¹'], ['si{V.s^{-1}}', 'V s⁻¹'], ['si{\\milli\\ampere\\per\\centi\\metre\\squared}', 'mA cm⁻²'], ['num{1.2e-3}', '1.2×10⁻³'], ['degree', '°'], ['AA', 'Å'], ['ang{45}', '45°']],
});

// ── drop-in helpers for plotters that draw with fillText or build SVG by hand ──
/** Parse a canvas font shorthand: { style, weight, size, family }. */
export function parseCssFont(font) {
  const m = /^\s*((?:(?:italic|oblique|normal|bold|bolder|lighter|[1-9]00|small-caps)\s+)*)([\d.]+)px\s+(.+)$/.exec(String(font || ''));
  if (!m) return { style: 'normal', weight: 'normal', size: 10, family: 'Arial, sans-serif' };
  const pre = m[1].trim().split(/\s+/).filter(Boolean);
  return { style: pre.find(w => w === 'italic' || w === 'oblique') || 'normal', weight: pre.find(w => /^(bold|bolder|lighter|[1-9]00)$/.test(w)) || 'normal', size: Number(m[2]), family: m[3] };
}
const fontFnFor = f => (s, st) => `${st.it || f.style === 'italic' ? 'italic ' : f.style === 'oblique' ? 'oblique ' : ''}${st.bf ? 'bold' : f.weight} ${s.toFixed(2)}px ${st.fam === 'tt' ? '"Courier New", monospace' : st.fam === 'sf' ? 'Arial, Helvetica, sans-serif' : f.family}`;
/**
 * ctx.fillText for LaTeX-style labels: uses the context's font, fill colour, textAlign and textBaseline.
 * Returns the width.
 */
export function fillTex(ctx, text, x, y) {
  const f = parseCssFont(ctx.font), align = { start: 'left', end: 'right' }[ctx.textAlign] || ctx.textAlign || 'left';
  const bl = ctx.textBaseline || 'alphabetic', mode = bl === 'middle' ? 'middle' : 'alphabetic';
  const L = texLayout(ctx, text, { size: f.size, mode, fontOf: fontFnFor(f) });
  const up = Math.max(0, ...L.lines.map(l => l.box.up)), last = L.lines[L.lines.length - 1]?.box.down ?? 0;
  const yy = bl === 'top' || bl === 'hanging' ? y + up : bl === 'bottom' || bl === 'ideographic' ? y - last - (L.lines.length - 1) * L.lineH : y;
  const keep = { align: ctx.textAlign, base: ctx.textBaseline, font: ctx.font, fill: ctx.fillStyle };
  drawTex(ctx, text, x, yy, { layout: L, align, mode, color: ctx.fillStyle });
  Object.assign(ctx, { textAlign: keep.align, textBaseline: keep.base, font: keep.font, fillStyle: keep.fill });
  return L.w;
}
/** Width of a LaTeX-style label in the context's font. */
export function measureTex(ctx, text) { const f = parseCssFont(ctx.font); return texLayout(ctx, text, { size: f.size, fontOf: fontFnFor(f) }).w; }

/**
 * A label as SVG elements for plotters that write SVG themselves. o: { x, y, size, family, weight, style, color,
 * anchor: 'start' | 'middle' | 'end', rotate (degrees), measure: a 2D context for measuring }. y = alphabetic baseline.
 */
export function texSvg(text, o = {}) {
  const ctx = o.measure || measureContext();
  const f = { style: o.style || 'normal', weight: String(o.weight || 'normal'), size: o.size || 12, family: o.family || 'Arial, sans-serif' };
  const L = texLayout(ctx, text, { size: f.size, mode: 'alphabetic', fontOf: fontFnFor(f) });
  const out = [], col = o.color || '#000';
  L.lines.forEach((ln, k) => {
    const lx = o.anchor === 'middle' ? -ln.w / 2 : o.anchor === 'end' ? -ln.w : 0, ly = k * L.lineH;
    ln.box.items.forEach(it => {
      const c = it.color || col, X = (lx + it.x).toFixed(2), Y = (ly + it.y).toFixed(2);
      if (it.kind === 'text') { const p = parseCssFont(it.font); out.push(`<text x="${X}" y="${Y}" font-size="${p.size.toFixed(2)}"${p.weight !== 'normal' ? ` font-weight="${p.weight}"` : ''}${p.style !== 'normal' ? ` font-style="${p.style}"` : ''} font-family="${escH(p.family)}" fill="${escH(c)}" xml:space="preserve">${escH(it.text)}</text>`); }
      else if (it.kind === 'line') out.push(`<line x1="${X}" y1="${Y}" x2="${(lx + it.x2).toFixed(2)}" y2="${(ly + it.y2).toFixed(2)}" stroke="${escH(c)}" stroke-width="${it.lw.toFixed(2)}"/>`);
      else if (it.kind === 'poly' || it.kind === 'curve') { const P = it.pts.map(([px, py]) => `${(lx + it.x + px).toFixed(2)},${(ly + it.y + py).toFixed(2)}`); out.push(it.kind === 'curve' ? `<path d="M${P[0]} C${P.slice(1).join(' ')}" fill="none" stroke="${escH(c)}" stroke-width="${it.lw.toFixed(2)}"/>` : `<polyline points="${P.join(' ')}" fill="none" stroke="${escH(c)}" stroke-width="${it.lw.toFixed(2)}" stroke-linejoin="round" stroke-linecap="round"/>`); }
      else if (it.kind === 'dot') out.push(`<circle cx="${X}" cy="${Y}" r="${it.r.toFixed(2)}" fill="${escH(c)}"/>`);
      else if (it.kind === 'ring') out.push(`<circle cx="${X}" cy="${Y}" r="${it.r.toFixed(2)}" fill="none" stroke="${escH(c)}" stroke-width="${it.lw.toFixed(2)}"/>`);
    });
  });
  return `<g transform="translate(${(o.x || 0).toFixed(2)} ${(o.y || 0).toFixed(2)})${o.rotate ? ` rotate(${o.rotate})` : ''}"${o.attrs ? ` ${o.attrs}` : ''}>${out.join('')}</g>`;
}
let MEASURE = null;
function measureContext() {
  if (MEASURE) return MEASURE;
  if (typeof document !== 'undefined') { MEASURE = document.createElement('canvas').getContext('2d'); return MEASURE; }
  MEASURE = { font: '10px Arial', save() {}, restore() {}, measureText(t) { const m = /([\d.]+)px/.exec(this.font); return { width: String(t).length * (m ? +m[1] : 10) * 0.55 }; } };
  return MEASURE;
}
