import { describe, it, expect } from 'vitest';
import { transliterateDevanagari } from './DevanagariTransliterator';
import { canonicalizeForIndex } from './HindiMarathiDictionary';

describe('DevanagariTransliterator', () => {
  it('transliterates common Hindi/Marathi worship words with schwa handling', () => {
    expect(transliterateDevanagari('प्रभु')).toBe('prabhu');
    expect(transliterateDevanagari('महिमा')).toBe('mahima');
    expect(transliterateDevanagari('यहोवा')).toBe('yahova');
    expect(transliterateDevanagari('येशु')).toBe('yeshu');
    expect(transliterateDevanagari('नमन')).toBe('naman');
    expect(transliterateDevanagari('वंदना')).toBe('vandana');
  });

  it('aligns with HindiMarathiDictionary canonical forms', () => {
    const romanized = canonicalizeForIndex(transliterateDevanagari('यहोवा की स्तुति महिमा'));
    expect(romanized).toContain('yahova');
    expect(romanized).toContain('stuti');
    expect(romanized).toContain('mahima');
  });
});
