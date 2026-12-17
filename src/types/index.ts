export type MessageStatus = 'not_started' | 'draft' | 'completed';

export type ThemeMode = 'system' | 'light' | 'dark';

export type SortOption =
  | 'custom'
  | 'recently_edited'
  | 'recently_added'
  | 'alpha_asc'
  | 'alpha_desc'
  | 'completed_first'
  | 'incomplete_first'
  | 'favorites_first';

export interface Person {
  id: string;
  name: string;
  message: string;
  notes: string;
  status: MessageStatus;
  favorite: boolean;
  pinned: boolean;
  order: number;
  categoryId: string | null;
  tags: string[];
  createdAt: number;
  updatedAt: number;
  lastMessageEditedAt: number | null;
}

export interface HistoryEntry {
  id: string;
  personId: string;
  message: string;
  timestamp: number;
  reason: 'auto' | 'manual' | 'before_restore';
}

export interface Category {
  id: string;
  name: string;
  createdAt: number;
}

export interface SavedPhrase {
  id: string;
  title: string;
  text: string;
  createdAt: number;
  updatedAt: number;
}

export interface AppSettings {
  theme: ThemeMode;
  sortBy: SortOption;
}

export interface FilterState {
  search: string;
  status: 'all' | MessageStatus;
  categoryId: 'all' | 'uncategorized' | string;
  favoritesOnly: boolean;
  tag: 'all' | string;
}

export interface TextStats {
  words: number;
  charsNoWhitespace: number;
  charsWithWhitespace: number;
  letters: number;
  numbers: number;
  paragraphs: number;
  lines: number;
  readingTimeSeconds: number;
  readingTimeLabel: string;
}

export interface BackupPayload {
  version: number;
  app: '1/1 Messages';
  exportedAt: number;
  people: Person[];
  categories: Category[];
  phrases: SavedPhrase[];
  history: HistoryEntry[];
  settings: AppSettings;
}

export interface ToastItem {
  id: string;
  type: 'info' | 'success' | 'error';
  message: string;
}
