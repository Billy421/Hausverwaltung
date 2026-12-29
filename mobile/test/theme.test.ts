import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyTheme } from '../src/lib/theme';

describe('mobile theme', () => {
  let colorSchemeMeta: HTMLMetaElement;
  let themeColorMeta: HTMLMetaElement;

  beforeEach(() => {
    document.head.replaceChildren();
    colorSchemeMeta = document.createElement('meta');
    colorSchemeMeta.name = 'color-scheme';
    colorSchemeMeta.content = 'light dark';
    document.head.appendChild(colorSchemeMeta);

    themeColorMeta = document.createElement('meta');
    themeColorMeta.name = 'theme-color';
    themeColorMeta.content = '#047857';
    document.head.appendChild(themeColorMeta);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sets dark color-scheme and desktop charcoal theme-color', () => {
    applyTheme('dark');
    expect(colorSchemeMeta.getAttribute('content')).toBe('dark');
    expect(themeColorMeta.getAttribute('content')).toBe('#18181b');
  });

  it('sets light color-scheme and emerald theme-color', () => {
    applyTheme('light');
    expect(colorSchemeMeta.getAttribute('content')).toBe('light');
    expect(themeColorMeta.getAttribute('content')).toBe('#047857');
  });

  it('follows system preference for theme-color when set to system', () => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn().mockReturnValue({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }),
    });

    applyTheme('system');
    expect(colorSchemeMeta.getAttribute('content')).toBe('light dark');
    expect(themeColorMeta.getAttribute('content')).toBe('#18181b');
  });
});
