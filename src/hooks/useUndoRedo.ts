import { useCallback, useRef, useState } from 'react';

export interface UndoSnapshot {
  text: string;
  selectionStart: number;
  selectionEnd: number;
}

interface PersonUndoStack {
  past: UndoSnapshot[];
  present: UndoSnapshot;
  future: UndoSnapshot[];
  lastPushAt: number;
}

const MAX_UNDO_STEPS = 100;
const COALESCE_WINDOW_MS = 450;

export type UndoStackMap = Map<string, PersonUndoStack>;

export function useUndoRedo(
  personId: string,
  currentText: string,
  externalStacksRef?: React.MutableRefObject<UndoStackMap>
) {
  const internalStacksRef = useRef<UndoStackMap>(new Map());
  const stacksRef = externalStacksRef ?? internalStacksRef;
  const [, setVersion] = useState(0);

  const ensureStack = useCallback((id: string, text: string): PersonUndoStack => {
    let stack = stacksRef.current.get(id);
    if (!stack) {
      stack = {
        past: [],
        present: { text, selectionStart: text.length, selectionEnd: text.length },
        future: [],
        lastPushAt: 0,
      };
      stacksRef.current.set(id, stack);
    }
    return stack;
  }, []);

  const stack = ensureStack(personId, currentText);

  const recordChange = useCallback(
    (
      id: string,
      nextText: string,
      selectionStart: number,
      selectionEnd: number,
      options?: { immediate?: boolean }
    ) => {
      const s = ensureStack(id, nextText);
      if (s.present.text === nextText) {
        s.present = { text: nextText, selectionStart, selectionEnd };
        return;
      }

      const now = Date.now();
      const lengthDelta = Math.abs(nextText.length - s.present.text.length);
      const shouldCoalesce =
        !options?.immediate &&
        s.past.length > 0 &&
        now - s.lastPushAt < COALESCE_WINDOW_MS &&
        lengthDelta <= 2 &&
        !nextText.endsWith('\n');

      if (shouldCoalesce) {
        s.present = { text: nextText, selectionStart, selectionEnd };
        s.future = [];
        s.lastPushAt = now;
      } else {
        s.past = [...s.past.slice(-(MAX_UNDO_STEPS - 1)), s.present];
        s.present = { text: nextText, selectionStart, selectionEnd };
        s.future = [];
        s.lastPushAt = now;
      }
      setVersion((v) => v + 1);
    },
    [ensureStack]
  );

  const syncExternal = useCallback(
    (id: string, text: string) => {
      const s = stacksRef.current.get(id);
      if (!s) {
        ensureStack(id, text);
        setVersion((v) => v + 1);
        return;
      }
      if (s.present.text !== text) {
        s.past = [...s.past.slice(-(MAX_UNDO_STEPS - 1)), s.present];
        s.present = { text, selectionStart: text.length, selectionEnd: text.length };
        s.future = [];
        s.lastPushAt = Date.now();
        setVersion((v) => v + 1);
      }
    },
    [ensureStack]
  );

  const undo = useCallback(
    (id: string): UndoSnapshot | null => {
      const s = stacksRef.current.get(id);
      if (!s || s.past.length === 0) return null;
      const previous = s.past[s.past.length - 1];
      s.past = s.past.slice(0, -1);
      s.future = [s.present, ...s.future.slice(0, MAX_UNDO_STEPS - 1)];
      s.present = previous;
      s.lastPushAt = 0;
      setVersion((v) => v + 1);
      return previous;
    },
    []
  );

  const redo = useCallback(
    (id: string): UndoSnapshot | null => {
      const s = stacksRef.current.get(id);
      if (!s || s.future.length === 0) return null;
      const next = s.future[0];
      s.future = s.future.slice(1);
      s.past = [...s.past.slice(-(MAX_UNDO_STEPS - 1)), s.present];
      s.present = next;
      s.lastPushAt = 0;
      setVersion((v) => v + 1);
      return next;
    },
    []
  );

  return {
    canUndo: stack.past.length > 0,
    canRedo: stack.future.length > 0,
    recordChange,
    syncExternal,
    undo,
    redo,
  };
}
