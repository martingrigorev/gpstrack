interface ColorDotProps {
  color?: string | null;
  size?: 'xs' | 'sm' | 'md';
  title?: string;
}

const SIZE_CLASS: Record<NonNullable<ColorDotProps['size']>, string> = {
  xs: 'w-2.5 h-2.5',
  sm: 'w-3 h-3',
  md: 'w-3.5 h-3.5',
};

export function ColorDot({ color, size = 'sm', title }: ColorDotProps) {
  const bg = color && /^#[0-9a-f]{6}$/i.test(color.trim()) ? color.trim() : '#059669';
  return (
    <span
      title={title}
      aria-hidden={!title}
      className={`${SIZE_CLASS[size]} rounded-full inline-block shrink-0 ring-2 ring-white dark:ring-slate-900 shadow-xs`}
      style={{ backgroundColor: bg }}
    />
  );
}
