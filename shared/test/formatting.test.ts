import { describe, expect, it } from 'vitest';
import {
  addDaysIso,
  formatAreaSqm,
  formatBillingMonthDe,
  formatCents,
  formatCentsInput,
  formatDateDe,
  parseEuroToCents,
} from '../src/formatting.js';

describe('formatting helpers', () => {
  it('parses valid German and standard euro strings to integer cents', () => {
    expect(parseEuroToCents('1.250,50')).toBe(125050);
    expect(parseEuroToCents('1.250,50 €')).toBe(125050);
    expect(parseEuroToCents('1.250')).toBe(125000);
    expect(parseEuroToCents('1.000.000')).toBe(100000000);
    expect(parseEuroToCents('1,250.50')).toBe(125050);
    expect(parseEuroToCents('850,5')).toBe(85050);
    expect(parseEuroToCents('850')).toBe(85000);
    expect(parseEuroToCents('850.50')).toBe(85050);
    expect(parseEuroToCents('0')).toBe(0);
    expect(parseEuroToCents('0,00')).toBe(0);
  });

  it('rejects negative or invalid euro strings', () => {
    expect(parseEuroToCents('')).toBeNull();
    expect(parseEuroToCents('-10,00')).toBeNull();
    expect(parseEuroToCents('abc')).toBeNull();
    expect(parseEuroToCents('12,345')).toBeNull();
    expect(parseEuroToCents('1.250.50')).toBeNull();
    expect(parseEuroToCents('100,00.50')).toBeNull();
    expect(parseEuroToCents('1.2.3')).toBeNull();
    expect(parseEuroToCents('0.500')).toBeNull();
    expect(parseEuroToCents('1,250')).toBeNull();
    expect(parseEuroToCents('99999999999999999')).toBeNull();
  });

  it('formats cents and dates in German locale', () => {
    expect(formatCents(125050).replace(/\u00a0/g, ' ')).toBe('1.250,50 €');
    expect(formatCents(-0).replace(/\u00a0/g, ' ')).toBe('0,00 €');
    expect(formatCentsInput(125050)).toBe('1250,50');
    expect(formatCentsInput(-0)).toBe('0,00');
    expect(formatDateDe('2026-03-01')).toBe('01.03.2026');
    expect(formatDateDe(null)).toBe('—');
    expect(formatAreaSqm(68.5).replace(/\u00a0/g, ' ')).toBe('68,50 m²');
    expect(formatBillingMonthDe('2026-12')).toBe('Dezember 2026');
    expect(formatBillingMonthDe('2026-01')).toBe('Januar 2026');
    expect(addDaysIso('2026-12-25', 10)).toBe('2027-01-04');
  });
});
