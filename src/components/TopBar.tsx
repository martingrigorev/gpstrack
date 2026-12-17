import { useEffect, useState } from 'react';
import { History, LogOut, Map, Menu, Moon, Palette, Plus, Settings, Smartphone, Sun, Users, X } from 'lucide-react';
import type { AppTab, AuthUser } from '../types/tracker';
import { getTranslations, type AppLang } from '../utils/i18n';
import { getThemeMeta, type AppTheme } from '../utils/themes';
import { ColorDot } from './ColorDot';
import { PWAInstallButton } from './PWAInstallButton';

interface TopBarProps {
  user: AuthUser;
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  onOpenAddDevice: () => void;
  theme: AppTheme;
  onCycleTheme: () => void;
  lang: AppLang;
  onLogout: () => void;
  hideLogout?: boolean;
}

export function TopBar({
  user,
  activeTab,
  onSelectTab,
  onOpenAddDevice,
  theme,
  onCycleTheme,
  lang,
  onLogout,
  hideLogout = false,
}: TopBarProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const isAdmin = user.role === 'admin';
  const themeMeta = getThemeMeta(theme, lang);
  const t = getTranslations(lang);

  const navItems: Array<{ id: AppTab; label: string; Icon: typeof Map }> = isAdmin
    ? [
        { id: 'map', label: t.navMap, Icon: Map },
        { id: 'history', label: t.navHistory, Icon: History },
        { id: 'devices', label: t.navDevices, Icon: Smartphone },
        { id: 'users', label: t.navUsers, Icon: Users },
        { id: 'settings', label: t.navSettings, Icon: Settings },
      ]
    : [
        { id: 'map', label: t.navMap, Icon: Map },
        { id: 'history', label: t.navHistory, Icon: History },
        { id: 'settings', label: t.navSettings, Icon: Settings },
      ];

  const activeLabel = navItems.find((n) => n.id === activeTab)?.label || t.navMap;

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  const ThemeIcon = theme === 'light' ? Sun : theme === 'dark' ? Moon : Palette;

  return (
    <>
      <header className="h-12 md:h-14 px-2 sm:px-4 md:px-6 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 md:gap-5 shrink-0 z-30">
        {/* Left: Hamburger (mobile) + Brand */}
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label={t.openMenu}
            aria-expanded={drawerOpen}
            className="md:hidden min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
          >
            <Menu className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('map')}
            className="flex items-center gap-2 text-sm md:text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <img src="/icon.svg" alt="" className="w-6 h-6 rounded-md shrink-0" />
            <span>{t.brandName}</span>
          </button>

          <span className="md:hidden text-xs text-slate-500 dark:text-slate-400 truncate">
            · {activeLabel}
          </span>
        </div>

        {/* Center: Desktop tabs */}
        <nav className="hidden md:flex items-center gap-4 lg:gap-6 overflow-x-auto" aria-label={t.mainNav}>
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`py-4 text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                  active
                    ? 'border-emerald-600 text-slate-900 dark:text-slate-100'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Right: Actions + Language (ENG/RUS/ESP) near Theme selector */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <span className="hidden xl:inline-flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap mr-1">
            <ColorDot color={user.color} size="xs" />
            <span>
              {user.display_name} · {isAdmin ? t.roleAdmin : t.roleUser}
            </span>
          </span>

          {isAdmin && (
            <button
              type="button"
              onClick={onOpenAddDevice}
              aria-label={t.addDevice}
              title={t.addDevice}
              className="inline-flex items-center justify-center gap-1.5 min-h-[36px] md:min-h-0 px-2.5 md:px-3 py-1.5 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4 md:w-3.5 md:h-3.5" />
              <span className="hidden lg:inline">{t.addDevice}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onCycleTheme}
            aria-label={`${t.themeLabel}: ${themeMeta.localizedLabel}`}
            title={`${t.themePrefix}: ${themeMeta.localizedLabel}`}
            className="inline-flex items-center justify-center p-2 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors shrink-0 cursor-pointer"
          >
            <ThemeIcon
              className={`w-4 h-4 ${
                theme === 'light' ? 'text-emerald-600' : 'text-emerald-400'
              }`}
            />
          </button>

          {!hideLogout && (
            <button
              type="button"
              onClick={onLogout}
              aria-label={t.logout}
              title={t.logout}
              className="hidden md:inline-flex p-2 text-slate-600 dark:text-slate-300 hover:text-red-600 dark:hover:text-red-400 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          )}
        </div>
      </header>

      {/* Mobile slide-out hamburger drawer */}
      <div
        className={`fixed inset-0 z-[1100] md:hidden transition-opacity duration-200 ${
          drawerOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
        aria-hidden={!drawerOpen}
      >
        <div
          className="absolute inset-0 bg-slate-950/55 backdrop-blur-[1px]"
          onClick={() => setDrawerOpen(false)}
        />

        <aside
          className={`relative h-full w-72 max-w-[84vw] bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 shadow-xl flex flex-col transition-transform duration-200 ease-out ${
            drawerOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <ColorDot color={user.color} size="md" />
              <div className="min-w-0">
                <div className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                  {t.brandName}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {user.display_name} · {isAdmin ? t.roleAdmin : t.roleUser}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label={t.closeMenu}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <nav className="flex-1 overflow-y-auto p-3 space-y-1" aria-label={t.mobileNav}>
            {navItems.map(({ id, label, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    onSelectTab(id);
                    setDrawerOpen(false);
                  }}
                  className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-lg flex items-center gap-3 text-sm font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>

          <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false);
                  onOpenAddDevice();
                }}
                className="w-full min-h-[44px] px-3.5 py-2 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>{t.addDevice}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onCycleTheme}
              className="w-full min-h-[44px] px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg flex items-center justify-between gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <span className="flex items-center gap-2">
                <ThemeIcon className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>{t.themeLabel}</span>
              </span>
              <span className="text-slate-500 dark:text-slate-400">{themeMeta.localizedLabel}</span>
            </button>

            {!hideLogout && (
              <div className="flex items-center gap-2">
                <PWAInstallButton lang={lang} />
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    onLogout();
                  }}
                  className="flex-1 min-h-[44px] px-3.5 py-2 text-xs font-medium text-red-600 dark:text-red-400 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-lg flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <LogOut className="w-4 h-4" />
                  <span>{t.logout}</span>
                </button>
              </div>
            )}
          </div>
        </aside>
      </div>
    </>
  );
}
