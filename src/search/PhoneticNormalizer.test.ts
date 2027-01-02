import { describe, it, expect } from 'vitest';
import { toPhoneticSkeleton } from './PhoneticNormalizer';
import { transliterateDevanagari } from './DevanagariTransliterator';

describe('PhoneticNormalizer', () => {
  it('collapses common Hinglish spelling variants to the same skeleton', () => {
    expect(toPhoneticSkeleton('khushi')).toBe('kusi');
    expect(toPhoneticSkeleton('kushi')).toBe('kusi');
    expect(toPhoneticSkeleton('khushee')).toBe('kusi');
    expect(toPhoneticSkeleton('khusi')).toBe('kusi');

    expect(toPhoneticSkeleton('aaradhana')).toBe('aradana');
    expect(toPhoneticSkeleton('aradhana')).toBe('aradana');

    expect(toPhoneticSkeleton('vishwas')).toBe('visvas');
    expect(toPhoneticSkeleton('wishwas')).toBe('visvas');

    expect(toPhoneticSkeleton('zindagi')).toBe('jindagi');
    expect(toPhoneticSkeleton('jindagee')).toBe('jindagi');
  });

  it('works cleanly after DevanagariTransliterator', () => {
    expect(toPhoneticSkeleton(transliterateDevanagari('खुशी'))).toBe('kusi');
    expect(toPhoneticSkeleton(transliterateDevanagari('प्रार्थना'))).toBe('prartana');
    expect(toPhoneticSkeleton(transliterateDevanagari('धड़कन'))).toBe('dadakan');
  });

  it('does not collide unrelated words like nara and naam', () => {
    expect(toPhoneticSkeleton('nara')).toBe('nara');
    expect(toPhoneticSkeleton('naam')).toBe('nam');
    expect(toPhoneticSkeleton('nara')).not.toBe(toPhoneticSkeleton('naam'));
  });
});
