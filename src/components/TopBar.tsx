export type AppRoute = 'catalog' | 'create' | 'results' | 'briefing' | 'runner' | 'review';

interface TopBarProps {
  activeRoute: AppRoute;
  attemptCount: number;
  onNavigate: (route: 'catalog' | 'create' | 'results') => void;
}

export function TopBar({ activeRoute, attemptCount, onNavigate }: TopBarProps) {
  const isCatalog = activeRoute === 'catalog' || activeRoute === 'briefing';
  const isResults = activeRoute === 'results' || activeRoute === 'review';
  const isCreate = activeRoute === 'create';

  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200 print:hidden">
      <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
        <button
          type="button"
          onClick={() => onNavigate('catalog')}
          aria-label="Acadex Home"
          className="h-9 w-32 overflow-hidden flex items-center justify-center shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-600 rounded"
        >
          <img
            src="/assets/aistudio/acadex_logo_d852abec.jpeg"
            alt="Acadex"
            className="w-[156px] max-w-none h-auto object-center mix-blend-multiply select-none"
          />
        </button>

        <nav
          aria-label="Primary"
          className="flex items-center gap-6 text-sm font-medium text-slate-600"
        >
          <button
            type="button"
            onClick={() => onNavigate('catalog')}
            className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              isCatalog
                ? 'border-brand-600 text-slate-900 font-semibold'
                : 'border-transparent hover:text-slate-900'
            }`}
          >
            Exams
          </button>
          <button
            type="button"
            onClick={() => onNavigate('create')}
            className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              isCreate
                ? 'border-brand-600 text-slate-900 font-semibold'
                : 'border-transparent hover:text-slate-900'
            }`}
          >
            Create Exam
          </button>
          <button
            type="button"
            onClick={() => onNavigate('results')}
            className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              isResults
                ? 'border-brand-600 text-slate-900 font-semibold'
                : 'border-transparent hover:text-slate-900'
            }`}
          >
            Results{attemptCount > 0 ? ` (${attemptCount})` : ''}
          </button>
        </nav>

        <div className="flex items-center shrink-0">
          {isCreate ? (
            <button
              type="button"
              onClick={() => onNavigate('catalog')}
              className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              Browse Exams
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onNavigate('create')}
              className="px-4 py-2 text-xs font-semibold text-white bg-brand-600 rounded-lg hover:bg-brand-700 transition-colors whitespace-nowrap shrink-0"
            >
              New Assessment
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
