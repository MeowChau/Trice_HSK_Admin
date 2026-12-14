import {
  defaultCatalog,
  drawWeighted,
  examAward,
  examFingerprint,
  petTier,
  pkAward,
  streakAward,
  validateCatalog,
  weekStart,
} from './pet-rules';

describe('Linh thú rules', () => {
  it('should calculate PK tiers and reward bounds from HSK', () => {
    expect([pkAward(1, false), pkAward(1, null), pkAward(1, true)]).toEqual([
      6, 8, 10,
    ]);
    expect([pkAward(4, false), pkAward(4, null), pkAward(4, true)]).toEqual([
      7, 10, 12,
    ]);
    expect([pkAward(9, false), pkAward(9, null), pkAward(9, true)]).toEqual([
      8, 11, 14,
    ]);
  });

  it('should use Vietnam Monday even when UTC still falls on Sunday', () => {
    expect(weekStart(new Date('2026-12-13T16:59:59Z'))).toBe('2026-12-07');
    expect(weekStart(new Date('2026-12-13T17:00:00Z'))).toBe('2026-12-14');
  });

  it('should apply the documented streak and evolution milestones', () => {
    expect(
      [5, 10, 15, 20, 25, 30].reduce((sum, days) => sum + streakAward(days), 0),
    ).toBe(300);
    expect(streakAward(35)).toBe(50);
    expect(petTier('common', 99)).toBe('baby');
    expect(petTier('common', 100)).toBe('common');
    expect(petTier('common', 300)).toBe('rare');
    expect(petTier('common', 640)).toBe('shiny');
    expect(petTier('rare', 300)).toBe('shiny');
  });

  it('should group exam variants with reordered questions', () => {
    const example = [11, 2, 19].map((id) => ({ id, question: null }));
    expect(examFingerprint(example)).toBe(
      examFingerprint(example.slice().reverse()),
    );
    expect(examFingerprint(example)).not.toBe(
      examFingerprint(example.slice(1)),
    );
    expect(examAward(240, 300, 5)).toBe(38);
  });

  it('should reject a Gacha setting with an unavailable guaranteed prize', () => {
    expect(validateCatalog(defaultCatalog)).toEqual(defaultCatalog);
    const altered = structuredClone(defaultCatalog);
    altered.prizes.shiny = [];
    expect(() => validateCatalog(altered)).toThrow();
    expect(
      drawWeighted(
        ['a', 'b'],
        (key) => (key === 'a' ? 3 : 1),
        () => 3,
      ),
    ).toBe('b');
  });
});
