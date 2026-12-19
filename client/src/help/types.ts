export type HelpCategoryId =
  | 'einstieg'
  | 'stammdaten'
  | 'finanzen'
  | 'betrieb'
  | 'abschluss';

export interface HelpCategory {
  id: HelpCategoryId;
  label: string;
  description: string;
}

export interface HelpBullet {
  label: string;
  text: string;
}

export interface HelpSection {
  id: string;
  heading: string;
  paragraphs?: string[];
  steps?: string[];
  bullets?: HelpBullet[];
  tip?: string;
  warning?: string;
}

export interface HelpFaq {
  question: string;
  answer: string;
}

export interface HelpTopic {
  id: string;
  category: HelpCategoryId;
  title: string;
  shortTitle: string;
  summary: string;
  primaryRoute?: string;
  routePatterns: string[];
  /**
   * Relative Pfade ab `client/src/` (z. B. `pages/UnitsPage.tsx` oder
   * `components/payments/DunningTab.tsx`), die durch dieses Hilfethema
   * dokumentiert werden. Wird von `scripts/check-help-sync.ts` geprüft.
   */
  coveredFiles: string[];
  keywords: string[];
  /** ISO-Datum YYYY-MM-DD der letzten inhaltlichen Aktualisierung */
  lastUpdated: string;
  sections: HelpSection[];
  faqs?: HelpFaq[];
  relatedTopicIds?: string[];
}

export interface HelpSearchResult {
  topic: HelpTopic;
  score: number;
  snippet: string;
}
