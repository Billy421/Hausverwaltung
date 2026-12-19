import { formatDateDe } from '@hausverwaltung/shared';
import { BookOpen, Search, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { HelpTopicContent } from '../components/help/HelpTopicContent';
import {
  HELP_CATEGORIES,
  HELP_LAST_UPDATED,
  HELP_TOPICS,
} from '../help/helpContent';
import { getTopicById, searchHelpTopics } from '../help/helpUtils';

export function HelpPage() {
  const { topicId } = useParams<{ topicId?: string }>();
  const navigate = useNavigate();
  const [searchQuery, setSearchQuery] = useState('');

  const activeTopic = useMemo(() => {
    if (topicId) {
      return getTopicById(topicId) ?? getTopicById('schnellstart') ?? HELP_TOPICS[0];
    }
    return getTopicById('schnellstart') ?? HELP_TOPICS[0];
  }, [topicId]);

  const searchResults = useMemo(
    () => searchHelpTopics(searchQuery),
    [searchQuery]
  );

  const isSearching = searchQuery.trim().length > 0;

  return (
    <div className="space-y-6">
      {/* Kopf */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-emerald-700">
            <BookOpen className="h-5 w-5" />
            <span className="text-xs font-semibold uppercase tracking-wider">
              Handbuch &amp; Anleitungen
            </span>
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            Online-Hilfe &amp; Handbuch
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Alle Funktionen der Hausverwaltung verständlich erklärt – jederzeit offline verfügbar (Stand: {formatDateDe(HELP_LAST_UPDATED)}).
          </p>
        </div>

        <div className="relative w-full sm:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Hilfe durchsuchen…"
            aria-label="Online-Hilfe durchsuchen"
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none"
          />
          {isSearching && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-700"
              aria-label="Suche zurücksetzen"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Hauptbereich */}
      <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
        {/* Themennavigation */}
        <aside className="rounded-xl border border-slate-200 bg-white p-4 lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)] lg:self-start lg:overflow-y-auto">
          <nav aria-label="Hilfethemen" className="space-y-5">
            {HELP_CATEGORIES.map((category) => {
              const topics = HELP_TOPICS.filter((t) => t.category === category.id);
              if (topics.length === 0) return null;

              return (
                <div key={category.id}>
                  <p className="px-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    {category.label}
                  </p>
                  <ul className="mt-1.5 space-y-0.5">
                    {topics.map((topic) => {
                      const isActive = !isSearching && activeTopic.id === topic.id;
                      return (
                        <li key={topic.id}>
                          <Link
                            to={`/hilfe/${topic.id}`}
                            onClick={() => setSearchQuery('')}
                            className={`block rounded-lg px-2.5 py-1.5 text-sm font-medium transition-colors ${
                              isActive
                                ? 'bg-emerald-50 text-emerald-800'
                                : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                            }`}
                          >
                            {topic.shortTitle}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
          </nav>
        </aside>

        {/* Themeninhalt oder Suchergebnisse */}
        <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-6">
          {isSearching ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
                <h2 className="text-lg font-semibold text-slate-900">
                  Suchergebnisse für „{searchQuery.trim()}“
                </h2>
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="text-xs font-medium text-emerald-800 hover:underline"
                >
                  Zurücksetzen
                </button>
              </div>

              {searchResults.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">
                  Keine passenden Hilfethemen gefunden. Versuchen Sie einen anderen Suchbegriff (z. B. „Miete“, „CSV“, „Heizkosten“ oder „Backup“).
                </p>
              ) : (
                <div className="space-y-3">
                  {searchResults.map(({ topic, snippet }) => {
                    const cat = HELP_CATEGORIES.find((c) => c.id === topic.category);
                    return (
                      <button
                        key={topic.id}
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          navigate(`/hilfe/${topic.id}`);
                        }}
                        className="block w-full rounded-lg border border-slate-200 bg-stone-50/60 p-4 text-left transition-colors hover:border-emerald-300 hover:bg-emerald-50/40"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-slate-900">
                            {topic.title}
                          </span>
                          {cat && (
                            <span className="rounded-full bg-slate-200/70 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                              {cat.label}
                            </span>
                          )}
                        </div>
                        <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                          {snippet}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <HelpTopicContent topic={activeTopic} />
          )}
        </div>
      </div>
    </div>
  );
}
