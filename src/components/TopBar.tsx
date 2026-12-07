import { useState } from 'react';
import { KeyRound, LogOut, Menu, X } from 'lucide-react';
import type { UserAccount } from '../types/exam';

export type AppRoute =
  | 'auth'
  | 'catalog'
  | 'create'
  | 'results'
  | 'account'
  | 'briefing'
  | 'runner'
  | 'review';

interface TopBarProps {
  activeRoute: AppRoute;
  attemptCount: number;
  currentUser: UserAccount | null;
  onNavigate: (route: 'auth' | 'catalog' | 'create' | 'results' | 'account') => void;
  onOpenSecurity?: () => void;
  onSignOut: () => void;
}

export function TopBar({
  activeRoute,
  attemptCount,
  currentUser,
  onNavigate,
  onOpenSecurity,
  onSignOut,
}: TopBarProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const isCatalog = activeRoute === 'catalog' || activeRoute === 'briefing';
  const isResults = activeRoute === 'results' || activeRoute === 'review';
  const isCreate = activeRoute === 'create';
  const isAccount = activeRoute === 'account';
  const canAuthor = currentUser?.role === 'teacher' || currentUser?.role === 'institution';

  const handleNavClick = (target: 'auth' | 'catalog' | 'create' | 'results' | 'account') => {
    setMobileMenuOpen(false);
    onNavigate(target);
  };

  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200 print:hidden">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-4 lg:gap-8">
        <button
          type="button"
          onClick={() => handleNavClick('catalog')}
          aria-label="Acadex Home"
          className="h-8 w-24 sm:h-9 sm:w-28 md:w-32 overflow-hidden flex items-center justify-center shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-600 rounded"
        >
          <img
            src="/assets/aistudio/acadex_logo_d852abec.jpeg"
            alt="Acadex"
            className="w-[122px] sm:w-[140px] md:w-[156px] max-w-none h-auto object-center mix-blend-multiply select-none"
          />
        </button>

        <nav
          aria-label="Primary"
          className="hidden md:flex items-center gap-4 lg:gap-6 text-sm font-medium text-slate-600"
        >
          <button
            type="button"
            onClick={() => handleNavClick('catalog')}
            className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              isCatalog
                ? 'border-brand-600 text-slate-900 font-semibold'
                : 'border-transparent hover:text-slate-900'
            }`}
          >
            Exams
          </button>

          {canAuthor && (
            <button
              type="button"
              onClick={() => handleNavClick('create')}
              className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                isCreate
                  ? 'border-brand-600 text-slate-900 font-semibold'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              Create Exam
            </button>
          )}

          <button
            type="button"
            onClick={() => handleNavClick('results')}
            className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              isResults
                ? 'border-brand-600 text-slate-900 font-semibold'
                : 'border-transparent hover:text-slate-900'
            }`}
          >
            Results{attemptCount > 0 ? ` (${attemptCount})` : ''}
          </button>

          {currentUser && (
            <button
              type="button"
              onClick={() => handleNavClick('account')}
              className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                isAccount
                  ? 'border-brand-600 text-slate-900 font-semibold'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              {currentUser.role === 'institution' ? 'Institution' : 'Account'}
            </button>
          )}
        </nav>

        <div className="flex items-center gap-2 lg:gap-3 shrink-0">
          {currentUser && onOpenSecurity && (
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onOpenSecurity();
              }}
              title="Password & Recovery Key"
              aria-label="Password and Recovery Key"
              className="hidden md:inline-flex items-center gap-1.5 px-2.5 lg:px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <KeyRound className="w-3.5 h-3.5 text-brand-700" aria-hidden="true" />
              <span className="hidden lg:inline">Security</span>
            </button>
          )}

          {!currentUser ? (
            <button
              type="button"
              onClick={() => handleNavClick('auth')}
              className="px-3.5 sm:px-4 py-2 text-xs font-semibold text-white bg-brand-600 rounded-lg hover:bg-brand-700 transition-colors whitespace-nowrap shrink-0"
            >
              Sign In
            </button>
          ) : canAuthor && !isCreate ? (
            <button
              type="button"
              onClick={() => handleNavClick('create')}
              className="px-3 sm:px-4 py-2 text-xs font-semibold text-white bg-brand-600 rounded-lg hover:bg-brand-700 transition-colors whitespace-nowrap shrink-0"
            >
              <span className="sm:hidden">New Exam</span>
              <span className="hidden sm:inline">New Assessment</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onSignOut();
              }}
              className="px-3 sm:px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              Sign Out
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-primary-nav"
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="md:hidden inline-flex items-center justify-center w-10 h-10 text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors shrink-0"
          >
            {mobileMenuOpen ? (
              <X className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Menu className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {mobileMenuOpen && (
        <nav
          id="mobile-primary-nav"
          aria-label="Mobile navigation"
          className="md:hidden border-t border-slate-200 bg-white px-4 py-3 space-y-1"
        >
          <button
            type="button"
            onClick={() => handleNavClick('catalog')}
            className={`w-full min-h-[44px] px-3 rounded-lg flex items-center justify-between text-sm transition-colors ${
              isCatalog
                ? 'bg-brand-50 text-brand-900 font-semibold'
                : 'text-slate-700 hover:bg-slate-50'
            }`}
          >
            <span>Exams</span>
          </button>

          {canAuthor && (
            <button
              type="button"
              onClick={() => handleNavClick('create')}
              className={`w-full min-h-[44px] px-3 rounded-lg flex items-center justify-between text-sm transition-colors ${
                isCreate
                  ? 'bg-brand-50 text-brand-900 font-semibold'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span>Create Exam</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => handleNavClick('results')}
            className={`w-full min-h-[44px] px-3 rounded-lg flex items-center justify-between text-sm transition-colors ${
              isResults
                ? 'bg-brand-50 text-brand-900 font-semibold'
                : 'text-slate-700 hover:bg-slate-50'
            }`}
          >
            <span>Results</span>
            {attemptCount > 0 && (
              <span className="font-mono text-xs tabular-nums text-slate-500">
                {attemptCount}
              </span>
            )}
          </button>

          {currentUser && (
            <button
              type="button"
              onClick={() => handleNavClick('account')}
              className={`w-full min-h-[44px] px-3 rounded-lg flex items-center justify-between text-sm transition-colors ${
                isAccount
                  ? 'bg-brand-50 text-brand-900 font-semibold'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span>{currentUser.role === 'institution' ? 'Institution' : 'Account'}</span>
            </button>
          )}

          {currentUser && (
            <div className="pt-2 mt-2 border-t border-slate-100 flex flex-col gap-1">
              {onOpenSecurity && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenSecurity();
                  }}
                  className="w-full min-h-[44px] px-3 rounded-lg flex items-center gap-2 text-sm text-slate-700 hover:bg-slate-50 transition-colors"
                >
                  <KeyRound className="w-4 h-4 text-brand-700" aria-hidden="true" />
                  <span>Password &amp; Recovery Key</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onSignOut();
                }}
                className="w-full min-h-[44px] px-3 rounded-lg flex items-center gap-2 text-sm text-red-700 hover:bg-red-50 transition-colors"
              >
                <LogOut className="w-4 h-4" aria-hidden="true" />
                <span>Sign Out</span>
              </button>
            </div>
          )}
        </nav>
      )}
    </header>
  );
}
