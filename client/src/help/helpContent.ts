import { CLOSING_TOPICS } from './topics/closing';
import { FINANCES_TOPICS } from './topics/finances';
import { GETTING_STARTED_TOPICS } from './topics/gettingStarted';
import { MASTER_DATA_TOPICS } from './topics/masterData';
import { OPERATIONS_TOPICS } from './topics/operations';
import type { HelpCategory, HelpTopic } from './types';

export const HELP_CATEGORIES: HelpCategory[] = [
  {
    id: 'einstieg',
    label: 'Einstieg & Überblick',
    description: 'Schnellstart, Dashboard und Objekt-Stammdaten',
  },
  {
    id: 'stammdaten',
    label: 'Stammdaten & Verträge',
    description: 'Einheiten, Mieter, Kontakte und Mietverträge',
  },
  {
    id: 'finanzen',
    label: 'Finanzen & Abrechnung',
    description: 'Zahlungen, Ausgaben, Zähler und Nebenkosten',
  },
  {
    id: 'betrieb',
    label: 'Betrieb & Kommunikation',
    description: 'Instandhaltung, Termine, Schreiben und Protokolle',
  },
  {
    id: 'abschluss',
    label: 'Steuer & Sicherheit',
    description: 'Anlage V, Reporting, ZIP-Backups und Passwortschutz',
  },
];

export const HELP_TOPICS: HelpTopic[] = [
  ...GETTING_STARTED_TOPICS,
  ...MASTER_DATA_TOPICS,
  ...FINANCES_TOPICS,
  ...OPERATIONS_TOPICS,
  ...CLOSING_TOPICS,
];

export const HELP_LAST_UPDATED: string = HELP_TOPICS.reduce(
  (latest, topic) => (topic.lastUpdated > latest ? topic.lastUpdated : latest),
  '2026-01-01'
);
