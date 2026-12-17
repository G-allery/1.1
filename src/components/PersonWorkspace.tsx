import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookMarked,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  History,
  Maximize2,
  Minimize2,
  Pencil,
  Pin,
  Plus,
  Redo2,
  RotateCcw,
  Shuffle,
  Star,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import type { Category, HistoryEntry, MessageStatus, Person } from '../types';
import { exportIndividualTxt } from '../utils/backup';
import { copyTextToClipboard } from '../utils/clipboard';
import {
  computeTextStats,
  detectTextDirection,
  findSimilarPeople,
  formatDateTime,
  hasMeaningfulText,
} from '../utils/textStats';
import { type UndoStackMap, useUndoRedo } from '../hooks/useUndoRedo';
import { ConfirmModal } from './ConfirmModal';

interface PersonWorkspaceProps {
  person: Person;
  allPeople: Person[];
  orderedPeople: Person[];
  categories: Category[];
  allTags: string[];
  personHistory: HistoryEntry[];
  undoStacksRef: React.MutableRefObject<UndoStackMap>;
  focusMode: boolean;
  onToggleFocusMode: (next: boolean) => void;
  onBackToDashboard: () => void;
  onSelectPerson: (personId: string) => void;
  onRandomPerson: (excludeId: string) => void;
  onUpdatePerson: (
    personId: string,
    patch: Partial<
      Pick<
        Person,
        'name' | 'message' | 'notes' | 'status' | 'favorite' | 'pinned' | 'categoryId' | 'tags' | 'lastMessageEditedAt'
      >
    >
  ) => void;
  onDeletePerson: (personId: string) => void;
  onRecordHistory: (personId: string, message: string, reason: HistoryEntry['reason']) => void;
  onOpenInsertPhrase: (insertFn: (phraseText: string) => void) => void;
  onNotify: (type: 'info' | 'success' | 'error', message: string) => void;
}

type EditorTab = 'write' | 'preview' | 'split';

const HISTORY_INTERVAL_MS = 15000;
const HISTORY_MIN_CHAR_DELTA = 10;

