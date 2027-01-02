/**
 * Schwa-aware Devanagari → Roman (Latin) transliterator for Hindi and Marathi lyrics search.
 * Converts Devanagari script into everyday Hinglish/Romanized tokens so English queries
 * match Hindi/Marathi lyrics (e.g., "प्रभु" → "prabhu", "महिमा" → "mahima", "यहोवा" → "yahova").
 */

const CONSONANTS: Record<string, string> = {
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'ng',
  'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'ny',
  'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n',
  'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
  'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm',
  'य': 'y', 'र': 'r', 'ल': 'l', 'ळ': 'l', 'व': 'v',
  'श': 'sh', 'ष': 'sh', 'स': 's', 'ह': 'h',
  // Nukta consonants
  'क़': 'q', 'ख़': 'kh', 'ग़': 'g', 'ज़': 'z',
  'ड़': 'd', 'ढ़': 'dh', 'फ़': 'f', 'य़': 'y',
  // Precomposed nukta codepoints
  '\u0958': 'q', '\u0959': 'kh', '\u095A': 'g', '\u095B': 'z',
  '\u095C': 'd', '\u095D': 'dh', '\u095E': 'f', '\u095F': 'y',
};

const VOWELS: Record<string, string> = {
  'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'i', 'उ': 'u', 'ऊ': 'u',
  'ऋ': 'ri', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au',
  'ऑ': 'o', 'ॲ': 'a', 'ऍ': 'e',
};

const MATRAS: Record<string, string> = {
  'ा': 'a', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u',
  'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au',
  'ॉ': 'o', 'ॅ': 'e',
};

const NASALS: Record<string, string> = {
  'ं': 'n',
  'ँ': 'n',
};

const HALANT = '्';
const NUKTA = '़';

const DIGITS: Record<string, string> = {
  '०': '0', '१': '1', '२': '2', '३': '3', '४': '4',
  '५': '5', '६': '6', '७': '7', '८': '8', '९': '9',
};

export function containsDevanagari(text: string): boolean {
  return /[\u0900-\u097F]/.test(text);
}

function isDevanagariWordChar(ch: string | undefined): boolean {
  if (!ch) return false;
  return /[\u0900-\u097F]/.test(ch);
}

/**
 * Transliterate Devanagari text to lowercase Roman script with schwa handling.
 */
export function transliterateDevanagari(text: string): string {
  if (!text) return '';

  let out = '';
  const len = text.length;

  for (let i = 0; i < len; i++) {
    const ch = text[i];

    // Special conjunct: ज्ञ → gy
    if (ch === 'ज' && text[i + 1] === HALANT && text[i + 2] === 'ञ') {
      out += 'gy';
      i += 2;
      const after = text[i + 1];
      if (!after || (!MATRAS[after] && after !== HALANT)) {
        if (isDevanagariWordChar(after)) {
          out += 'a';
        }
      }
      continue;
    }

    // Consonant + optional nukta
    let base = CONSONANTS[ch];
    if (base !== undefined) {
      if (text[i + 1] === NUKTA) {
        const nuktaForm = CONSONANTS[ch + NUKTA];
        if (nuktaForm !== undefined) {
          base = nuktaForm;
        }
        i++;
      }

      out += base;

      const next = text[i + 1];
      if (next === HALANT) {
        // Halant suppresses inherent 'a'
        i++;
      } else if (next && MATRAS[next] !== undefined) {
        // Explicit vowel sign replaces inherent 'a'
        out += MATRAS[next];
        i++;
      } else if (next && isDevanagariWordChar(next)) {
        // Inherent 'a' (schwa) when followed by another Devanagari char in the word
        // (including anusvara/chandrabindu, e.g. वंदना → vandana)
        out += 'a';
      }
      continue;
    }

    if (VOWELS[ch] !== undefined) {
      out += VOWELS[ch];
    } else if (MATRAS[ch] !== undefined) {
      out += MATRAS[ch];
    } else if (NASALS[ch] !== undefined) {
      out += NASALS[ch];
    } else if (ch === 'ः') {
      out += 'h';
    } else if (ch === 'ऽ' || ch === HALANT || ch === NUKTA) {
      // Skip silent markers
    } else if (DIGITS[ch] !== undefined) {
      out += DIGITS[ch];
    } else {
      out += ch;
    }
  }

  return out;
}
