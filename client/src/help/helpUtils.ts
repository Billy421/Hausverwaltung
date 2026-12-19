import { HELP_TOPICS } from './helpContent';
import type { HelpSearchResult, HelpTopic } from './types';

function normalizePath(pathname: string): string {
  const withoutQuery = pathname.split('?')[0].split('#')[0];
  if (withoutQuery.length > 1 && withoutQuery.endsWith('/')) {
    return withoutQuery.slice(0, -1);
  }
  return withoutQuery || '/';
}

export function matchesRoutePattern(pattern: string, pathname: string): boolean {
  const normalizedPattern = normalizePath(pattern);
  const normalizedPath = normalizePath(pathname);

  if (normalizedPattern === normalizedPath) {
    return true;
  }

  const patternParts = normalizedPattern.split('/').filter(Boolean);
  const pathParts = normalizedPath.split('/').filter(Boolean);

  if (patternParts.length !== pathParts.length) {
    return false;
  }

  return patternParts.every(
    (part, index) => part.startsWith(':') || part === pathParts[index]
  );
}

export function getTopicById(id: string): HelpTopic | undefined {
  return HELP_TOPICS.find((topic) => topic.id === id);
}

export function findTopicForPath(pathname: string): HelpTopic {
  const match = HELP_TOPICS.find((topic) =>
    topic.routePatterns.some((pattern) => matchesRoutePattern(pattern, pathname))
  );
  return match ?? getTopicById('schnellstart') ?? HELP_TOPICS[0];
}

function collectTopicTexts(topic: HelpTopic): string[] {
  const texts: string[] = [];
  for (const section of topic.sections) {
    texts.push(section.heading);
    if (section.paragraphs) texts.push(...section.paragraphs);
    if (section.steps) texts.push(...section.steps);
    if (section.bullets) {
      for (const bullet of section.bullets) {
        texts.push(`${bullet.label}: ${bullet.text}`);
      }
    }
    if (section.tip) texts.push(section.tip);
    if (section.warning) texts.push(section.warning);
  }
  if (topic.faqs) {
    for (const faq of topic.faqs) {
      texts.push(faq.question);
      texts.push(faq.answer);
    }
  }
  return texts;
}

function buildSnippet(topic: HelpTopic, terms: string[]): string {
  const allTexts = collectTopicTexts(topic);
  for (const text of allTexts) {
    const lower = text.toLowerCase();
    if (terms.some((term) => lower.includes(term))) {
      return text.length > 160 ? `${text.slice(0, 157).trimEnd()}…` : text;
    }
  }
  return topic.summary;
}

export function searchHelpTopics(query: string): HelpSearchResult[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) {
    return [];
  }

  const terms = normalized.split(/\s+/).filter(Boolean);
  const results: HelpSearchResult[] = [];

  for (const topic of HELP_TOPICS) {
    const titleLower = topic.title.toLowerCase();
    const shortTitleLower = topic.shortTitle.toLowerCase();
    const summaryLower = topic.summary.toLowerCase();
    const keywordsLower = topic.keywords.map((k) => k.toLowerCase());
    const bodyLower = collectTopicTexts(topic).join(' ').toLowerCase();

    let score = 0;
    let allTermsMatch = true;

    for (const term of terms) {
      let termMatched = false;

      if (titleLower === term || shortTitleLower === term) {
        score += 20;
        termMatched = true;
      } else if (titleLower.includes(term) || shortTitleLower.includes(term)) {
        score += 12;
        termMatched = true;
      }

      if (keywordsLower.some((k) => k === term)) {
        score += 10;
        termMatched = true;
      } else if (keywordsLower.some((k) => k.includes(term))) {
        score += 6;
        termMatched = true;
      }

      if (summaryLower.includes(term)) {
        score += 5;
        termMatched = true;
      }

      if (bodyLower.includes(term)) {
        score += 2;
        termMatched = true;
      }

      if (!termMatched) {
        allTermsMatch = false;
      }
    }

    if (allTermsMatch && score > 0) {
      if (titleLower.includes(normalized)) {
        score += 8;
      }
      results.push({
        topic,
        score,
        snippet: buildSnippet(topic, terms),
      });
    }
  }

  return results.sort((a, b) => b.score - a.score || a.topic.title.localeCompare(b.topic.title, 'de'));
}
