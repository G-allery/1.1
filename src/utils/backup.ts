import JSZip from 'jszip';
import type {
  AppSettings,
  BackupPayload,
  Category,
  HistoryEntry,
  MessageStatus,
  Person,
  SavedPhrase,
} from '../types';
import { normalizeName } from './textStats';

const VALID_STATUSES = new Set<MessageStatus>(['not_started', 'draft', 'completed']);
const VALID_THEMES = new Set(['system', 'light', 'dark']);
const VALID_SORTS = new Set([
  'custom',
  'recently_edited',
  'recently_added',
  'alpha_asc',
  'alpha_desc',
  'completed_first',
  'incomplete_first',
  'favorites_first',
]);

export function buildBackupPayload(data: {
  people: Person[];
  categories: Category[];
  phrases: SavedPhrase[];
  history: HistoryEntry[];
  settings: AppSettings;
}): BackupPayload {
  return {
    version: 1,
    app: '1/1 Messages',
    exportedAt: Date.now(),
    people: data.people,
    categories: data.categories,
    phrases: data.phrases,
    history: data.history,
    settings: data.settings,
  };
}

export type BackupValidationResult =
  | { ok: true; payload: BackupPayload }
  | { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validateBackupData(raw: unknown): BackupValidationResult {
  if (!isRecord(raw)) {
    return { ok: false, error: 'Backup file must contain a JSON object.' };
  }

  if (raw.app !== undefined && raw.app !== '1/1 Messages') {
    return { ok: false, error: 'This JSON file does not appear to be a 1/1 Messages backup.' };
  }

  if (!Array.isArray(raw.people)) {
    return { ok: false, error: 'Invalid backup: missing "people" list.' };
  }

  const categories: Category[] = [];
  if (raw.categories !== undefined) {
    if (!Array.isArray(raw.categories)) {
      return { ok: false, error: 'Invalid backup: "categories" must be an array.' };
    }
    for (const item of raw.categories) {
      if (!isRecord(item) || typeof item.id !== 'string' || !item.id || typeof item.name !== 'string') {
        return { ok: false, error: 'Invalid backup: malformed category record.' };
      }
      categories.push({
        id: item.id,
        name: item.name.trim() || 'Untitled',
        createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
      });
    }
  }

  const people: Person[] = [];
  const seenPersonIds = new Set<string>();
  for (const item of raw.people) {
    if (!isRecord(item) || typeof item.id !== 'string' || !item.id || typeof item.name !== 'string') {
      return { ok: false, error: 'Invalid backup: malformed person record.' };
    }
    if (seenPersonIds.has(item.id)) {
      continue;
    }
    seenPersonIds.add(item.id);

    const status: MessageStatus =
      typeof item.status === 'string' && VALID_STATUSES.has(item.status as MessageStatus)
        ? (item.status as MessageStatus)
        : 'not_started';

    const message = typeof item.message === 'string' ? item.message : '';
    const safeStatus: MessageStatus =
      status === 'completed' && !message.trim() ? 'not_started' : status;

    people.push({
      id: item.id,
      name: item.name.trim() || 'Unnamed',
      message,
      notes: typeof item.notes === 'string' ? item.notes : '',
      status: safeStatus,
      favorite: Boolean(item.favorite),
      pinned: Boolean(item.pinned),
      order:
        typeof item.order === 'number'
          ? item.order
          : typeof item.createdAt === 'number'
            ? item.createdAt
            : Date.now() + people.length,
      categoryId: typeof item.categoryId === 'string' ? item.categoryId : null,
      tags: Array.isArray(item.tags)
        ? Array.from(
            new Set(
              item.tags
                .filter((t): t is string => typeof t === 'string')
                .map((t) => t.trim())
                .filter(Boolean)
            )
          )
        : [],
      createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
      updatedAt: typeof item.updatedAt === 'number' ? item.updatedAt : Date.now(),
      lastMessageEditedAt:
        typeof item.lastMessageEditedAt === 'number' ? item.lastMessageEditedAt : null,
    });
  }

  const phrases: SavedPhrase[] = [];
  if (raw.phrases !== undefined) {
    if (!Array.isArray(raw.phrases)) {
      return { ok: false, error: 'Invalid backup: "phrases" must be an array.' };
    }
    for (const item of raw.phrases) {
      if (
        !isRecord(item) ||
        typeof item.id !== 'string' ||
        !item.id ||
        typeof item.title !== 'string' ||
        typeof item.text !== 'string'
      ) {
        return { ok: false, error: 'Invalid backup: malformed saved phrase record.' };
      }
      phrases.push({
        id: item.id,
        title: item.title.trim() || 'Untitled Phrase',
        text: item.text,
        createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
        updatedAt: typeof item.updatedAt === 'number' ? item.updatedAt : Date.now(),
      });
    }
  }

  const history: HistoryEntry[] = [];
  if (raw.history !== undefined) {
    if (!Array.isArray(raw.history)) {
      return { ok: false, error: 'Invalid backup: "history" must be an array.' };
    }
    for (const item of raw.history) {
      if (
        !isRecord(item) ||
        typeof item.id !== 'string' ||
        !item.id ||
        typeof item.personId !== 'string' ||
        typeof item.message !== 'string'
      ) {
        return { ok: false, error: 'Invalid backup: malformed history entry.' };
      }
      const reason =
        item.reason === 'manual' || item.reason === 'before_restore' ? item.reason : 'auto';
      history.push({
        id: item.id,
        personId: item.personId,
        message: item.message,
        timestamp: typeof item.timestamp === 'number' ? item.timestamp : Date.now(),
        reason,
      });
    }
  }

  const rawSettings = isRecord(raw.settings) ? raw.settings : {};
  const settings: AppSettings = {
    theme:
      typeof rawSettings.theme === 'string' && VALID_THEMES.has(rawSettings.theme)
        ? (rawSettings.theme as AppSettings['theme'])
        : 'system',
    sortBy:
      typeof rawSettings.sortBy === 'string' && VALID_SORTS.has(rawSettings.sortBy)
        ? (rawSettings.sortBy as AppSettings['sortBy'])
        : 'recently_edited',
  };

  return {
    ok: true,
    payload: {
      version: typeof raw.version === 'number' ? raw.version : 1,
      app: '1/1 Messages',
      exportedAt: typeof raw.exportedAt === 'number' ? raw.exportedAt : Date.now(),
      people,
      categories,
      phrases,
      history,
      settings,
    },
  };
}

export interface MergeSummary {
  people: Person[];
  categories: Category[];
  phrases: SavedPhrase[];
  history: HistoryEntry[];
  addedPeople: number;
  skippedDuplicatePeople: number;
  addedCategories: number;
  addedPhrases: number;
  addedHistory: number;
}

export function mergeBackupData(
  current: {
    people: Person[];
    categories: Category[];
    phrases: SavedPhrase[];
    history: HistoryEntry[];
  },
  incoming: BackupPayload
): MergeSummary {
  const categories = [...current.categories];
  const categoryIdMap = new Map<string, string>();
  const existingCatIds = new Set(categories.map((c) => c.id));
  const existingCatByName = new Map(categories.map((c) => [c.name.trim().toLowerCase(), c.id]));

  let addedCategories = 0;
  for (const cat of incoming.categories) {
    if (existingCatIds.has(cat.id)) {
      categoryIdMap.set(cat.id, cat.id);
      continue;
    }
    const existingByNameId = existingCatByName.get(cat.name.trim().toLowerCase());
    if (existingByNameId) {
      categoryIdMap.set(cat.id, existingByNameId);
      continue;
    }
    categories.push(cat);
    existingCatIds.add(cat.id);
    existingCatByName.set(cat.name.trim().toLowerCase(), cat.id);
    categoryIdMap.set(cat.id, cat.id);
    addedCategories++;
  }

  const people = [...current.people];
  const existingPersonIds = new Set(people.map((p) => p.id));
  const existingPersonNames = new Set(people.map((p) => normalizeName(p.name)));

  let addedPeople = 0;
  let skippedDuplicatePeople = 0;
  const importedPersonIds = new Set<string>();

  for (const person of incoming.people) {
    if (existingPersonIds.has(person.id) || existingPersonNames.has(normalizeName(person.name))) {
      skippedDuplicatePeople++;
      continue;
    }
    const mappedCategoryId = person.categoryId
      ? categoryIdMap.get(person.categoryId) ?? null
      : null;

    people.push({
      ...person,
      categoryId: mappedCategoryId,
    });
    existingPersonIds.add(person.id);
    existingPersonNames.add(normalizeName(person.name));
    importedPersonIds.add(person.id);
    addedPeople++;
  }

  const phrases = [...current.phrases];
  const existingPhraseIds = new Set(phrases.map((p) => p.id));
  const existingPhraseContent = new Set(phrases.map((p) => `${p.title.trim()}::${p.text}`));
  let addedPhrases = 0;
  for (const phrase of incoming.phrases) {
    const key = `${phrase.title.trim()}::${phrase.text}`;
    if (existingPhraseIds.has(phrase.id) || existingPhraseContent.has(key)) {
      continue;
    }
    phrases.push(phrase);
    existingPhraseIds.add(phrase.id);
    existingPhraseContent.add(key);
    addedPhrases++;
  }

  const history = [...current.history];
  const existingHistoryIds = new Set(history.map((h) => h.id));
  let addedHistory = 0;
  for (const entry of incoming.history) {
    if (existingHistoryIds.has(entry.id)) continue;
    if (!existingPersonIds.has(entry.personId)) continue;
    if (!importedPersonIds.has(entry.personId)) continue;
    history.push(entry);
    existingHistoryIds.add(entry.id);
    addedHistory++;
  }

  return {
    people,
    categories,
    phrases,
    history,
    addedPeople,
    skippedDuplicatePeople,
    addedCategories,
    addedPhrases,
    addedHistory,
  };
}

export function sanitizeFilename(name: string): string {
  let withoutInvalid = '';
  for (const ch of name) {
    const code = ch.charCodeAt(0);
    if (code < 32 || '<>:"/\\|?*'.includes(ch)) {
      withoutInvalid += '-';
    } else {
      withoutInvalid += ch;
    }
  }
  const cleaned = withoutInvalid
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+|\.+$/g, '');
  return cleaned || 'message';
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportJsonBackup(payload: BackupPayload): void {
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const dateStamp = new Date().toISOString().slice(0, 10);
  triggerBlobDownload(blob, `1-1-messages-backup-${dateStamp}.json`);
}

export function exportIndividualTxt(person: Person): void {
  const blob = new Blob([person.message], { type: 'text/plain;charset=utf-8' });
  triggerBlobDownload(blob, `${sanitizeFilename(person.name)}.txt`);
}

export async function exportBulkZipTxt(people: Person[]): Promise<number> {
  const zip = new JSZip();
  const usedNames = new Map<string, number>();

  for (const person of people) {
    const base = sanitizeFilename(person.name);
    const count = usedNames.get(base.toLowerCase()) ?? 0;
    usedNames.set(base.toLowerCase(), count + 1);
    const filename = count === 0 ? `${base}.txt` : `${base} (${count + 1}).txt`;
    zip.file(filename, person.message);
  }

  const blob = await zip.generateAsync({ type: 'blob' });
  const dateStamp = new Date().toISOString().slice(0, 10);
  triggerBlobDownload(blob, `1-1-messages-${dateStamp}.zip`);
  return people.length;
}

export function exportBulkCombinedTxt(people: Person[]): number {
  const sections = people.map((person) => {
    const header = `=== ${person.name} ===`;
    return `${header}\n\n${person.message}`;
  });
  const combined = sections.join('\n\n----------------------------------------\n\n') + '\n';
  const blob = new Blob([combined], { type: 'text/plain;charset=utf-8' });
  const dateStamp = new Date().toISOString().slice(0, 10);
  triggerBlobDownload(blob, `1-1-messages-all-${dateStamp}.txt`);
  return people.length;
}
