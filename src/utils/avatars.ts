export interface AvatarPresetDef {
  id: string;
  label: string;
  viewBox: string;
  paths: Array<{ d: string; fill?: boolean }>;
}

export interface AvatarColorDef {
  hex: string;
  label: string;
  labels: { en: string; ru: string; es: string };
}

export const AVATAR_COLORS: ReadonlyArray<AvatarColorDef> = [
  { hex: '#059669', label: 'Emerald', labels: { en: 'Emerald', ru: 'Изумрудный', es: 'Esmeralda' } },
  { hex: '#2563eb', label: 'Blue', labels: { en: 'Blue', ru: 'Синий', es: 'Azul' } },
  { hex: '#dc2626', label: 'Red', labels: { en: 'Red', ru: 'Красный', es: 'Rojo' } },
  { hex: '#d97706', label: 'Amber', labels: { en: 'Amber', ru: 'Янтарный', es: 'Ámbar' } },
  { hex: '#7c3aed', label: 'Violet', labels: { en: 'Violet', ru: 'Фиолетовый', es: 'Violeta' } },
  { hex: '#0891b2', label: 'Cyan', labels: { en: 'Cyan', ru: 'Бирюзовый', es: 'Cian' } },
  { hex: '#db2777', label: 'Pink', labels: { en: 'Pink', ru: 'Розовый', es: 'Rosa' } },
  { hex: '#4f46e5', label: 'Indigo', labels: { en: 'Indigo', ru: 'Индиго', es: 'Índigo' } },
  { hex: '#65a30d', label: 'Lime', labels: { en: 'Lime', ru: 'Лаймовый', es: 'Lima' } },
  { hex: '#ea580c', label: 'Orange', labels: { en: 'Orange', ru: 'Оранжевый', es: 'Naranja' } },
  { hex: '#0d9488', label: 'Teal', labels: { en: 'Teal', ru: 'Морской', es: 'Verde azulado' } },
  { hex: '#be123c', label: 'Crimson', labels: { en: 'Crimson', ru: 'Малиновый', es: 'Carmesí' } },
  { hex: '#0284c7', label: 'Sky', labels: { en: 'Sky', ru: 'Голубой', es: 'Celeste' } },
  { hex: '#9333ea', label: 'Purple', labels: { en: 'Purple', ru: 'Пурпурный', es: 'Púrpura' } },
  { hex: '#b45309', label: 'Bronze', labels: { en: 'Bronze', ru: 'Бронзовый', es: 'Bronce' } },
  { hex: '#15803d', label: 'Pine', labels: { en: 'Pine', ru: 'Хвойный', es: 'Pino' } },
  { hex: '#4338ca', label: 'Cobalt', labels: { en: 'Cobalt', ru: 'Кобальт', es: 'Cobalto' } },
  { hex: '#c026d3', label: 'Fuchsia', labels: { en: 'Fuchsia', ru: 'Фуксия', es: 'Fucsia' } },
];

