export type OrvexLocaleCode = 'en' | 'vi' | 'ja' | 'zh' | 'ko' | 'es';

export type LocalizationDictionary = Record<string, Partial<Record<OrvexLocaleCode, string>>>;

export const DEFAULT_LOCALIZATION_DICTIONARY: LocalizationDictionary = {
  'hud.play': {
    en: 'Play',
    vi: 'Chơi ngay',
    ja: 'プレイ',
    zh: '开始游戏',
    ko: '플레이',
    es: 'Jugar',
  },
  'hud.quest_start': {
    en: 'Investigate the Orbital Beacon',
    vi: 'Điều tra Tháp Tín Hiệu Quỹ Đạo',
    ja: '軌道ビーコンを調査せよ',
    zh: '调查轨道信标',
    ko: '궤도 신호기를 조사하세요',
    es: 'Investigar la Baliza Orbital',
  },
  'hud.health': {
    en: 'Shield Integrity: {pct}%',
    vi: 'Độ bền Lá chắn: {pct}%',
    ja: 'シールド耐久: {pct}%',
    zh: '护盾完整度: {pct}%',
    ko: '실드 내구도: {pct}%',
    es: 'Integridad del Escudo: {pct}%',
  },
  'hud.save_ok': {
    en: 'Game progress saved to slot {slot}.',
    vi: 'Đã lưu tiến trình vào ô {slot}.',
    ja: 'スロット {slot} にセーブしました。',
    zh: '进度已保存至槽位 {slot}。',
    ko: '슬롯 {slot}에 저장되었습니다.',
    es: 'Progreso guardado en la ranura {slot}.',
  },
};

export function getFontStackForLocale(locale: OrvexLocaleCode): string {
  switch (locale) {
    case 'ja':
      return '"Noto Sans JP", "Hiragino Sans", "Yu Gothic", "Inter", sans-serif';
    case 'zh':
      return '"Noto Sans SC", "PingFang SC", "Microsoft YaHei", "Inter", sans-serif';
    case 'ko':
      return '"Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", "Inter", sans-serif';
    case 'vi':
      return '"Inter", "Noto Sans", "Segoe UI", system-ui, sans-serif';
    default:
      return '"Inter", "Noto Sans", system-ui, sans-serif';
  }
}

/**
 * RFC-4180 compliant CSV parser handling UTF-8 BOM, quoted fields, escaped quotes (""),
 * and full Vietnamese/CJK Unicode characters.
 */
export function parseCsvRows(csvText: string): string[][] {
  const clean = csvText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (clean[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((v) => v.trim().length > 0));
}

export class LocalizationManager {
  private locale: OrvexLocaleCode = 'en';
  private fallbackLocale: OrvexLocaleCode = 'en';
  private dict: LocalizationDictionary = structuredClone(DEFAULT_LOCALIZATION_DICTIONARY);

  public setLocale(locale: OrvexLocaleCode): void {
    this.locale = locale;
  }

  public getLocale(): OrvexLocaleCode {
    return this.locale;
  }

  public getFallbackLocale(): OrvexLocaleCode {
    return this.fallbackLocale;
  }

  public setFallbackLocale(locale: OrvexLocaleCode): void {
    this.fallbackLocale = locale;
  }

  public getFontStack(): string {
    return getFontStackForLocale(this.locale);
  }

  public setEntry(key: string, locale: OrvexLocaleCode, value: string): void {
    if (!key) return;
    this.dict[key] = { ...(this.dict[key] ?? {}), [locale]: value };
  }

  public t(
    key: string,
    vars?: Record<string, string | number>,
    localeOverride?: OrvexLocaleCode,
  ): string {
    const loc = localeOverride ?? this.locale;
    const entry = this.dict[key];
    let text = entry?.[loc] ?? entry?.[this.fallbackLocale] ?? entry?.en ?? key;
    if (vars) {
      for (const [k, v] of Object.entries(vars)) {
        text = text.replaceAll(`{${k}}`, String(v));
      }
    }
    return text;
  }

  public listKeys(): string[] {
    return Object.keys(this.dict);
  }

  public getDictionary(): LocalizationDictionary {
    return structuredClone(this.dict);
  }

  /**
   * Imports CSV formatted as: key,en,vi,ja,zh,ko,es
   */
  public importCsv(csvText: string): { importedKeys: number; locales: OrvexLocaleCode[] } {
    const rows = parseCsvRows(csvText);
    if (rows.length < 2) return { importedKeys: 0, locales: [] };

    const headers = rows[0].map((h) => h.trim().toLowerCase());
    const keyCol = headers.indexOf('key');
    if (keyCol < 0) {
      throw new Error('Localization CSV header must include a "key" column.');
    }

    const validLocales: OrvexLocaleCode[] = ['en', 'vi', 'ja', 'zh', 'ko', 'es'];
    const localeCols: Array<{ col: number; locale: OrvexLocaleCode }> = [];
    headers.forEach((h, idx) => {
      if (validLocales.includes(h as OrvexLocaleCode)) {
        localeCols.push({ col: idx, locale: h as OrvexLocaleCode });
      }
    });

    let importedKeys = 0;
    for (let r = 1; r < rows.length; r++) {
      const cells = rows[r];
      const key = (cells[keyCol] ?? '').trim();
      if (!key) continue;
      for (const { col, locale } of localeCols) {
        const val = cells[col];
        if (val !== undefined && val.length > 0) {
          this.setEntry(key, locale, val);
        }
      }
      importedKeys++;
    }
    return {
      importedKeys,
      locales: localeCols.map((l) => l.locale),
    };
  }

  public exportCsv(locales: OrvexLocaleCode[] = ['en', 'vi', 'ja', 'zh', 'ko', 'es']): string {
    const escapeCell = (s: string) =>
      /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
    const lines = [['key', ...locales].join(',')];
    for (const key of Object.keys(this.dict)) {
      const row = [key, ...locales.map((l) => this.dict[key]?.[l] ?? '')].map(escapeCell);
      lines.push(row.join(','));
    }
    return lines.join('\n');
  }

  public importJson(jsonText: string): number {
    const parsed = JSON.parse(jsonText) as Record<string, Record<string, string>>;
    let count = 0;
    const validLocales = new Set<string>(['en', 'vi', 'ja', 'zh', 'ko', 'es']);

    const topKeys = Object.keys(parsed);
    const isLocaleFirst =
      topKeys.length > 0 && topKeys.every((k) => validLocales.has(k));

    if (isLocaleFirst) {
      for (const loc of topKeys) {
        const map = parsed[loc];
        if (!map || typeof map !== 'object') continue;
        for (const [key, val] of Object.entries(map)) {
          if (typeof val === 'string') {
            this.setEntry(key, loc as OrvexLocaleCode, val);
            count++;
          }
        }
      }
    } else {
      for (const [key, translations] of Object.entries(parsed)) {
        if (!translations || typeof translations !== 'object') continue;
        for (const [loc, val] of Object.entries(translations)) {
          if (validLocales.has(loc) && typeof val === 'string') {
            this.setEntry(key, loc as OrvexLocaleCode, val);
          }
        }
        count++;
      }
    }
    return count;
  }

  public exportJson(): string {
    return JSON.stringify(this.dict, null, 2);
  }
}

export const sharedLocalization = new LocalizationManager();
