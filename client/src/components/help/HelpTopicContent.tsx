import { formatDateDe } from '@hausverwaltung/shared';
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ExternalLink,
  Lightbulb,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { HELP_CATEGORIES } from '../../help/helpContent';
import { getTopicById } from '../../help/helpUtils';
import type { HelpTopic } from '../../help/types';

interface HelpTopicContentProps {
  topic: HelpTopic;
  compact?: boolean;
  onSelectTopic?: (topicId: string) => void;
  onNavigateApp?: () => void;
}

export function HelpTopicContent({
  topic,
  compact = false,
  onSelectTopic,
  onNavigateApp,
}: HelpTopicContentProps) {
  const category = HELP_CATEGORIES.find((c) => c.id === topic.category);
  const relatedTopics = (topic.relatedTopicIds ?? [])
    .map((id) => getTopicById(id))
    .filter((t): t is HelpTopic => Boolean(t));

  return (
    <article className={compact ? 'space-y-5' : 'space-y-6'}>
      {/* Kopfzeile */}
      <header className="space-y-3 border-b border-slate-200 pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {category && (
            <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
              {category.label}
            </span>
          )}
          <span className="text-xs text-slate-500">
            Stand: {formatDateDe(topic.lastUpdated)}
          </span>
        </div>

        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h2
              className={
                compact
                  ? 'text-xl font-bold tracking-tight text-slate-900'
                  : 'text-2xl font-bold tracking-tight text-slate-900'
              }
            >
              {topic.title}
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
              {topic.summary}
            </p>
          </div>

          {topic.primaryRoute && (
            <Link
              to={topic.primaryRoute}
              onClick={onNavigateApp}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800 transition-colors hover:bg-emerald-100"
            >
              <span>Bereich öffnen</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          )}
        </div>

        {!compact && topic.sections.length > 1 && (
          <nav aria-label="Inhalt dieser Seite" className="flex flex-wrap gap-2 pt-1">
            {topic.sections.map((section) => (
              <a
                key={section.id}
                href={`#hilfe-${section.id}`}
                className="rounded-md bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-200 hover:text-slate-900"
              >
                {section.heading}
              </a>
            ))}
          </nav>
        )}
      </header>

      {/* Abschnitte */}
      <div className={compact ? 'space-y-5' : 'space-y-6'}>
        {topic.sections.map((section) => (
          <section
            key={section.id}
            id={compact ? undefined : `hilfe-${section.id}`}
            className="scroll-mt-6 space-y-3"
          >
            <h3 className="text-base font-semibold text-slate-900">
              {section.heading}
            </h3>

            {section.paragraphs?.map((paragraph, idx) => (
              <p key={idx} className="text-sm leading-relaxed text-slate-700">
                {paragraph}
              </p>
            ))}

            {section.steps && section.steps.length > 0 && (
              <ol className="space-y-2">
                {section.steps.map((step, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-3 text-sm leading-relaxed text-slate-700"
                  >
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-xs font-semibold text-emerald-800">
                      {idx + 1}
                    </span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>
            )}

            {section.bullets && section.bullets.length > 0 && (
              <ul className="space-y-2">
                {section.bullets.map((bullet, idx) => (
                  <li
                    key={idx}
                    className="rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm leading-relaxed text-slate-700"
                  >
                    <span className="font-semibold text-slate-900">
                      {bullet.label}:{' '}
                    </span>
                    <span>{bullet.text}</span>
                  </li>
                ))}
              </ul>
            )}

            {section.tip && (
              <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-sm text-emerald-900">
                <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                <div>
                  <span className="font-semibold">Tipp: </span>
                  <span>{section.tip}</span>
                </div>
              </div>
            )}

            {section.warning && (
              <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <div>
                  <span className="font-semibold">Hinweis: </span>
                  <span>{section.warning}</span>
                </div>
              </div>
            )}
          </section>
        ))}
      </div>

      {/* Häufige Fragen */}
      {topic.faqs && topic.faqs.length > 0 && (
        <section className="space-y-2.5 border-t border-slate-200 pt-5">
          <h3 className="text-base font-semibold text-slate-900">
            Häufige Fragen
          </h3>
          <div className="space-y-2">
            {topic.faqs.map((faq, idx) => (
              <details
                key={idx}
                className="group rounded-lg border border-slate-200 bg-white"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-medium text-slate-900 hover:bg-slate-50">
                  <span>{faq.question}</span>
                  <ChevronDown className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open:rotate-180" />
                </summary>
                <div className="border-t border-slate-100 px-4 py-3 text-sm leading-relaxed text-slate-700">
                  {faq.answer}
                </div>
              </details>
            ))}
          </div>
        </section>
      )}

      {/* Verwandte Themen */}
      {relatedTopics.length > 0 && (
        <section className="space-y-2.5 border-t border-slate-200 pt-5">
          <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-500">
            Verwandte Themen
          </h3>
          <div className={compact ? 'grid gap-2' : 'grid gap-2.5 sm:grid-cols-2'}>
            {relatedTopics.map((related) => {
              const cardContent = (
                <>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900">
                      {related.shortTitle}
                    </p>
                    <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">
                      {related.summary}
                    </p>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-slate-400 transition-colors group-hover:text-emerald-700" />
                </>
              );

              if (onSelectTopic) {
                return (
                  <button
                    key={related.id}
                    type="button"
                    onClick={() => onSelectTopic(related.id)}
                    className="group flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-left transition-colors hover:border-emerald-300 hover:bg-emerald-50/40"
                  >
                    {cardContent}
                  </button>
                );
              }

              return (
                <Link
                  key={related.id}
                  to={`/hilfe/${related.id}`}
                  className="group flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-left transition-colors hover:border-emerald-300 hover:bg-emerald-50/40"
                >
                  {cardContent}
                </Link>
              );
            })}
          </div>
        </section>
      )}
    </article>
  );
}
