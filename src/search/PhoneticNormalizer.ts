/**
 * Phonetic Normalizer for Hindi, Marathi, and Hinglish/Romanized song search.
 * Collapses common Hinglish spelling variations into a single phonetic skeleton
 * (e.g. "khushi" / "kushi" / "khushee" → "kusi", "vishwas" / "wishwas" → "visvas").
 */

export function isIndicOrNonEnglish(language?: string): boolean {
  if (!language) return true;
  const norm = language.trim().toLowerCase();
  return norm !== 'english' && norm !== 'eng' && norm !== 'en';
}

export function toPhoneticSkeleton(text: string): string {
  if (!text) return '';

  return text
    .toLowerCase()
    // Keep ASCII letters, digits, and whitespace (Devanagari should already be transliterated)
    .replace(/[^a-z0-9\s]/g, ' ')
    // Collapse long / doubled vowels
    .replace(/aa+/g, 'a')
    .replace(/(ee+|ii+)/g, 'i')
    .replace(/(oo+|uu+)/g, 'u')
    // Merge common consonant equivalents
    .replace(/w/g, 'v')
    .replace(/z/g, 'j')
    .replace(/ph/g, 'f')
    .replace(/q/g, 'k')
    // Collapse aspirated consonants (kh→k, gh→g, jh→j, th→t, dh→d, bh→b, sh→s, chh→ch)
    .replace(/chh/g, 'ch')
    .replace(/([kgjtdbs])h/g, '$1')
    // Collapse repeated consecutive letters (e.g. "ll" → "l", "tt" → "t")
    .replace(/([a-z])\1+/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}