export const AVATAR_PRESETS: ReadonlyArray<AvatarPresetDef> = [
  {
    id: 'none',
    label: 'Без иконки',
    viewBox: '0 0 24 24',
    paths: [],
  },
  {
    id: 'preset:person',
    label: 'Человек',
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z' },
      { d: 'M4 20c0-3.8 3.6-6 8-6s8 2.2 8 6' },
    ],
  },
  {
    id: 'preset:woman',
    label: 'Женский',
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M12 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z' },
      { d: 'M8 10c0-3.5 1.7-6 4-6s4 2.5 4 6' },
      { d: 'M6 20l2-5.5h8L18 20' },
    ],
  },
  {
    id: 'preset:child',
    label: 'Ребёнок',
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M12 13a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9Z' },
      { d: 'M10.5 8.5h.01M13.5 8.5h.01' },
      { d: 'M6.5 20c0-3 2.5-4.8 5.5-4.8s5.5 1.8 5.5 4.8' },
    ],
  },
  {
    id: 'preset:car',
    label: 'Авто',
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M5 17h14v-5l-2.2-4.4A1.5 1.5 0 0 0 15.5 6.8h-7a1.5 1.5 0 0 0-1.3.8L5 12v5Z' },
      { d: 'M7 17v1.5M17 17v1.5M5.5 12h13' },
      { d: 'M8 14.5h.5M15.5 14.5h.5' },
    ],
  },
  {
    id: 'preset:truck',
    label: 'Фургон',
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M2 7h12v9H2z' },
      { d: 'M14 10h4.5l3 3.2V16H14v-6Z' },
      { d: 'M6.5 18a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM17.5 18a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z' },
    ],
  },
  {
    id: 'preset:courier',
    label: 'Курьер',
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M12 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z' },
      { d: 'M6 19.5c0-3.2 2.7-5.2 6-5.2s6 2 6 5.2' },
      { d: 'M8 6.5h8l-1-2.5H9L8 6.5Z' },
    ],
  },
  {
    id: 'preset:bike',
    label: 'Велосипед',
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M6 18a3.2 3.2 0 1 0 0-6.4A3.2 3.2 0 0 0 6 18ZM18 18a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4Z' },
      { d: 'M6 14.8l4.2-6h4.2l3.6 6M10.2 8.8L12 14.8M14.4 8.8h2' },
    ],
  },
  {
    id: 'preset:moto',
    label: 'Мотоцикл',
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M5.5 17.5a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6ZM18.5 17.5a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6Z' },
      { d: 'M8 14.5h5l3.2-5H19M11.5 14.5l-2-4H7' },
    ],
  },
  {
    id: 'preset:phone',
    label: 'Смартфон',
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M7 3.5h10a1.5 1.5 0 0 1 1.5 1.5v14a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 19V5A1.5 1.5 0 0 1 7 3.5Z' },
      { d: 'M11 17.5h2' },
    ],
  },
  {
    id: 'preset:backpack',
    label: 'Поход',
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M6 10a6 6 0 0 1 12 0v9a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 19v-9Z' },
      { d: 'M9.5 4.5V3.5h5v1M9 13.5h6v4H9z' },
    ],
  },
  {
    id: 'preset:pet',
    label: 'Питомец',
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M12 18.5c-2.8 0-4.5-1.5-4.5-3.4 0-1.6 1.8-3.6 4.5-3.6s4.5 2 4.5 3.6c0 1.9-1.7 3.4-4.5 3.4Z' },
      { d: 'M7 9.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM10.3 7.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM13.7 7.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM17 9.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z' },
    ],
  },
  {
    id: 'preset:star',
    label: 'Метка',
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9L12 3.5Z' },
    ],
  },
  {
    id: 'preset:shield',
    label: 'Щит',
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z' },
    ],
  },
  {
    id: 'preset:home',
    label: 'Дом',
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z' },
      { d: 'M9 22V12h6v10' },
    ],
  },
  {
    id: 'preset:briefcase',
    label: 'Офис',
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M20 7H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2z' },
      { d: 'M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16' },
    ],
  },
  {
    id: 'preset:compass',
    label: 'Компас',
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2z' },
      { d: 'm16.2 7.8-2.8 6.6-6.6 2.8 2.8-6.6 6.6-2.8z' },
    ],
  },
  {
    id: 'preset:zap',
    label: 'Энергия',
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M13 2 3 14h9l-1 8 10-12h-9l1-8z' },
    ],
  },
  {
    id: 'preset:plane',
    label: 'Самолёт',
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3s-3-.5-4.5 1.5L13 8 4.8 6.2c-.5-.1-1 .1-1.3.5l-.7.8c-.4.4-.4 1 0 1.4L9 13l-4 4H2l2 2 2-2h4l4 4c.4.4 1 .4 1.4 0l.8-.7c.4-.3.6-.8.5-1.3z' },
    ],
  },
  {
    id: 'preset:tag',
    label: 'Метка',
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z' },
      { d: 'M7 7h.01' },
    ],
  },
  {
    id: 'preset:heart',
    label: 'Сердце',
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21.3l7.8-7.9 1-1a5.5 5.5 0 0 0 0-7.8z' },
    ],
  },
];

export function findPresetAvatar(id?: string | null): AvatarPresetDef {
  return AVATAR_PRESETS.find((p) => p.id === id) || AVATAR_PRESETS[0];
}

export function isImageDataAvatar(avatar?: string | null): boolean {
  return typeof avatar === 'string' && /^data:image\/(?:webp|jpeg|jpg|png);base64,[A-Za-z0-9+/=]+$/.test(avatar);
}

export function createPresetSvgElement(avatarId: string, sizePx: number, strokeColor = '#ffffff'): SVGSVGElement {
  const preset = findPresetAvatar(avatarId);
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', preset.viewBox);
  svg.setAttribute('width', String(sizePx));
  svg.setAttribute('height', String(sizePx));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', strokeColor);
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');

  for (const item of preset.paths) {
    const p = document.createElementNS(svgNS, 'path');
    p.setAttribute('d', item.d);
    if (item.fill) {
      p.setAttribute('fill', strokeColor);
    }
    svg.appendChild(p);
  }
  return svg;
}

export function pickNextFreeColor(usedHexes: Iterable<string>): string {
  const used = new Set<string>();
  for (const h of usedHexes) {
    if (h) used.add(h.trim().toLowerCase());
  }
  const available = AVATAR_COLORS.find((c) => !used.has(c.hex.toLowerCase()));
  if (available) return available.hex;
  return AVATAR_COLORS[used.size % AVATAR_COLORS.length].hex;
}

/**
 * Center-crops and resizes any user-uploaded image strictly to 256x256 px,
 * outputting compact WebP (or JPEG fallback) data URL.
 */
export async function optimizeAvatarTo256(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Выберите графический файл (PNG, JPG, WebP)');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('Файл слишком большой (максимум 15 МБ)');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Не удалось прочитать изображение'));
      el.src = objectUrl;
    });

    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Браузер не поддерживает canvas 2D');
    }

    const sw = img.naturalWidth || img.width;
    const sh = img.naturalHeight || img.height;
    const side = Math.min(sw, sh);
    const sx = Math.max(0, Math.floor((sw - side) / 2));
    const sy = Math.max(0, Math.floor((sh - side) / 2));

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);

    let result = canvas.toDataURL('image/webp', 0.86);
    if (!result.startsWith('data:image/webp')) {
      result = canvas.toDataURL('image/jpeg', 0.86);
    }
    if (result.length > 110_000) {
      result = canvas.toDataURL('image/jpeg', 0.72);
    }
    if (result.length > 135_000) {
      result = canvas.toDataURL('image/jpeg', 0.56);
    }
    return result;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
