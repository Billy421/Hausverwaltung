import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  HelpCircle,
  Search,
  X,
} from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import {
  findTopicForPath,
  getTopicById,
  searchHelpTopics,
} from '../../help/helpUtils';
import { HelpTopicContent } from './HelpTopicContent';

interface HelpDrawerProps {
  open: boolean;
  onClose: () => void;
}

export function HelpDrawer({ open, onClose }: HelpDrawerProps) {
  const location = useLocation();
  const contextualTopic = useMemo(
    () => findTopicForPath(location.pathname),
    [location.pathname]
  );

  const [selectedTopicId, setSelectedTopicId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    setSelectedTopicId(null);
    setSearchQuery('');
  }, [location.pathname]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  const activeTopic =
    (selectedTopicId ? getTopicById(selectedTopicId) : undefined) ??
    contextualTopic;

  const searchResults = useMemo(
    () => searchHelpTopics(searchQuery),
    [searchQuery]
  );

  const isSearching = searchQuery.trim().length > 0;
  const showingOtherTopic =
    selectedTopicId !== null && activeTopic.id !== contextualTopic.id;

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Kontexthilfe"
    >
      <div
        className="fixed inset-0 bg-black/45 dark:bg-black/70"
        onClick={onClose}
      />

      <aside className="relative z-10 flex h-full w-full max-w-lg flex-col bg-white shadow-2xl">
        {/* Kopf */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
              <HelpCircle className="h-4.5 w-4.5" />
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-900">
                Online-Hilfe
              </p>
              <p className="text-xs text-slate-500">
                Kontexthilfe · Taste F1
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
            aria-label="Hilfe schließen"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Schnellsuche */}
        <div className="border-b border-slate-200 bg-stone-50 px-5 py-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Hilfe durchsuchen (z. B. CSV, Kaution, Anlage V)…"
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-8 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none"
            />
            {isSearching && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-700"
                aria-label="Suche leeren"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {!isSearching && showingOtherTopic && (
            <button
              type="button"
              onClick={() => setSelectedTopicId(null)}
              className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 hover:underline"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Zurück zur Seitenhilfe ({contextualTopic.shortTitle})</span>
            </button>
          )}
        </div>

        {/* Inhalt */}
        <div className="flex-1 overflow-y-auto px-5 py-5">
          {isSearching ? (
            <div className="space-y-3">
              <p className="text-xs font-medium text-slate-500">
                {searchResults.length === 0
                  ? 'Keine passenden Hilfethemen gefunden.'
                  : `${searchResults.length} ${searchResults.length === 1 ? 'Treffer' : 'Treffer'} für „${searchQuery.trim()}“`}
              </p>
              {searchResults.map(({ topic, snippet }) => (
                <button
                  key={topic.id}
                  type="button"
                  onClick={() => {
                    setSelectedTopicId(topic.id);
                    setSearchQuery('');
                  }}
                  className="block w-full rounded-lg border border-slate-200 bg-white p-3.5 text-left transition-colors hover:border-emerald-300 hover:bg-emerald-50/40"
                >
                  <p className="text-sm font-semibold text-slate-900">
                    {topic.title}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    {snippet}
                  </p>
                </button>
              ))}
            </div>
          ) : (
            <HelpTopicContent
              topic={activeTopic}
              compact
              onSelectTopic={(id) => setSelectedTopicId(id)}
              onNavigateApp={onClose}
            />
          )}
        </div>

        {/* Fuß */}
        <div className="flex items-center justify-between border-t border-slate-200 bg-stone-50 px-5 py-3">
          <span className="text-xs text-slate-500">
            Escape zum Schließen
          </span>
          <Link
            to={`/hilfe/${activeTopic.id}`}
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-emerald-800"
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>Im Hilfecenter öffnen</span>
          </Link>
        </div>
      </aside>
    </div>
  );
}
