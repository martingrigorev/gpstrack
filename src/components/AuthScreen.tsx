import { useState, type FormEvent } from 'react';
import { Lock, Moon, Palette, ShieldCheck, Sun } from 'lucide-react';
import { api } from '../api/client';
import type { LoginResponse } from '../types/tracker';
import { getLangMeta, getNextLang, getTranslations, type AppLang } from '../utils/i18n';
import { getThemeMeta, type AppTheme } from '../utils/themes';

interface AuthScreenProps {
  configured: boolean;
  onAuthenticated: (result: LoginResponse) => void;
  theme: AppTheme;
  onCycleTheme: () => void;
  lang: AppLang;
  onSelectLang: (lang: AppLang) => void;
}

export function AuthScreen({
  configured,
  onAuthenticated,
  theme,
  onCycleTheme,
  lang,
  onSelectLang,
}: AuthScreenProps) {
  const t = getTranslations(lang);
  const langMeta = getLangMeta(lang);
  const themeMeta = getThemeMeta(theme, lang);
  const [username, setUsername] = useState('admin');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');

    if (!configured) {
      if (password.length < 8) {
        setError(t.auth.errMinPassword);
        return;
      }
      if (password !== confirmPassword) {
        setError(t.auth.errMismatch);
        return;
      }
    }

    setSubmitting(true);
    try {
      const result = configured
        ? await api.login(username.trim(), password)
        : await api.setupAdmin(
            username.trim() || 'admin',
            displayName.trim() || t.auth.defaultAdminDisplay,
            password,
          );
      onAuthenticated(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.auth.errFailed);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex items-center justify-center p-6">
      <div className="absolute top-4 right-4 flex items-center gap-2">
        <button
          type="button"
          onClick={() => onSelectLang(getNextLang(lang))}
          title={`${t.languageLabel}: ${langMeta.nativeLabel}`}
          aria-label={`${t.languageLabel}: ${langMeta.nativeLabel}`}
          className="px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
        >
          {langMeta.shortLabel}
        </button>

        <button
          type="button"
          onClick={onCycleTheme}
          title={`${t.themePrefix}: ${themeMeta.localizedLabel}`}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
        >
          {theme === 'light' ? (
            <Sun className="w-3.5 h-3.5 text-emerald-600" />
          ) : theme === 'dark' ? (
            <Moon className="w-3.5 h-3.5 text-emerald-400" />
          ) : (
            <Palette className="w-3.5 h-3.5 text-emerald-400" />
          )}
          <span>{themeMeta.localizedLabel}</span>
        </button>
      </div>

      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 sm:p-8 shadow-sm">
        <div className="flex items-center gap-3 mb-6">
          <img src="/icon.svg" alt="" className="w-10 h-10 rounded-lg shrink-0" />
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <span>{t.brandName}</span>
              {configured ? (
                <Lock className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              )}
            </h1>
            {!configured && (
              <p className="text-xs text-slate-500 dark:text-slate-400">{t.auth.setupSubtitle}</p>
            )}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              {t.auth.username}
            </label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              required
              className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              placeholder="admin"
            />
          </div>

          {!configured && (
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                {t.auth.displayName}
              </label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                placeholder={t.auth.defaultAdminDisplay}
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              {t.auth.password} {!configured && t.auth.passwordMinHint}
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={configured ? 'current-password' : 'new-password'}
              required
              minLength={configured ? 1 : 8}
              className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              placeholder={t.auth.passwordPlaceholder}
            />
          </div>

          {!configured && (
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                {t.auth.confirmPassword}
              </label>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                required
                minLength={8}
                className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                placeholder={t.auth.confirmPlaceholder}
              />
            </div>
          )}

          {error && (
            <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 px-4 text-sm font-medium text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
          >
            {submitting
              ? t.auth.checking
              : configured
                ? t.auth.signIn
                : t.auth.createAdminAndEnter}
          </button>
        </form>
      </div>
    </div>
  );
}
