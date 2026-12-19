import { describe, expect, it } from 'vitest';
import {
  findTopicForPath,
  matchesRoutePattern,
  searchHelpTopics,
} from '../src/help/helpUtils';

describe('helpUtils', () => {
  it('matches exact and parameterized route patterns', () => {
    expect(matchesRoutePattern('/ausgaben', '/ausgaben')).toBe(true);
    expect(matchesRoutePattern('/ausgaben', '/ausgaben/?tab=belege#top')).toBe(true);
    expect(matchesRoutePattern('/vertraege/:id', '/vertraege/42')).toBe(true);
    expect(matchesRoutePattern('/vertraege/:id', '/vertraege/42/extra')).toBe(false);
    expect(matchesRoutePattern('/ausgaben', '/einstellungen')).toBe(false);
  });

  it('finds matching help topics and falls back to schnellstart for unknown routes', () => {
    expect(findTopicForPath('/ausgaben').id).toBe('ausgaben');
    expect(findTopicForPath('/vertraege/42').id).toBe('mietvertraege');
    expect(findTopicForPath('/einstellungen').id).toBe('backup-sicherheit');
    expect(findTopicForPath('/unbekannte-route').id).toBe('schnellstart');
  });

  it('searches help topics with ranking and handles empty/non-matching queries', () => {
    expect(searchHelpTopics('')).toEqual([]);
    expect(searchHelpTopics('   ')).toEqual([]);
    expect(searchHelpTopics('zzzz-nicht-vorhanden-123')).toEqual([]);

    const taxResults = searchHelpTopics('Anlage V');
    expect(taxResults.length).toBeGreaterThan(0);
    expect(taxResults[0].topic.id).toBe('steuer');

    const nkResults = searchHelpTopics('Nebenkosten');
    expect(nkResults.length).toBeGreaterThan(0);
  });
});
