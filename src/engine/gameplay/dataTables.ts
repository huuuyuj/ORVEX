export type DataTableColumnType = 'string' | 'number' | 'boolean' | 'json';

export interface DataTableColumn {
  key: string;
  label: string;
  type: DataTableColumnType;
}

export type DataTableCellValue = string | number | boolean | Record<string, unknown> | unknown[] | null;
export type DataTableRow = Record<string, DataTableCellValue>;

export interface DataTableDocument {
  version: number;
  name: string;
  columns: DataTableColumn[];
  rows: DataTableRow[];
  updatedAt?: string;
}

export function coerceCellValue(raw: unknown, type: DataTableColumnType): DataTableCellValue {
  if (type === 'boolean') {
    if (typeof raw === 'boolean') return raw;
    const s = String(raw ?? '').trim().toLowerCase();
    return s === 'true' || s === '1' || s === 'yes';
  }
  if (type === 'number') {
    if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
    const n = Number(String(raw ?? '').trim());
    return Number.isFinite(n) ? n : 0;
  }
  if (type === 'json') {
    if (raw && typeof raw === 'object') return raw as Record<string, unknown> | unknown[];
    const s = String(raw ?? '').trim();
    if (!s) return null;
    try {
      return JSON.parse(s) as Record<string, unknown> | unknown[];
    } catch {
      return s;
    }
  }
  return raw === null || raw === undefined ? '' : String(raw);
}

function parseCsvLines(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const ch = csvText[i];
    if (inQuotes) {
      if (ch === '"') {
        if (csvText[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (csvText[i + 1] === '\n') i += 1;
      row.push(field);
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field);
  if (row.some((cell) => cell.length > 0)) rows.push(row);
  return rows;
}

function inferColumnType(samples: string[]): DataTableColumnType {
  const nonEmpty = samples.map((s) => s.trim()).filter(Boolean);
  if (nonEmpty.length === 0) return 'string';
  if (nonEmpty.every((s) => s.toLowerCase() === 'true' || s.toLowerCase() === 'false')) {
    return 'boolean';
  }
  if (nonEmpty.every((s) => !Number.isNaN(Number(s)) && s !== '')) {
    return 'number';
  }
  if (nonEmpty.every((s) => (s.startsWith('{') && s.endsWith('}')) || (s.startsWith('[') && s.endsWith(']')))) {
    return 'json';
  }
  return 'string';
}

export function parseCsvToDataTable(csvText: string, name = 'ImportedTable'): DataTableDocument {
  const grid = parseCsvLines(csvText.replace(/^\uFEFF/, ''));
  if (grid.length === 0) {
    return { version: 1, name, columns: [], rows: [] };
  }
  const headers = grid[0].map((h, idx) => h.trim() || `col_${idx + 1}`);
  const dataLines = grid.slice(1);
  const columns: DataTableColumn[] = headers.map((label, colIdx) => {
    const key = label.replace(/[^a-zA-Z0-9_]/g, '_') || `col_${colIdx + 1}`;
    const samples = dataLines.map((line) => line[colIdx] ?? '');
    return { key, label, type: inferColumnType(samples) };
  });
  const rows: DataTableRow[] = dataLines.map((line) => {
    const rec: DataTableRow = {};
    columns.forEach((col, colIdx) => {
      rec[col.key] = coerceCellValue(line[colIdx] ?? '', col.type);
    });
    return rec;
  });
  return { version: 1, name, columns, rows, updatedAt: new Date().toISOString() };
}

function escapeCsvCell(value: DataTableCellValue): string {
  const str =
    value === null || value === undefined
      ? ''
      : typeof value === 'object'
        ? JSON.stringify(value)
        : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function serializeDataTableToCsv(table: DataTableDocument): string {
  const headerLine = table.columns.map((c) => escapeCsvCell(c.label || c.key)).join(',');
  const bodyLines = table.rows.map((row) =>
    table.columns.map((c) => escapeCsvCell(row[c.key] ?? '')).join(','),
  );
  return [headerLine, ...bodyLines].join('\n');
}

export function createSampleDataTable(name = 'ItemsTable'): DataTableDocument {
  return {
    version: 1,
    name,
    columns: [
      { key: 'id', label: 'ID', type: 'string' },
      { key: 'displayName', label: 'Name', type: 'string' },
      { key: 'damage', label: 'Damage', type: 'number' },
      { key: 'stackable', label: 'Stackable', type: 'boolean' },
    ],
    rows: [
      { id: 'itm_sword_01', displayName: 'Iron Blade', damage: 24, stackable: false },
      { id: 'itm_potion_hp', displayName: 'Health Vial', damage: 0, stackable: true },
      { id: 'itm_bow_01', displayName: 'Hunter Bow', damage: 18, stackable: false },
    ],
    updatedAt: new Date().toISOString(),
  };
}
