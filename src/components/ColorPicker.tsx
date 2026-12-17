import { Check } from 'lucide-react';
import { AVATAR_COLORS } from '../utils/avatars';
import { getTranslations, type AppLang } from '../utils/i18n';

export interface TakenColorEntry {
  color: string;
  ownerLabel: string;
}

interface ColorPickerProps {
  color: string;
  takenColors?: TakenColorEntry[];
  onChangeColor: (color: string) => void;
  label?: string;
  lang?: AppLang;
}

export function ColorPicker({
  color,
  takenColors = [],
  onChangeColor,
  label,
  lang = 'en',
}: ColorPickerProps) {
  const t = getTranslations(lang);
  const resolvedLabel = label || t.colorPicker.defaultLabel;
  const normalizedSelected = (color || '#059669').trim().toLowerCase();
  const takenMap = new Map<string, string>();
  for (const item of takenColors) {
    if (item.color) {
      takenMap.set(item.color.trim().toLowerCase(), item.ownerLabel);
    }
  }

  const activeColorMeta = AVATAR_COLORS.find((c) => c.hex.toLowerCase() === normalizedSelected);
  const activeColorName = activeColorMeta ? activeColorMeta.labels[lang] : normalizedSelected;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-400">
          <span>{resolvedLabel}</span>
          <span
            className="w-3 h-3 rounded-full ring-1 ring-slate-300 dark:ring-slate-700 shrink-0"
            style={{ backgroundColor: normalizedSelected }}
          />
          <span className="text-slate-800 dark:text-slate-200">{activeColorName}</span>
        </div>
        <span className="text-[11px] text-slate-400 dark:text-slate-500">{t.colorPicker.uniqueHint}</span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {AVATAR_COLORS.map((item) => {
          const hexLow = item.hex.toLowerCase();
          const selected = normalizedSelected === hexLow;
          const takenBy = takenMap.get(hexLow);
          const disabled = Boolean(takenBy) && !selected;
          const colorTitle = item.labels[lang];

          return (
            <button
              key={item.hex}
              type="button"
              disabled={disabled}
              onClick={() => onChangeColor(item.hex)}
              title={disabled ? `${colorTitle} — ${t.colorPicker.taken} (${takenBy})` : colorTitle}
              aria-label={disabled ? `${colorTitle}, ${t.colorPicker.taken}` : colorTitle}
              aria-pressed={selected}
              className={`relative w-7 h-7 rounded-full flex items-center justify-center transition-transform ${
                disabled
                  ? 'opacity-25 cursor-not-allowed'
                  : 'cursor-pointer hover:scale-110 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:ring-offset-1 dark:focus:ring-offset-slate-900'
              } ${
                selected
                  ? 'ring-2 ring-slate-900 dark:ring-white ring-offset-2 ring-offset-white dark:ring-offset-slate-900 scale-105'
                  : ''
              }`}
              style={{ backgroundColor: item.hex }}
            >
              {selected && <Check className="w-3.5 h-3.5 text-white drop-shadow" strokeWidth={3} />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
