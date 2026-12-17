import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type UndoStackMap } from './hooks/useUndoRedo';
import {
  DEFAULT_SETTINGS,
  dbAddHistoryEntry,
  dbDeleteCategory,
  dbDeletePeople,
  dbDeletePhrase,
  dbImportMerge,
  dbReplaceAllData,
  dbSaveCategory,
  dbSavePeopleBulk,
  dbSavePerson,
  dbSavePhrase,
  dbSaveSettings,
  loadAllData,
} from './db/indexedDb';
import { getInitialTheme, useTheme } from './hooks/useTheme';
import type {
  AppSettings,
  BackupPayload,
  Category,
  FilterState,
  HistoryEntry,
  MessageStatus,
  Person,
  SavedPhrase,
  SortOption,
  ThemeMode,
  ToastItem,
} from './types';
import { buildBackupPayload, exportJsonBackup, mergeBackupData } from './utils/backup';
import { decodeSyncCode } from './utils/syncCode';
import { generateId } from './utils/id';
import { filterAndSortPeople, getAllTags } from './utils/peopleQuery';
import { hasMeaningfulText } from './utils/textStats';
import { AddPersonModal, type AddPersonMode } from './components/AddPersonModal';
import { BackupModal } from './components/BackupModal';
import { CategoriesModal } from './components/CategoriesModal';
import { Dashboard } from './components/Dashboard';
import { Header } from './components/Header';
import { PersonWorkspace } from './components/PersonWorkspace';
import { SavedPhrasesModal } from './components/SavedPhrasesModal';
import { ToastContainer } from './components/ToastContainer';

function parseHashPersonId(): string | null {
  if (typeof window === 'undefined') return null;
  const hash = window.location.hash;
  if (hash.startsWith('#person/')) {
    const id = decodeURIComponent(hash.slice('#person/'.length)).trim();
    return id || null;
  }
  return null;
}

