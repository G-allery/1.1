import type {
  AppSettings,
  BackupPayload,
  Category,
  HistoryEntry,
  Person,
  SavedPhrase,
} from '../types';
import { generateId } from '../utils/id';

const DB_NAME = '1-1-messages-db';
const DB_VERSION = 1;

const DEFAULT_CATEGORY_NAMES = ['Close Friends', 'Friends', 'Family', 'Other'];

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'system',
  sortBy: 'recently_edited',
};

let dbPromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not supported in this browser.'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('people')) {
        db.createObjectStore('people', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('categories')) {
        db.createObjectStore('categories', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('phrases')) {
        db.createObjectStore('phrases', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('history')) {
        const historyStore = db.createObjectStore('history', { keyPath: 'id' });
        historyStore.createIndex('by_personId', 'personId', { unique: false });
      }
      if (!db.objectStoreNames.contains('settings')) {
        db.createObjectStore('settings', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };

    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error('Failed to open local storage database.'));
    };
  });

  return dbPromise;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB operation failed.'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Database transaction failed.'));
    tx.onabort = () => reject(tx.error ?? new Error('Database transaction aborted.'));
  });
}

export interface LoadedDatabaseData {
  people: Person[];
  categories: Category[];
  phrases: SavedPhrase[];
  history: HistoryEntry[];
  settings: AppSettings;
}

export async function loadAllData(): Promise<LoadedDatabaseData> {
  const db = await openDatabase();
  const tx = db.transaction(
    ['people', 'categories', 'phrases', 'history', 'settings', 'meta'],
    'readwrite'
  );

  const [people, categoriesRaw, phrases, history, settingsRow, seededRow] = await Promise.all([
    reqToPromise(tx.objectStore('people').getAll()) as Promise<Person[]>,
    reqToPromise(tx.objectStore('categories').getAll()) as Promise<Category[]>,
    reqToPromise(tx.objectStore('phrases').getAll()) as Promise<SavedPhrase[]>,
    reqToPromise(tx.objectStore('history').getAll()) as Promise<HistoryEntry[]>,
    reqToPromise(tx.objectStore('settings').get('app_settings')) as Promise<
      { key: string; value: AppSettings } | undefined
    >,
    reqToPromise(tx.objectStore('meta').get('seeded_defaults')) as Promise<
      { key: string; value: boolean } | undefined
    >,
  ]);

  let categories = categoriesRaw;
  if (!seededRow?.value) {
    if (categories.length === 0) {
      const now = Date.now();
      categories = DEFAULT_CATEGORY_NAMES.map((name, idx) => ({
        id: generateId(),
        name,
        createdAt: now + idx,
      }));
      const catStore = tx.objectStore('categories');
      for (const cat of categories) {
        catStore.put(cat);
      }
    }
    tx.objectStore('meta').put({ key: 'seeded_defaults', value: true });
  }

  await txDone(tx);

  const settings: AppSettings = settingsRow?.value
    ? { ...DEFAULT_SETTINGS, ...settingsRow.value }
    : DEFAULT_SETTINGS;

  const normalizedPeople: Person[] = people.map((p, idx) => ({
    ...p,
    pinned: Boolean(p.pinned),
    order: typeof p.order === 'number' ? p.order : p.createdAt ?? idx,
  }));

  return {
    people: normalizedPeople,
    categories,
    phrases,
    history,
    settings,
  };
}

export async function dbSavePerson(person: Person): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction('people', 'readwrite');
  tx.objectStore('people').put(person);
  await txDone(tx);
}

export async function dbSavePeopleBulk(people: Person[]): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction('people', 'readwrite');
  const store = tx.objectStore('people');
  for (const person of people) {
    store.put(person);
  }
  await txDone(tx);
}

export async function dbDeletePeople(personIds: string[]): Promise<void> {
  if (personIds.length === 0) return;
  const db = await openDatabase();
  const tx = db.transaction(['people', 'history'], 'readwrite');
  const peopleStore = tx.objectStore('people');
  const historyStore = tx.objectStore('history');
  const historyIdx = historyStore.index('by_personId');

  for (const id of personIds) {
    peopleStore.delete(id);
    const keys = await reqToPromise(historyIdx.getAllKeys(id));
    for (const key of keys) {
      historyStore.delete(key);
    }
  }

  await txDone(tx);
}

export async function dbSaveCategory(category: Category): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction('categories', 'readwrite');
  tx.objectStore('categories').put(category);
  await txDone(tx);
}

export async function dbDeleteCategory(categoryId: string, updatedPeople: Person[]): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(['categories', 'people'], 'readwrite');
  tx.objectStore('categories').delete(categoryId);
  const peopleStore = tx.objectStore('people');
  for (const person of updatedPeople) {
    peopleStore.put(person);
  }
  await txDone(tx);
}

export async function dbSavePhrase(phrase: SavedPhrase): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction('phrases', 'readwrite');
  tx.objectStore('phrases').put(phrase);
  await txDone(tx);
}

export async function dbDeletePhrase(phraseId: string): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction('phrases', 'readwrite');
  tx.objectStore('phrases').delete(phraseId);
  await txDone(tx);
}

export async function dbAddHistoryEntry(entry: HistoryEntry): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction('history', 'readwrite');
  tx.objectStore('history').put(entry);
  await txDone(tx);
}

export async function dbSaveSettings(settings: AppSettings): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction('settings', 'readwrite');
  tx.objectStore('settings').put({ key: 'app_settings', value: settings });
  await txDone(tx);
}

export async function dbReplaceAllData(payload: {
  people: Person[];
  categories: Category[];
  phrases: SavedPhrase[];
  history: HistoryEntry[];
  settings: AppSettings;
}): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(
    ['people', 'categories', 'phrases', 'history', 'settings', 'meta'],
    'readwrite'
  );

  tx.objectStore('people').clear();
  tx.objectStore('categories').clear();
  tx.objectStore('phrases').clear();
  tx.objectStore('history').clear();

  const pStore = tx.objectStore('people');
  for (const p of payload.people) pStore.put(p);

  const cStore = tx.objectStore('categories');
  for (const c of payload.categories) cStore.put(c);

  const phStore = tx.objectStore('phrases');
  for (const ph of payload.phrases) phStore.put(ph);

  const hStore = tx.objectStore('history');
  for (const h of payload.history) hStore.put(h);

  tx.objectStore('settings').put({ key: 'app_settings', value: payload.settings });
  tx.objectStore('meta').put({ key: 'seeded_defaults', value: true });

  await txDone(tx);
}

export async function dbImportMerge(data: {
  people: Person[];
  categories: Category[];
  phrases: SavedPhrase[];
  history: HistoryEntry[];
}): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(['people', 'categories', 'phrases', 'history'], 'readwrite');

  const pStore = tx.objectStore('people');
  for (const p of data.people) pStore.put(p);

  const cStore = tx.objectStore('categories');
  for (const c of data.categories) cStore.put(c);

  const phStore = tx.objectStore('phrases');
  for (const ph of data.phrases) phStore.put(ph);

  const hStore = tx.objectStore('history');
  for (const h of data.history) hStore.put(h);

  await txDone(tx);
}

export type { BackupPayload };
