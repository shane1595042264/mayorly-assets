// A silent rehearsal. Use the spellings to try out the mouth drawings before there is a voice.
export const ALL_SOUNDS = 'My blue fish loves hot tea.';

const PAIRS = {
  sh: 'oh', ch: 'oh', th: 'l', ph: 'fv', wh: 'oo', ng: 'ee',
  oo: 'oo', ee: 'ee', ea: 'ee', ou: 'oo', ow: 'oo', ai: 'eh', ay: 'eh', oi: 'oh',
};
const LETTERS = {
  m: 'mbp', b: 'mbp', p: 'mbp', f: 'fv', v: 'fv', l: 'l',
  a: 'ah', i: 'ah', e: 'eh', h: 'eh', o: 'oh', u: 'oo', w: 'oo',
};

/** One step per sound. `end` is how far to read in the original text, even for a pair or a silent e. */
export function speech(text) {
  const steps = [];
  const pause = (ms, end) => {
    const prev = steps.at(-1);
    if (prev?.mouth === 'rest') {
      prev.ms = Math.max(prev.ms, ms);
      prev.end = end;
    } else steps.push({ mouth: 'rest', ms, end });
  };
  for (const { 0: token, index } of text.matchAll(/[a-zA-Z]+|[\p{L}\p{N}]\p{M}*|./gsu)) {
    const end = index + token.length;
    if (/^[a-zA-Z]/.test(token)) {
      const word = token.toLowerCase();
      for (let i = 0; i < word.length;) {
        const c = word[i], pair = word.slice(i, i + 2);
        // In "blue" the e is silent, in "the" it is the only vowel. "See" has one long vowel.
        if (c === 'e' && i === word.length - 1 && /[aeiouy]/.test(word.slice(0, i))) {
          steps.at(-1).end = end;
          break;
        }
        const mouth = PAIRS[pair] ?? LETTERS[c] ?? 'ee';
        i += PAIRS[pair] || c === word[i + 1] ? 2 : 1;
        steps.push({ mouth, ms: /[aeiou]/.test(c) ? 115 : 80, end: index + i });
      }
    } else if (/^[\p{L}\p{N}]/u.test(token)) {
      // A beat and a release for every digit or character, including scripts without spaces.
      steps.push({ mouth: 'ah', ms: 115, end });
      pause(70, end);
    } else if (/['’]/.test(token) && /[a-zA-Z]/.test(text[index + 1] ?? '') && steps.length) {
      steps.at(-1).end = end;
    } else {
      pause(/[.?!。！？…\n]/.test(token) ? 420 : /[,，、:;；：]/.test(token) ? 225 : 85, end);
    }
  }
  return steps;
}