export default function App() {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [people, setPeople] = useState<Person[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [phrases, setPhrases] = useState<SavedPhrase[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [settings, setSettings] = useState<AppSettings>(() => ({
    ...DEFAULT_SETTINGS,
    theme: getInitialTheme(),
  }));

  const [activePersonId, setActivePersonId] = useState<string | null>(() => parseHashPersonId());
  const [focusMode, setFocusMode] = useState(false);

  const [filters, setFilters] = useState<FilterState>({
    search: '',
    status: 'all',
    categoryId: 'all',
    favoritesOnly: false,
    tag: 'all',
  });

  const [addPersonOpen, setAddPersonOpen] = useState(false);
  const [addPersonMode, setAddPersonMode] = useState<AddPersonMode>('single');
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [phrasesOpen, setPhrasesOpen] = useState(false);
  const [backupOpen, setBackupOpen] = useState(false);
  const [incomingSyncPayload, setIncomingSyncPayload] = useState<BackupPayload | null>(null);
  const [incomingSyncError, setIncomingSyncError] = useState('');
  const [phraseInsertFn, setPhraseInsertFn] = useState<((text: string) => void) | null>(null);
  const undoStacksRef = useRef<UndoStackMap>(new Map());

  const [toasts, setToasts] = useState<ToastItem[]>([]);

  useTheme(settings.theme);

  const notify = useCallback((type: ToastItem['type'], message: string) => {
    const id = generateId();
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3800);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const loadDatabase = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await loadAllData();
      setPeople(data.people);
      setCategories(data.categories);
      setPhrases(data.phrases);
      setHistory(data.history);
      setSettings(data.settings);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to load local IndexedDB storage.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDatabase();
  }, [loadDatabase]);

  // Handle #sync=... links on load and hashchange, plus #person/... navigation
  const processSyncHash = useCallback(async () => {
    if (typeof window === 'undefined') return;
    const hash = window.location.hash;
    if (!hash.startsWith('#sync=')) return;

    const rawHash = hash;
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    const decoded = await decodeSyncCode(rawHash);
    if (decoded.ok) {
      setIncomingSyncPayload(decoded.payload);
      setIncomingSyncError('');
    } else {
      setIncomingSyncPayload(null);
      setIncomingSyncError(decoded.error);
    }
    setBackupOpen(true);
  }, []);

  useEffect(() => {
    void processSyncHash();
    const onHashChange = () => {
      if (window.location.hash.startsWith('#sync=')) {
        void processSyncHash();
      } else {
        setActivePersonId(parseHashPersonId());
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [processSyncHash]);

  const openPerson = useCallback((personId: string) => {
    setActivePersonId(personId);
    const targetHash = `#person/${encodeURIComponent(personId)}`;
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
  }, []);

  const goHome = useCallback(() => {
    setFocusMode(false);
    setActivePersonId(null);
    if (window.location.hash) {
      window.location.hash = '';
    }
  }, []);

  const filteredResults = useMemo(
    () => filterAndSortPeople(people, categories, filters, settings.sortBy),
    [people, categories, filters, settings.sortBy]
  );

  const orderedPeople = useMemo(
    () => filteredResults.map((r) => r.person),
    [filteredResults]
  );

  const allTags = useMemo(() => getAllTags(people), [people]);

  const activePerson = useMemo(
    () => (activePersonId ? people.find((p) => p.id === activePersonId) ?? null : null),
    [activePersonId, people]
  );

  const persistError = useCallback(
    (label: string) => {
      notify('error', `Failed to save ${label} to local storage.`);
    },
    [notify]
  );

  const updateSettings = useCallback(
    (patch: Partial<AppSettings>) => {
      setSettings((prev) => {
        const next = { ...prev, ...patch };
        void dbSaveSettings(next).catch(() => persistError('settings'));
        return next;
      });
    },
    [persistError]
  );

  const handleChangeTheme = useCallback(
    (theme: ThemeMode) => {
      updateSettings({ theme });
    },
    [updateSettings]
  );

  const handleChangeSort = useCallback(
    (sortBy: SortOption) => {
      updateSettings({ sortBy });
    },
    [updateSettings]
  );

  const handleAddPerson = useCallback(
    (input: { name: string; categoryId: string | null; openAfter: boolean }) => {
      const now = Date.now();
      const maxOrder = people.reduce((max, p) => Math.max(max, p.order ?? 0), 0);
      const newPerson: Person = {
        id: generateId(),
        name: input.name,
        message: '',
        notes: '',
        status: 'not_started',
        favorite: false,
        pinned: false,
        order: Math.max(now, maxOrder + 1),
        categoryId: input.categoryId,
        tags: [],
        createdAt: now,
        updatedAt: now,
        lastMessageEditedAt: null,
      };
      setPeople((prev) => [...prev, newPerson]);
      void dbSavePerson(newPerson).catch(() => persistError('person'));
      notify('success', `Added ${newPerson.name}.`);
      if (input.openAfter) {
        openPerson(newPerson.id);
      }
    },
    [notify, openPerson, people, persistError]
  );

  const handleBulkAddPeople = useCallback(
    (input: {
      names: string[];
      categoryId: string | null;
      tags: string[];
      skippedDuplicates: number;
    }) => {
      if (input.names.length === 0) return;
      const baseTime = Date.now();
      const maxOrder = people.reduce((max, p) => Math.max(max, p.order ?? 0), 0);
      const startOrder = Math.max(baseTime, maxOrder + 1);
      const created: Person[] = input.names.map((name, idx) => ({
        id: generateId(),
        name,
        message: '',
        notes: '',
        status: 'not_started',
        favorite: false,
        pinned: false,
        order: startOrder + idx,
        categoryId: input.categoryId,
        tags: input.tags,
        createdAt: baseTime + idx,
        updatedAt: baseTime + idx,
        lastMessageEditedAt: null,
      }));
      setPeople((prev) => [...prev, ...created]);
      void dbSavePeopleBulk(created).catch(() => persistError('bulk add people'));
      const skippedNote =
        input.skippedDuplicates > 0 ? ` (${input.skippedDuplicates} duplicate(s) skipped)` : '';
      notify(
        'success',
        `Added ${created.length} ${created.length === 1 ? 'person' : 'people'}${skippedNote}.`
      );
    },
    [notify, people, persistError]
  );

  const handleUpdatePerson = useCallback(
    (
      personId: string,
      patch: Partial<
        Pick<
          Person,
          | 'name'
          | 'message'
          | 'notes'
          | 'status'
          | 'favorite'
          | 'pinned'
          | 'order'
          | 'categoryId'
          | 'tags'
          | 'lastMessageEditedAt'
        >
      >
    ) => {
      setPeople((prev) => {
        let updatedTarget: Person | null = null;
        const next = prev.map((p) => {
          if (p.id !== personId) return p;
          updatedTarget = {
            ...p,
            ...patch,
            updatedAt: Date.now(),
          };
          return updatedTarget;
        });
        if (updatedTarget) {
          void dbSavePerson(updatedTarget).catch(() => persistError('changes'));
        }
        return next;
      });
    },
    [persistError]
  );

  const handleDeletePeople = useCallback(
    (personIds: string[]) => {
      if (personIds.length === 0) return;
      const idSet = new Set(personIds);
      setPeople((prev) => prev.filter((p) => !idSet.has(p.id)));
      setHistory((prev) => prev.filter((h) => !idSet.has(h.personId)));
      void dbDeletePeople(personIds).catch(() => persistError('deletion'));
      if (activePersonId && idSet.has(activePersonId)) {
        goHome();
      }
      notify(
        'success',
        personIds.length === 1 ? 'Person deleted.' : `Deleted ${personIds.length} people.`
      );
    },
    [activePersonId, goHome, notify, persistError]
  );

  const handleToggleFavorite = useCallback(
    (personId: string) => {
      const target = people.find((p) => p.id === personId);
      if (!target) return;
      handleUpdatePerson(personId, { favorite: !target.favorite });
    },
    [handleUpdatePerson, people]
  );

  const handleTogglePin = useCallback(
    (personId: string) => {
      const target = people.find((p) => p.id === personId);
      if (!target) return;
      const nextPinned = !target.pinned;
      handleUpdatePerson(personId, { pinned: nextPinned });
      notify('success', nextPinned ? `Pinned ${target.name} to top.` : `Unpinned ${target.name}.`);
    },
    [handleUpdatePerson, notify, people]
  );

  const handleReorderPeople = useCallback(
    (reorderedVisibleIds: string[]) => {
      const visibleSet = new Set(reorderedVisibleIds);
      const currentFullSorted = filterAndSortPeople(
        people,
        categories,
        {
          search: '',
          status: 'all',
          categoryId: 'all',
          favoritesOnly: false,
          tag: 'all',
        },
        settings.sortBy
      ).map((r) => r.person);

      // Replace visible slots with reorderedVisibleIds while preserving relative order of hidden items
      const byId = new Map(people.map((p) => [p.id, p]));
      let visibleCursor = 0;
      const mergedFullOrder: Person[] = [];
      for (const p of currentFullSorted) {
        if (visibleSet.has(p.id) && visibleCursor < reorderedVisibleIds.length) {
          const replacement = byId.get(reorderedVisibleIds[visibleCursor++]);
          if (replacement) mergedFullOrder.push(replacement);
        } else {
          mergedFullOrder.push(p);
        }
      }
      while (visibleCursor < reorderedVisibleIds.length) {
        const extra = byId.get(reorderedVisibleIds[visibleCursor++]);
        if (extra) mergedFullOrder.push(extra);
      }

      const updated = mergedFullOrder.map((p, idx) => ({
        ...p,
        order: idx,
      }));
      setPeople(updated);
      void dbSavePeopleBulk(updated).catch(() => persistError('custom order'));

      if (settings.sortBy !== 'custom') {
        updateSettings({ sortBy: 'custom' });
        notify('info', 'Switched to Custom Order.');
      }
    },
    [categories, notify, people, persistError, settings.sortBy, updateSettings]
  );

  const handleBulkSetStatus = useCallback(
    (personIds: string[], status: MessageStatus) => {
      const idSet = new Set(personIds);
      let skippedEmpty = 0;
      const updated: Person[] = [];

      setPeople((prev) =>
        prev.map((p) => {
          if (!idSet.has(p.id)) return p;
          if (status === 'completed' && !hasMeaningfulText(p.message)) {
            skippedEmpty++;
            return p;
          }
          const next = { ...p, status, updatedAt: Date.now() };
          updated.push(next);
          return next;
        })
      );

      if (updated.length > 0) {
        void dbSavePeopleBulk(updated).catch(() => persistError('bulk status'));
      }

      if (skippedEmpty > 0) {
        notify(
          'info',
          `Updated ${updated.length} person(s). Skipped ${skippedEmpty} with empty messages.`
        );
      } else {
        notify('success', `Updated status for ${updated.length} person(s).`);
      }
    },
    [notify, persistError]
  );

  const handleBulkSetCategory = useCallback(
    (personIds: string[], categoryId: string | null) => {
      const idSet = new Set(personIds);
      const updated: Person[] = [];
      setPeople((prev) =>
        prev.map((p) => {
          if (!idSet.has(p.id)) return p;
          const next = { ...p, categoryId, updatedAt: Date.now() };
          updated.push(next);
          return next;
        })
      );
      if (updated.length > 0) {
        void dbSavePeopleBulk(updated).catch(() => persistError('bulk category'));
      }
      notify('success', `Updated category for ${updated.length} person(s).`);
    },
    [notify, persistError]
  );

  const handleBulkAddTag = useCallback(
    (personIds: string[], tag: string) => {
      const idSet = new Set(personIds);
      const updated: Person[] = [];
      setPeople((prev) =>
        prev.map((p) => {
          if (!idSet.has(p.id) || p.tags.includes(tag)) return p;
          const next = { ...p, tags: [...p.tags, tag], updatedAt: Date.now() };
          updated.push(next);
          return next;
        })
      );
      if (updated.length > 0) {
        void dbSavePeopleBulk(updated).catch(() => persistError('bulk tags'));
      }
      notify('success', `Added tag "#${tag}" to ${updated.length} person(s).`);
    },
    [notify, persistError]
  );

  const handleBulkRemoveTag = useCallback(
    (personIds: string[], tag: string) => {
      const idSet = new Set(personIds);
      const updated: Person[] = [];
      setPeople((prev) =>
        prev.map((p) => {
          if (!idSet.has(p.id) || !p.tags.includes(tag)) return p;
          const next = {
            ...p,
            tags: p.tags.filter((t) => t !== tag),
            updatedAt: Date.now(),
          };
          updated.push(next);
          return next;
        })
      );
      if (updated.length > 0) {
        void dbSavePeopleBulk(updated).catch(() => persistError('bulk tags'));
      }
      notify('success', `Removed tag "#${tag}" from ${updated.length} person(s).`);
    },
    [notify, persistError]
  );

  const handleBulkSetFavorite = useCallback(
    (personIds: string[], favorite: boolean) => {
      const idSet = new Set(personIds);
      const updated: Person[] = [];
      setPeople((prev) =>
        prev.map((p) => {
          if (!idSet.has(p.id)) return p;
          const next = { ...p, favorite, updatedAt: Date.now() };
          updated.push(next);
          return next;
        })
      );
      if (updated.length > 0) {
        void dbSavePeopleBulk(updated).catch(() => persistError('bulk favorites'));
      }
      notify(
        'success',
        favorite
          ? `Added ${updated.length} person(s) to favorites.`
          : `Removed ${updated.length} person(s) from favorites.`
      );
    },
    [notify, persistError]
  );

  const handleBulkSetPinned = useCallback(
    (personIds: string[], pinned: boolean) => {
      const idSet = new Set(personIds);
      const updated: Person[] = [];
      setPeople((prev) =>
        prev.map((p) => {
          if (!idSet.has(p.id)) return p;
          const next = { ...p, pinned, updatedAt: Date.now() };
          updated.push(next);
          return next;
        })
      );
      if (updated.length > 0) {
        void dbSavePeopleBulk(updated).catch(() => persistError('bulk pin'));
      }
      notify(
        'success',
        pinned
          ? `Pinned ${updated.length} person(s) to top.`
          : `Unpinned ${updated.length} person(s).`
      );
    },
    [notify, persistError]
  );

  const handleCreateCategory = useCallback(
    (name: string) => {
      const cat: Category = {
        id: generateId(),
        name,
        createdAt: Date.now(),
      };
      setCategories((prev) => [...prev, cat]);
      void dbSaveCategory(cat).catch(() => persistError('category'));
      notify('success', `Created category "${name}".`);
    },
    [notify, persistError]
  );

  const handleRenameCategory = useCallback(
    (id: string, name: string) => {
      setCategories((prev) =>
        prev.map((c) => {
          if (c.id !== id) return c;
          const next = { ...c, name };
          void dbSaveCategory(next).catch(() => persistError('category'));
          return next;
        })
      );
      notify('success', `Renamed category to "${name}".`);
    },
    [notify, persistError]
  );

  const handleDeleteCategory = useCallback(
    (id: string) => {
      const updatedPeople: Person[] = [];
      setCategories((prev) => prev.filter((c) => c.id !== id));
      setPeople((prev) =>
        prev.map((p) => {
          if (p.categoryId !== id) return p;
          const next = { ...p, categoryId: null, updatedAt: Date.now() };
          updatedPeople.push(next);
          return next;
        })
      );
      void dbDeleteCategory(id, updatedPeople).catch(() => persistError('category deletion'));
      if (filters.categoryId === id) {
        setFilters((prev) => ({ ...prev, categoryId: 'all' }));
      }
      notify('success', 'Category deleted.');
    },
    [filters.categoryId, notify, persistError]
  );

  const handleAddPhrase = useCallback(
    (input: { title: string; text: string }) => {
      const now = Date.now();
      const phrase: SavedPhrase = {
        id: generateId(),
        title: input.title,
        text: input.text,
        createdAt: now,
        updatedAt: now,
      };
      setPhrases((prev) => [phrase, ...prev]);
      void dbSavePhrase(phrase).catch(() => persistError('saved phrase'));
      notify('success', `Saved phrase "${phrase.title}".`);
    },
    [notify, persistError]
  );

  const handleUpdatePhrase = useCallback(
    (id: string, input: { title: string; text: string }) => {
      setPhrases((prev) =>
        prev.map((p) => {
          if (p.id !== id) return p;
          const next = { ...p, title: input.title, text: input.text, updatedAt: Date.now() };
          void dbSavePhrase(next).catch(() => persistError('saved phrase'));
          return next;
        })
      );
      notify('success', 'Updated saved phrase.');
    },
    [notify, persistError]
  );

  const handleDeletePhrase = useCallback(
    (id: string) => {
      setPhrases((prev) => prev.filter((p) => p.id !== id));
      void dbDeletePhrase(id).catch(() => persistError('phrase deletion'));
      notify('success', 'Deleted saved phrase.');
    },
    [notify, persistError]
  );

  const handleRecordHistory = useCallback(
    (personId: string, message: string, reason: HistoryEntry['reason']) => {
      const entry: HistoryEntry = {
        id: generateId(),
        personId,
        message,
        timestamp: Date.now(),
        reason,
      };
      setHistory((prev) => [...prev, entry]);
      void dbAddHistoryEntry(entry).catch(() => persistError('message history'));
    },
    [persistError]
  );

  const handleOpenRandomPerson = useCallback(
    (excludeId?: string) => {
      const pool = orderedPeople.length > 0 ? orderedPeople : people;
      const candidates = excludeId && pool.length > 1
        ? pool.filter((p) => p.id !== excludeId)
        : pool;
      if (candidates.length === 0) return;
      const pick = candidates[Math.floor(Math.random() * candidates.length)];
      openPerson(pick.id);
    },
    [openPerson, orderedPeople, people]
  );

  const handleExportJson = useCallback(() => {
    try {
      const payload = buildBackupPayload({
        people,
        categories,
        phrases,
        history,
        settings,
      });
      exportJsonBackup(payload);
      notify('success', 'Downloaded full JSON backup.');
    } catch {
      notify('error', 'Failed to export JSON backup.');
    }
  }, [categories, history, notify, people, phrases, settings]);

  const handleImportMerge = useCallback(
    async (payload: BackupPayload) => {
      try {
        const merged = mergeBackupData(
          { people, categories, phrases, history },
          payload
        );
        await dbImportMerge({
          people: merged.people,
          categories: merged.categories,
          phrases: merged.phrases,
          history: merged.history,
        });
        setPeople(merged.people);
        setCategories(merged.categories);
        setPhrases(merged.phrases);
        setHistory(merged.history);
        notify(
          'success',
          `Imported ${merged.addedPeople} people (${merged.skippedDuplicatePeople} duplicate(s) skipped), ${merged.addedPhrases} phrase(s).`
        );
        setBackupOpen(false);
      } catch {
        notify('error', 'Failed to merge backup into local storage.');
      }
    },
    [categories, history, notify, people, phrases]
  );

  const handleImportReplace = useCallback(
    async (payload: BackupPayload) => {
      try {
        await dbReplaceAllData({
          people: payload.people,
          categories: payload.categories,
          phrases: payload.phrases,
          history: payload.history,
          settings: payload.settings,
        });
        setPeople(payload.people);
        setCategories(payload.categories);
        setPhrases(payload.phrases);
        setHistory(payload.history);
        setSettings(payload.settings);
        goHome();
        notify(
          'success',
          `Restored ${payload.people.length} people and ${payload.phrases.length} saved phrase(s).`
        );
        setBackupOpen(false);
      } catch {
        notify('error', 'Failed to replace data from backup.');
      }
    },
    [goHome, notify]
  );

  const activePersonHistory = useMemo(
    () => (activePerson ? history.filter((h) => h.personId === activePerson.id) : []),
    [activePerson, history]
  );

  if (loading) {
    return (
      <div className="app-shell">
        <div className="main-container" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <p className="muted-text">Loading workspace...</p>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="app-shell">
        <div className="main-container">
          <div className="error-box" style={{ maxWidth: '520px', margin: '3rem auto' }}>
            <h1 style={{ margin: '0 0 0.5rem 0', fontSize: '1.1rem' }}>
              Storage Unavailable
            </h1>
            <p style={{ margin: '0 0 1rem 0' }}>{loadError}</p>
            <button type="button" className="btn btn-primary" onClick={() => void loadDatabase()}>
              Retry
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell">
      {!focusMode && (
        <Header
          theme={settings.theme}
          onChangeTheme={handleChangeTheme}
          onOpenPhrases={() => {
            setPhraseInsertFn(null);
            setPhrasesOpen(true);
          }}
          onOpenCategories={() => setCategoriesOpen(true)}
          onOpenBackup={() => setBackupOpen(true)}
          onGoHome={goHome}
        />
      )}

      <main className="main-container">
        {activePerson ? (
          <PersonWorkspace
            key={activePerson.id}
            person={activePerson}
            allPeople={people}
            orderedPeople={orderedPeople.length > 0 ? orderedPeople : people}
            categories={categories}
            allTags={allTags}
            personHistory={activePersonHistory}
            undoStacksRef={undoStacksRef}
            focusMode={focusMode}
            onToggleFocusMode={setFocusMode}
            onBackToDashboard={goHome}
            onSelectPerson={openPerson}
            onRandomPerson={(excludeId) => handleOpenRandomPerson(excludeId)}
            onUpdatePerson={handleUpdatePerson}
            onDeletePerson={(id) => handleDeletePeople([id])}
            onRecordHistory={handleRecordHistory}
            onOpenInsertPhrase={(insertFn) => {
              setPhraseInsertFn(() => insertFn);
              setPhrasesOpen(true);
            }}
            onNotify={notify}
          />
        ) : (
          <Dashboard
            people={people}
            filteredResults={filteredResults}
            categories={categories}
            allTags={allTags}
            filters={filters}
            sortBy={settings.sortBy}
            onChangeFilters={setFilters}
            onChangeSort={handleChangeSort}
            onOpenAddPerson={(mode = 'single') => {
              setAddPersonMode(mode);
              setAddPersonOpen(true);
            }}
            onOpenPerson={openPerson}
            onOpenRandomPerson={() => handleOpenRandomPerson()}
            onToggleFavorite={handleToggleFavorite}
            onTogglePin={handleTogglePin}
            onReorderPeople={handleReorderPeople}
            onDeletePeople={handleDeletePeople}
            onBulkSetStatus={handleBulkSetStatus}
            onBulkSetCategory={handleBulkSetCategory}
            onBulkAddTag={handleBulkAddTag}
            onBulkRemoveTag={handleBulkRemoveTag}
            onBulkSetFavorite={handleBulkSetFavorite}
            onBulkSetPinned={handleBulkSetPinned}
            onNotify={notify}
          />
        )}
      </main>

      {addPersonOpen && (
        <AddPersonModal
          open
          initialMode={addPersonMode}
          people={people}
          categories={categories}
          onClose={() => setAddPersonOpen(false)}
          onAdd={handleAddPerson}
          onBulkAdd={handleBulkAddPeople}
          onOpenExisting={openPerson}
        />
      )}

      {categoriesOpen && (
        <CategoriesModal
          open
          categories={categories}
          people={people}
          onClose={() => setCategoriesOpen(false)}
          onCreateCategory={handleCreateCategory}
          onRenameCategory={handleRenameCategory}
          onDeleteCategory={handleDeleteCategory}
        />
      )}

      {phrasesOpen && (
        <SavedPhrasesModal
          open
          phrases={phrases}
          onClose={() => {
            setPhrasesOpen(false);
            setPhraseInsertFn(null);
          }}
          onAddPhrase={handleAddPhrase}
          onUpdatePhrase={handleUpdatePhrase}
          onDeletePhrase={handleDeletePhrase}
          onInsertPhrase={phraseInsertFn ?? undefined}
        />
      )}

      {backupOpen && (
        <BackupModal
          open
          people={people}
          buildCurrentPayload={() =>
            buildBackupPayload({ people, categories, phrases, history, settings })
          }
          initialPendingPayload={incomingSyncPayload}
          initialError={incomingSyncError}
          onClose={() => {
            setBackupOpen(false);
            setIncomingSyncPayload(null);
            setIncomingSyncError('');
          }}
          onExportJson={handleExportJson}
          onImportMerge={handleImportMerge}
          onImportReplace={handleImportReplace}
          onNotify={notify}
        />
      )}

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