export const PersonWorkspace: React.FC<PersonWorkspaceProps> = ({
  person,
  allPeople,
  orderedPeople,
  categories,
  allTags,
  personHistory,
  undoStacksRef,
  focusMode,
  onToggleFocusMode,
  onBackToDashboard,
  onSelectPerson,
  onRandomPerson,
  onUpdatePerson,
  onDeletePerson,
  onRecordHistory,
  onOpenInsertPhrase,
  onNotify,
}) => {
  const [draftMessage, setDraftMessage] = useState(person.message);
  const [draftNotes, setDraftNotes] = useState(person.notes);
  const [saveState, setSaveState] = useState<'saved' | 'saving'>('saved');
  const [lastSavedAt, setLastSavedAt] = useState<number>(person.updatedAt);

  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput] = useState(person.name);
  const [tagInput, setTagInput] = useState('');
  const [editorTab, setEditorTab] = useState<EditorTab>('write');

  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [viewingHistoryEntry, setViewingHistoryEntry] = useState<HistoryEntry | null>(null);
  const [restoreConfirmEntry, setRestoreConfirmEntry] = useState<HistoryEntry | null>(null);
  const [copyNextPromptOpen, setCopyNextPromptOpen] = useState(false);
  const [manualCopyText, setManualCopyText] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const draftMessageRef = useRef(draftMessage);
  const draftNotesRef = useRef(draftNotes);
  const personRef = useRef(person);
  const saveTimerRef = useRef<number | null>(null);
  const lastSnapshotMetaRef = useRef<{ personId: string; text: string; time: number }>({
    personId: person.id,
    text: person.message,
    time: person.updatedAt,
  });

  const { canUndo, canRedo, recordChange, syncExternal, undo, redo } = useUndoRedo(
    person.id,
    person.message,
    undoStacksRef
  );

  // Keep personRef fresh
  useEffect(() => {
    personRef.current = person;
  }, [person]);

  const flushChanges = useCallback(
    (forceSnapshot = false) => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }

      const currentPerson = personRef.current;
      const nextMsg = draftMessageRef.current;
      const nextNotes = draftNotesRef.current;

      const msgChanged = nextMsg !== currentPerson.message;
      const notesChanged = nextNotes !== currentPerson.notes;

      if (msgChanged || notesChanged) {
        const patch: Parameters<typeof onUpdatePerson>[1] = {};
        if (msgChanged) {
          patch.message = nextMsg;
          patch.lastMessageEditedAt = Date.now();
          // Transition not_started -> draft when meaningful text is typed,
          // and draft/completed -> not_started if emptied completely
          if (!hasMeaningfulText(nextMsg)) {
            if (currentPerson.status !== 'not_started') {
              patch.status = 'not_started';
            }
          } else if (currentPerson.status === 'not_started') {
            patch.status = 'draft';
          }
        }
        if (notesChanged) {
          patch.notes = nextNotes;
        }
        personRef.current = { ...currentPerson, ...patch };
        onUpdatePerson(currentPerson.id, patch);
        setLastSavedAt(Date.now());
      }

      // Check if we should create a history snapshot
      const snapMeta = lastSnapshotMetaRef.current;
      if (snapMeta.personId === currentPerson.id && nextMsg !== snapMeta.text) {
        const now = Date.now();
        const charDiff = Math.abs(nextMsg.length - snapMeta.text.length);
        const timeElapsed = now - snapMeta.time;
        if (
          (forceSnapshot && snapMeta.text !== nextMsg) ||
          (timeElapsed >= HISTORY_INTERVAL_MS && charDiff >= HISTORY_MIN_CHAR_DELTA) ||
          charDiff >= 80
        ) {
          if (snapMeta.text.trim().length > 0) {
            onRecordHistory(currentPerson.id, snapMeta.text, 'auto');
          }
          lastSnapshotMetaRef.current = {
            personId: currentPerson.id,
            text: nextMsg,
            time: now,
          };
        }
      }

      setSaveState('saved');
    },
    [onRecordHistory, onUpdatePerson]
  );

  // Flush on unmount or before switching personId
  useEffect(() => {
    const activeId = person.id;
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      if (personRef.current.id === activeId) {
        flushChanges(true);
      }
    };
  }, [person.id, flushChanges]);

  // Flush on page hide / tab switch
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushChanges(true);
      }
    };
    const handleBeforeUnload = () => flushChanges(true);

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handleBeforeUnload);
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handleBeforeUnload);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [flushChanges]);

  const scheduleAutosave = useCallback(() => {
    setSaveState('saving');
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      flushChanges(false);
    }, 350);
  }, [flushChanges]);

  const handleMessageChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const next = e.target.value;
    const selStart = e.target.selectionStart ?? next.length;
    const selEnd = e.target.selectionEnd ?? next.length;
    setDraftMessage(next);
    draftMessageRef.current = next;
    recordChange(person.id, next, selStart, selEnd);
    scheduleAutosave();
  };

  const handleNotesChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const next = e.target.value;
    setDraftNotes(next);
    draftNotesRef.current = next;
    scheduleAutosave();
  };

  const applyUndoRedoSnapshot = useCallback(
    (snapshot: { text: string; selectionStart: number; selectionEnd: number } | null) => {
      if (!snapshot) return;
      setDraftMessage(snapshot.text);
      draftMessageRef.current = snapshot.text;
      scheduleAutosave();
      requestAnimationFrame(() => {
        const el = textareaRef.current;
        if (el) {
          el.focus();
          el.setSelectionRange(snapshot.selectionStart, snapshot.selectionEnd);
        }
      });
    },
    [scheduleAutosave]
  );

  const handleUndo = useCallback(() => {
    applyUndoRedoSnapshot(undo(person.id));
  }, [applyUndoRedoSnapshot, person.id, undo]);

  const handleRedo = useCallback(() => {
    applyUndoRedoSnapshot(redo(person.id));
  }, [applyUndoRedoSnapshot, person.id, redo]);

  const handleInsertPhraseText = useCallback(
    (phraseText: string) => {
      const el = textareaRef.current;
      const current = draftMessageRef.current;
      const start = el ? el.selectionStart ?? current.length : current.length;
      const end = el ? el.selectionEnd ?? current.length : current.length;

      const nextText = current.slice(0, start) + phraseText + current.slice(end);
      const nextCursor = start + phraseText.length;

      setDraftMessage(nextText);
      draftMessageRef.current = nextText;
      recordChange(person.id, nextText, nextCursor, nextCursor, { immediate: true });
      scheduleAutosave();

      requestAnimationFrame(() => {
        if (textareaRef.current) {
          textareaRef.current.focus();
          textareaRef.current.setSelectionRange(nextCursor, nextCursor);
        }
      });
    },
    [person.id, recordChange, scheduleAutosave]
  );

  // Ordered navigation list
  const currentIndex = useMemo(
    () => orderedPeople.findIndex((p) => p.id === person.id),
    [orderedPeople, person.id]
  );
  const prevPerson = currentIndex > 0 ? orderedPeople[currentIndex - 1] : null;
  const nextPerson =
    currentIndex >= 0 && currentIndex < orderedPeople.length - 1
      ? orderedPeople[currentIndex + 1]
      : null;

  const navigateToPerson = useCallback(
    (targetId: string) => {
      flushChanges(true);
      onSelectPerson(targetId);
    },
    [flushChanges, onSelectPerson]
  );

  const handleCopyMessage = useCallback(async () => {
    flushChanges(false);
    const text = draftMessageRef.current;
    if (!hasMeaningfulText(text)) {
      onNotify('info', 'Message is empty. Write something before copying.');
      return false;
    }
    const res = await copyTextToClipboard(text);
    if (res.ok) {
      onNotify('success', `Copied ${person.name}'s message to clipboard.`);
      return true;
    } else {
      onNotify('error', res.error ?? 'Clipboard copy blocked.');
      setManualCopyText(text);
      return false;
    }
  }, [flushChanges, onNotify, person.name]);

  const moveAfterCopyAndNext = useCallback(
    (markCompleted: boolean) => {
      const hasText = hasMeaningfulText(draftMessageRef.current);
      if (markCompleted && hasText && person.status !== 'completed') {
        onUpdatePerson(person.id, { status: 'completed' });
      }
      setCopyNextPromptOpen(false);

      if (nextPerson) {
        onNotify(
          'success',
          markCompleted
            ? `Copied & marked completed. Opened ${nextPerson.name}.`
            : `Copied. Opened ${nextPerson.name}.`
        );
        navigateToPerson(nextPerson.id);
      } else {
        onNotify(
          'success',
          markCompleted
            ? `Copied & marked completed! You've finished the last person in this list.`
            : `Copied! You've reached the last person in this list.`
        );
      }
    },
    [navigateToPerson, nextPerson, onNotify, onUpdatePerson, person.id, person.status]
  );

  const handleCopyAndNext = useCallback(async () => {
    flushChanges(false);
    const text = draftMessageRef.current;
    if (!hasMeaningfulText(text)) {
      onNotify('info', 'Message is empty. Write something before using Copy & Next.');
      return;
    }

    const res = await copyTextToClipboard(text);
    if (!res.ok) {
      onNotify('error', res.error ?? 'Clipboard copy blocked.');
      setManualCopyText(text);
      return;
    }

    if (person.status === 'completed') {
      moveAfterCopyAndNext(false);
    } else {
      // Explicit confirmation before marking as Completed
      setCopyNextPromptOpen(true);
    }
  }, [flushChanges, moveAfterCopyAndNext, onNotify, person.status]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;

      if (e.key === 'Escape' && focusMode && !copyNextPromptOpen && !confirmDeleteOpen && !viewingHistoryEntry && !restoreConfirmEntry && !manualCopyText) {
        onToggleFocusMode(false);
        return;
      }

      if (mod && e.key === 'Enter') {
        e.preventDefault();
        void handleCopyMessage();
        return;
      }

      const target = e.target as HTMLElement | null;
      const isTextField =
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLInputElement ||
        target?.isContentEditable;

      // Only navigate with Ctrl+Left/Right when NOT inside a text field so word-jumping works normally
      if (mod && !isTextField) {
        if (e.key === 'ArrowLeft' && prevPerson) {
          e.preventDefault();
          navigateToPerson(prevPerson.id);
        } else if (e.key === 'ArrowRight' && nextPerson) {
          e.preventDefault();
          navigateToPerson(nextPerson.id);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    confirmDeleteOpen,
    copyNextPromptOpen,
    focusMode,
    handleCopyMessage,
    manualCopyText,
    navigateToPerson,
    nextPerson,
    onToggleFocusMode,
    prevPerson,
    restoreConfirmEntry,
    viewingHistoryEntry,
  ]);

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const mod = e.ctrlKey || e.metaKey;
    if (!mod) return;

    const key = e.key.toLowerCase();
    if (key === 'z' && !e.shiftKey) {
      e.preventDefault();
      handleUndo();
    } else if ((key === 'z' && e.shiftKey) || key === 'y') {
      e.preventDefault();
      handleRedo();
    }
  };

  const liveStats = useMemo(() => computeTextStats(draftMessage), [draftMessage]);
  const detectedDir = useMemo(() => detectTextDirection(draftMessage), [draftMessage]);

  const similarOnRename = useMemo(() => {
    if (!editingName) return [];
    return findSimilarPeople(nameInput, allPeople, person.id);
  }, [allPeople, editingName, nameInput, person.id]);

  const handleSaveName = () => {
    const trimmed = nameInput.trim();
    if (!trimmed) {
      setNameInput(person.name);
      setEditingName(false);
      return;
    }
    if (trimmed !== person.name) {
      onUpdatePerson(person.id, { name: trimmed });
    }
    setEditingName(false);
  };

  const handleAddTag = (rawTag: string) => {
    const tag = rawTag.trim();
    if (!tag) return;
    if (!person.tags.includes(tag)) {
      onUpdatePerson(person.id, { tags: [...person.tags, tag] });
    }
    setTagInput('');
  };

  const handleRemoveTag = (tagToRemove: string) => {
    onUpdatePerson(person.id, {
      tags: person.tags.filter((t) => t !== tagToRemove),
    });
  };

  const handleStatusChange = (nextStatus: MessageStatus) => {
    if (nextStatus === 'completed' && !hasMeaningfulText(draftMessage)) {
      onNotify('info', 'Write a message before marking it as Completed.');
      return;
    }
    flushChanges(false);
    onUpdatePerson(person.id, { status: nextStatus });
  };

  const handleRestoreVersion = (entry: HistoryEntry) => {
    // Preserve current version in history before restoration
    const currentText = draftMessageRef.current;
    if (currentText !== entry.message) {
      onRecordHistory(person.id, currentText, 'before_restore');
    }
    setDraftMessage(entry.message);
    draftMessageRef.current = entry.message;
    syncExternal(person.id, entry.message);
    lastSnapshotMetaRef.current = {
      personId: person.id,
      text: entry.message,
      time: Date.now(),
    };

    const nextStatus: MessageStatus = !hasMeaningfulText(entry.message)
      ? 'not_started'
      : person.status === 'not_started'
        ? 'draft'
        : person.status;

    onUpdatePerson(person.id, {
      message: entry.message,
      status: nextStatus,
      lastMessageEditedAt: Date.now(),
    });
    setLastSavedAt(Date.now());
    setSaveState('saved');
    setRestoreConfirmEntry(null);
    setViewingHistoryEntry(null);
    onNotify('success', 'Previous version restored (current version saved to history).');
  };

  const sortedHistory = useMemo(
    () => [...personHistory].sort((a, b) => b.timestamp - a.timestamp),
    [personHistory]
  );

  const [previewTimeLabel] = useState(() =>
    new Intl.DateTimeFormat(undefined, {
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date())
  );

  const renderLiveStats = (compact = false) => (
    <div className="live-stats-grid" aria-label="Message statistics">
      <div className="live-stat-item">
        <div className="live-stat-num">{liveStats.words}</div>
        <div className="live-stat-lbl">Words</div>
      </div>
      <div className="live-stat-item">
        <div className="live-stat-num">{liveStats.charsNoWhitespace}</div>
        <div className="live-stat-lbl">Chars (no spaces)</div>
      </div>
      <div className="live-stat-item">
        <div className="live-stat-num">{liveStats.charsWithWhitespace}</div>
        <div className="live-stat-lbl">Chars (total)</div>
      </div>
      <div className="live-stat-item">
        <div className="live-stat-num">{liveStats.readingTimeLabel}</div>
        <div className="live-stat-lbl">Read Time</div>
      </div>
      {!compact && (
        <>
          <div className="live-stat-item">
            <div className="live-stat-num">{liveStats.letters}</div>
            <div className="live-stat-lbl">Letters (AR/EN)</div>
          </div>
          <div className="live-stat-item">
            <div className="live-stat-num">{liveStats.numbers}</div>
            <div className="live-stat-lbl">Numbers</div>
          </div>
          <div className="live-stat-item">
            <div className="live-stat-num">{liveStats.paragraphs}</div>
            <div className="live-stat-lbl">Paragraphs</div>
          </div>
          <div className="live-stat-item">
            <div className="live-stat-num">{liveStats.lines}</div>
            <div className="live-stat-lbl">Lines</div>
          </div>
        </>
      )}
    </div>
  );

  const renderEditorBox = () => (
    <div>
      <textarea
        ref={textareaRef}
        className="editor-textarea bidi-plaintext"
        dir="auto"
        placeholder={`Write a personal New Year's message for ${person.name}...\nاكتب رسالتك هنا بالعربية أو الإنجليزية...`}
        value={draftMessage}
        onChange={handleMessageChange}
        onKeyDown={handleTextareaKeyDown}
        onBlur={() => flushChanges(false)}
        aria-label={`Message for ${person.name}`}
      />
    </div>
  );

  const renderWhatsAppPreview = () => (
    <div className="wa-preview-canvas" aria-label="WhatsApp message preview">
      <div className="wa-header-bar">
        <span style={{ fontWeight: 600 }} dir="auto">
          {person.name}
        </span>
        <span>WhatsApp Preview</span>
      </div>

      {hasMeaningfulText(draftMessage) ? (
        <div className="wa-bubble-row">
          <div className="wa-bubble">
            <div className="wa-bubble-text bidi-plaintext" dir="auto">
              {draftMessage}
            </div>
            <div className="wa-bubble-meta">
              <span>{previewTimeLabel}</span>
              <CheckCheck size={14} />
            </div>
          </div>
        </div>
      ) : (
        <div
          style={{
            marginTop: '2rem',
            textAlign: 'center',
            color: 'var(--text-muted)',
            fontSize: '0.88rem',
          }}
        >
          Start typing a message to preview how it will appear in a chat bubble.
        </div>
      )}
    </div>
  );

  // FOCUS MODE
  if (focusMode) {
    return (
      <div className="focus-shell">
        <div className="focus-topbar">
          <div>
            <div className="muted-text" style={{ fontSize: '0.78rem' }}>
              Focus Mode {currentIndex >= 0 ? `· ${currentIndex + 1} / ${orderedPeople.length}` : ''}
            </div>
            <h1 className="person-name-heading" dir="auto">
              {person.name}
            </h1>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => onToggleFocusMode(false)}
            >
              <Minimize2 size={14} />
              <span>Exit Focus Mode</span>
            </button>
          </div>
        </div>

        <div className="surface editor-card">
          <div className="editor-toolbar">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={handleUndo}
                disabled={!canUndo}
                title="Undo (Ctrl+Z)"
              >
                <Undo2 size={14} />
                <span>Undo</span>
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={handleRedo}
                disabled={!canRedo}
                title="Redo (Ctrl+Shift+Z)"
              >
                <Redo2 size={14} />
                <span>Redo</span>
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onOpenInsertPhrase(handleInsertPhraseText)}
              >
                <BookMarked size={14} />
                <span>Phrases</span>
              </button>
            </div>
            <span className="muted-text">
              {saveState === 'saving' ? 'Saving...' : 'Saved'} · {detectedDir.toUpperCase()}
            </span>
          </div>

          {renderEditorBox()}
          {renderLiveStats(true)}

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '0.5rem',
              marginTop: '1rem',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', gap: '0.4rem' }}>
              <button
                type="button"
                className="btn btn-sm"
                disabled={!prevPerson}
                onClick={() => prevPerson && navigateToPerson(prevPerson.id)}
              >
                <ChevronLeft size={15} />
                <span>Prev</span>
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={!nextPerson}
                onClick={() => nextPerson && navigateToPerson(nextPerson.id)}
              >
                <span>Next</span>
                <ChevronRight size={15} />
              </button>
            </div>

            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <button type="button" className="btn" onClick={() => void handleCopyMessage()}>
                <Copy size={15} />
                <span>Copy Message</span>
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void handleCopyAndNext()}
              >
                <span>Copy &amp; Next</span>
                <ArrowRight size={15} />
              </button>
            </div>
          </div>
        </div>

        {/* Modals needed inside Focus Mode too */}
        <ConfirmModal
          open={copyNextPromptOpen}
          title="Message Copied"
          message={`Mark "${person.name}" as Completed${
            nextPerson ? ` and open ${nextPerson.name}` : ''
          }?`}
          confirmLabel={nextPerson ? 'Mark Completed & Next' : 'Mark Completed'}
          secondaryLabel={nextPerson ? 'Keep Draft & Next' : 'Keep Draft'}
          cancelLabel="Stay Here"
          onConfirm={() => moveAfterCopyAndNext(true)}
          onSecondary={() => moveAfterCopyAndNext(false)}
          onCancel={() => setCopyNextPromptOpen(false)}
        />

        {manualCopyText !== null && (
          <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => setManualCopyText(null)}>
            <div className="modal-card" onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <h2 className="modal-title">Copy Message Manually</h2>
                <button type="button" className="btn btn-ghost btn-icon-sm" onClick={() => setManualCopyText(null)}>
                  <X size={16} />
                </button>
              </div>
              <p className="muted-text" style={{ marginTop: 0 }}>
                Clipboard permission was denied. Press Ctrl+C / Cmd+C below:
              </p>
              <textarea
                className="textarea bidi-plaintext"
                dir="auto"
                rows={6}
                readOnly
                value={manualCopyText}
                onFocus={(e) => e.currentTarget.select()}
                autoFocus
              />
              <div className="modal-footer">
                <button type="button" className="btn btn-primary" onClick={() => setManualCopyText(null)}>
                  Done
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // STANDARD WORKSPACE
  return (
    <div>
      {/* Top Navigation */}
      <nav className="workspace-nav" aria-label="Person Navigation">
        <div className="workspace-nav-group">
          <button
            type="button"
            className="btn"
            onClick={() => {
              flushChanges(true);
              onBackToDashboard();
            }}
          >
            <ArrowLeft size={15} />
            <span>Dashboard</span>
          </button>

          <button
            type="button"
            className="btn btn-icon"
            disabled={!prevPerson}
            onClick={() => prevPerson && navigateToPerson(prevPerson.id)}
            title={prevPerson ? `Previous: ${prevPerson.name}` : 'No previous person'}
            aria-label="Previous person"
          >
            <ChevronLeft size={17} />
          </button>

          <span className="position-pill" title="Position in current filtered & sorted list">
            {currentIndex >= 0 ? `${currentIndex + 1} / ${orderedPeople.length}` : `— / ${orderedPeople.length}`}
          </span>

          <button
            type="button"
            className="btn btn-icon"
            disabled={!nextPerson}
            onClick={() => nextPerson && navigateToPerson(nextPerson.id)}
            title={nextPerson ? `Next: ${nextPerson.name}` : 'No next person'}
            aria-label="Next person"
          >
            <ChevronRight size={17} />
          </button>

          <button
            type="button"
            className="btn"
            disabled={allPeople.length <= 1}
            onClick={() => {
              flushChanges(true);
              onRandomPerson(person.id);
            }}
            title="Jump to a random person"
          >
            <Shuffle size={15} />
            <span>Random</span>
          </button>
        </div>

        <div className="workspace-nav-group">
          <button
            type="button"
            className="btn"
            onClick={() => onToggleFocusMode(true)}
            title="Distraction-free Focus Mode"
          >
            <Maximize2 size={15} />
            <span>Focus Mode</span>
          </button>

          <div className="desktop-copy-actions">
            <button
              type="button"
              className="btn"
              onClick={() => void handleCopyMessage()}
              title="Copy message (Ctrl+Enter)"
            >
              <Copy size={15} />
              <span>Copy Message</span>
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void handleCopyAndNext()}
            >
              <span>Copy &amp; Next</span>
              <ArrowRight size={15} />
            </button>
          </div>
        </div>
      </nav>

      {/* Person Information Card */}
      <section className="surface person-header-card" aria-label="Person Information">
        <div className="person-title-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flex: '1 1 240px', minWidth: 0 }}>
            {editingName ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', flex: 1 }}>
                <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                  <input
                    type="text"
                    className="input bidi-plaintext"
                    dir="auto"
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleSaveName();
                      else if (e.key === 'Escape') {
                        setNameInput(person.name);
                        setEditingName(false);
                      }
                    }}
                    autoFocus
                    aria-label="Edit person name"
                  />
                  <button
                    type="button"
                    className="btn btn-primary btn-icon-sm"
                    onClick={handleSaveName}
                    aria-label="Save name"
                  >
                    <Check size={14} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-icon-sm"
                    onClick={() => {
                      setNameInput(person.name);
                      setEditingName(false);
                    }}
                    aria-label="Cancel name edit"
                  >
                    <X size={14} />
                  </button>
                </div>
                {similarOnRename.length > 0 && (
                  <span className="muted-text">
                    Note: similar to {similarOnRename.map((m) => m.person.name).join(', ')}
                  </span>
                )}
              </div>
            ) : (
              <>
                <h1 className="person-name-heading" dir="auto">
                  {person.name}
                </h1>
                <button
                  type="button"
                  className="btn btn-ghost btn-icon-sm"
                  onClick={() => {
                    setNameInput(person.name);
                    setEditingName(true);
                  }}
                  title="Edit name"
                  aria-label="Edit person name"
                >
                  <Pencil size={14} />
                </button>
              </>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <div className="status-segmented" role="group" aria-label="Message status">
              <button
                type="button"
                className={person.status === 'not_started' ? 'active' : ''}
                onClick={() => handleStatusChange('not_started')}
              >
                Not Started
              </button>
              <button
                type="button"
                className={person.status === 'draft' ? 'active' : ''}
                onClick={() => handleStatusChange('draft')}
              >
                Draft
              </button>
              <button
                type="button"
                className={person.status === 'completed' ? 'active' : ''}
                onClick={() => handleStatusChange('completed')}
              >
                Completed
              </button>
            </div>

            <button
              type="button"
              className={`btn btn-icon ${person.pinned ? 'btn-primary' : ''}`}
              onClick={() => onUpdatePerson(person.id, { pinned: !person.pinned })}
              title={person.pinned ? 'Unpin from top' : 'Pin to top'}
              aria-pressed={person.pinned}
              aria-label="Toggle pin to top"
            >
              <Pin size={16} fill={person.pinned ? 'currentColor' : 'none'} />
            </button>

            <button
              type="button"
              className={`btn btn-icon ${person.favorite ? 'btn-primary' : ''}`}
              onClick={() => onUpdatePerson(person.id, { favorite: !person.favorite })}
              title={person.favorite ? 'Remove favorite' : 'Mark favorite'}
              aria-pressed={person.favorite}
              aria-label="Toggle favorite"
            >
              <Star size={16} fill={person.favorite ? 'currentColor' : 'none'} />
            </button>

            <button
              type="button"
              className="btn btn-icon"
              onClick={() => {
                flushChanges(false);
                exportIndividualTxt({ ...person, message: draftMessage });
                onNotify('success', `Downloaded ${person.name}.txt`);
              }}
              title="Download message as .txt"
              aria-label="Download message as TXT"
            >
              <Download size={15} />
            </button>

            <button
              type="button"
              className="btn btn-icon"
              onClick={() => setConfirmDeleteOpen(true)}
              title="Delete person"
              aria-label="Delete person"
            >
              <Trash2 size={15} />
            </button>
          </div>
        </div>

        {/* Category, Tags, Last Saved */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.65rem',
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem' }}>
            <select
              className="select"
              style={{ width: 'auto', minHeight: '32px', fontSize: '0.84rem', padding: '0.2rem 1.7rem 0.2rem 0.6rem' }}
              value={person.categoryId ?? ''}
              onChange={(e) =>
                onUpdatePerson(person.id, {
                  categoryId: e.target.value ? e.target.value : null,
                })
              }
              aria-label="Category"
            >
              <option value="">Uncategorized</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>

            {person.tags.map((tag) => (
              <span key={tag} className="tag-pill">
                <span>#{tag}</span>
                <button
                  type="button"
                  onClick={() => handleRemoveTag(tag)}
                  aria-label={`Remove tag ${tag}`}
                  style={{ display: 'inline-flex', color: 'var(--text-muted)' }}
                >
                  <X size={12} />
                </button>
              </span>
            ))}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleAddTag(tagInput);
              }}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}
            >
              <input
                type="text"
                list="existing-tags-datalist"
                className="input"
                dir="auto"
                style={{ width: '130px', minHeight: '30px', padding: '0.2rem 0.5rem', fontSize: '0.82rem' }}
                placeholder="Add tag..."
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                aria-label="Add tag"
              />
              <datalist id="existing-tags-datalist">
                {allTags
                  .filter((t) => !person.tags.includes(t))
                  .map((t) => (
                    <option key={t} value={t} />
                  ))}
              </datalist>
              {tagInput.trim() && (
                <button type="submit" className="btn btn-sm" aria-label="Confirm add tag">
                  <Plus size={13} />
                </button>
              )}
            </form>
          </div>

          <span className="muted-text" style={{ fontSize: '0.8rem' }}>
            {saveState === 'saving'
              ? 'Saving...'
              : `Saved · ${formatDateTime(lastSavedAt)}`}
          </span>
        </div>
      </section>

      {/* Main Workspace Grid */}
      <div className="workspace-grid">
        {/* Left: Message Editor & WhatsApp Preview */}
        <section className="surface editor-card" aria-label="Message Editor">
          <div className="editor-toolbar">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
              <div className="status-segmented" role="tablist" aria-label="Editor view mode">
                <button
                  type="button"
                  role="tab"
                  aria-selected={editorTab === 'write'}
                  className={editorTab === 'write' ? 'active' : ''}
                  onClick={() => setEditorTab('write')}
                >
                  Write
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={editorTab === 'preview'}
                  className={editorTab === 'preview' ? 'active' : ''}
                  onClick={() => setEditorTab('preview')}
                >
                  WhatsApp Preview
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={editorTab === 'split'}
                  className={editorTab === 'split' ? 'active' : ''}
                  onClick={() => setEditorTab('split')}
                >
                  Split
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={handleUndo}
                disabled={!canUndo}
                title="Undo (Ctrl+Z)"
              >
                <Undo2 size={14} />
                <span>Undo</span>
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={handleRedo}
                disabled={!canRedo}
                title="Redo (Ctrl+Shift+Z)"
              >
                <Redo2 size={14} />
                <span>Redo</span>
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onOpenInsertPhrase(handleInsertPhraseText)}
                title="Insert saved phrase at cursor"
              >
                <BookMarked size={14} />
                <span>Insert Phrase</span>
              </button>
              <span className="tag-pill" title="Detected primary direction">
                {detectedDir === 'rtl' ? 'RTL' : 'LTR'}
              </span>
            </div>
          </div>

          {editorTab === 'write' && renderEditorBox()}
          {editorTab === 'preview' && renderWhatsAppPreview()}
          {editorTab === 'split' && (
            <div className="split-editor-grid">
              {renderEditorBox()}
              {renderWhatsAppPreview()}
            </div>
          )}

          {renderLiveStats(false)}
        </section>

        {/* Right: Private Notes & Message History */}
        <aside className="side-stack">
          {/* Private Notes */}
          <section className="surface panel-card" aria-label="Private Notes">
            <h2 className="panel-title">
              <span>Private Notes</span>
              <span className="muted-text" style={{ fontWeight: 400, fontSize: '0.75rem' }}>
                Never copied or exported
              </span>
            </h2>
            <textarea
              className="textarea notes-textarea bidi-plaintext"
              dir="auto"
              placeholder="Private reminders (e.g., Mention our trip to Alexandria, our inside joke...)"
              value={draftNotes}
              onChange={handleNotesChange}
              onBlur={() => flushChanges(false)}
              aria-label="Private notes"
            />
          </section>

          {/* Message History */}
          <section className="surface panel-card" aria-label="Message History">
            <div className="panel-title">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                <History size={15} />
                <span>Message History ({sortedHistory.length})</span>
              </span>
              <button
                type="button"
                className="btn btn-sm"
                disabled={!hasMeaningfulText(draftMessage)}
                onClick={() => {
                  flushChanges(false);
                  onRecordHistory(person.id, draftMessage, 'manual');
                  lastSnapshotMetaRef.current = {
                    personId: person.id,
                    text: draftMessage,
                    time: Date.now(),
                  };
                  onNotify('success', 'Saved snapshot to history.');
                }}
                title="Save current version as a snapshot now"
              >
                Save Snapshot
              </button>
            </div>

            {sortedHistory.length === 0 ? (
              <p className="muted-text" style={{ margin: 0 }}>
                Previous versions are saved automatically as you edit.
              </p>
            ) : (
              <div className="history-list">
                {sortedHistory.map((entry) => (
                  <div key={entry.id} className="history-item">
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '0.4rem',
                        fontSize: '0.76rem',
                        color: 'var(--text-muted)',
                      }}
                    >
                      <span>{formatDateTime(entry.timestamp)}</span>
                      <span>
                        {entry.reason === 'before_restore'
                          ? 'Before restore'
                          : entry.reason === 'manual'
                            ? 'Snapshot'
                            : 'Auto'}
                      </span>
                    </div>
                    <div className="history-snippet bidi-plaintext" dir="auto">
                      {entry.message || '(Empty message)'}
                    </div>
                    <div style={{ display: 'flex', gap: '0.35rem', marginTop: '0.15rem' }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => setViewingHistoryEntry(entry)}
                      >
                        <Eye size={13} />
                        <span>View</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => setRestoreConfirmEntry(entry)}
                      >
                        <RotateCcw size={13} />
                        <span>Restore</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </aside>
      </div>

      {/* Sticky Mobile Copy Bar */}
      <div className="mobile-copy-bar">
        <button
          type="button"
          className="btn"
          style={{ flex: 1 }}
          onClick={() => void handleCopyMessage()}
        >
          <Copy size={15} />
          <span>Copy</span>
        </button>
        <button
          type="button"
          className="btn btn-primary"
          style={{ flex: 1.4 }}
          onClick={() => void handleCopyAndNext()}
        >
          <span>Copy &amp; Next</span>
          <ArrowRight size={15} />
        </button>
      </div>

      {/* View History Modal */}
      {viewingHistoryEntry && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setViewingHistoryEntry(null)}
        >
          <div className="modal-card wide" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title">
                Version from {formatDateTime(viewingHistoryEntry.timestamp)}
              </h2>
              <button
                type="button"
                className="btn btn-ghost btn-icon-sm"
                onClick={() => setViewingHistoryEntry(null)}
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>
            <div
              className="bidi-plaintext"
              dir="auto"
              style={{
                padding: '0.85rem',
                border: '1px solid var(--border-subtle)',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-page)',
                whiteSpace: 'pre-wrap',
                maxHeight: '50vh',
                overflowY: 'auto',
              }}
            >
              {viewingHistoryEntry.message || '(Empty message)'}
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn"
                onClick={() => setViewingHistoryEntry(null)}
              >
                Close
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setRestoreConfirmEntry(viewingHistoryEntry)}
              >
                <RotateCcw size={14} />
                <span>Restore This Version</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Restore Confirmation */}
      <ConfirmModal
        open={restoreConfirmEntry !== null}
        title="Restore Previous Version"
        message={
          restoreConfirmEntry
            ? `Restore the version from ${formatDateTime(
                restoreConfirmEntry.timestamp
              )}? Your current message will be preserved in Message History before restoring.`
            : ''
        }
        confirmLabel="Restore Version"
        onCancel={() => setRestoreConfirmEntry(null)}
        onConfirm={() => {
          if (restoreConfirmEntry) handleRestoreVersion(restoreConfirmEntry);
        }}
      />

      {/* Delete Person Confirmation */}
      <ConfirmModal
        open={confirmDeleteOpen}
        title="Delete Person"
        message={`Are you sure you want to delete "${person.name}"? Their message, private notes, and editing history will be permanently removed.`}
        confirmLabel="Delete Permanently"
        danger
        onCancel={() => setConfirmDeleteOpen(false)}
        onConfirm={() => {
          setConfirmDeleteOpen(false);
          onDeletePerson(person.id);
        }}
      />

      {/* Copy & Next Completion Confirmation */}
      <ConfirmModal
        open={copyNextPromptOpen}
        title="Message Copied"
        message={`Mark "${person.name}" as Completed${
          nextPerson ? ` and open ${nextPerson.name}` : ''
        }?`}
        confirmLabel={nextPerson ? 'Mark Completed & Next' : 'Mark Completed'}
        secondaryLabel={nextPerson ? 'Keep Draft & Next' : 'Keep Draft'}
        cancelLabel="Stay Here"
        onConfirm={() => moveAfterCopyAndNext(true)}
        onSecondary={() => moveAfterCopyAndNext(false)}
        onCancel={() => setCopyNextPromptOpen(false)}
      />

      {/* Manual Copy Fallback Modal */}
      {manualCopyText !== null && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setManualCopyText(null)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title">Copy Message Manually</h2>
              <button
                type="button"
                className="btn btn-ghost btn-icon-sm"
                onClick={() => setManualCopyText(null)}
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>
            <p className="muted-text" style={{ marginTop: 0 }}>
              Automatic clipboard access was blocked. Press Ctrl+C / Cmd+C below:
            </p>
            <textarea
              className="textarea bidi-plaintext"
              dir="auto"
              rows={6}
              readOnly
              value={manualCopyText}
              onFocus={(e) => e.currentTarget.select()}
              autoFocus
            />
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setManualCopyText(null)}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
