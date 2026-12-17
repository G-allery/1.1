import React, { useEffect, useMemo, useState } from 'react';
import { CornerDownLeft, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import type { SavedPhrase } from '../types';

interface SavedPhrasesModalProps {
  open: boolean;
  phrases: SavedPhrase[];
  onClose: () => void;
  onAddPhrase: (input: { title: string; text: string }) => void;
  onUpdatePhrase: (id: string, input: { title: string; text: string }) => void;
  onDeletePhrase: (id: string) => void;
  onInsertPhrase?: (text: string) => void;
}

export const SavedPhrasesModal: React.FC<SavedPhrasesModalProps> = ({
  open,
  phrases,
  onClose,
  onAddPhrase,
  onUpdatePhrase,
  onDeletePhrase,
  onInsertPhrase,
}) => {
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = [...phrases].sort((a, b) => b.updatedAt - a.updatedAt);
    if (!q) return list;
    return list.filter(
      (p) => p.title.toLowerCase().includes(q) || p.text.toLowerCase().includes(q)
    );
  }, [phrases, search]);

  if (!open) return null;

  const startCreate = () => {
    setEditingId(null);
    setTitle('');
    setText('');
    setShowForm(true);
  };

  const startEdit = (phrase: SavedPhrase) => {
    setEditingId(phrase.id);
    setTitle(phrase.title);
    setText(phrase.text);
    setShowForm(true);
    setConfirmDeleteId(null);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !text.trim()) return;
    if (editingId) {
      onUpdatePhrase(editingId, { title: title.trim(), text });
    } else {
      onAddPhrase({ title: title.trim(), text });
    }
    setShowForm(false);
    setEditingId(null);
    setTitle('');
    setText('');
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="phrases-modal-title"
      onClick={onClose}
    >
      <div className="modal-card wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 id="phrases-modal-title" className="modal-title">
            Saved Phrases
          </h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            {!showForm && (
              <button type="button" className="btn btn-primary btn-sm" onClick={startCreate}>
                <Plus size={14} />
                <span>New Phrase</span>
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost btn-icon-sm"
              onClick={onClose}
              aria-label="Close"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {showForm && (
          <form
            onSubmit={handleSave}
            style={{
              padding: '0.9rem',
              border: '1px solid var(--border-strong)',
              borderRadius: 'var(--radius-md)',
              background: 'var(--bg-page)',
              marginBottom: '1rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.65rem',
            }}
          >
            <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>
              {editingId ? 'Edit Phrase' : 'Add Saved Phrase'}
            </div>
            <div>
              <label
                htmlFor="phrase-title"
                style={{ display: 'block', fontSize: '0.8rem', marginBottom: '0.25rem' }}
              >
                Title
              </label>
              <input
                id="phrase-title"
                type="text"
                className="input bidi-plaintext"
                dir="auto"
                placeholder="e.g. New Year Closing, تهنئة قصيرة..."
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                autoFocus
                required
              />
            </div>
            <div>
              <label
                htmlFor="phrase-text"
                style={{ display: 'block', fontSize: '0.8rem', marginBottom: '0.25rem' }}
              >
                Phrase Text
              </label>
              <textarea
                id="phrase-text"
                className="textarea bidi-plaintext"
                dir="auto"
                rows={3}
                placeholder="Write the reusable greeting or sentence..."
                value={text}
                onChange={(e) => setText(e.target.value)}
                required
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.45rem' }}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setShowForm(false);
                  setEditingId(null);
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                disabled={!title.trim() || !text.trim()}
              >
                {editingId ? 'Save Changes' : 'Save Phrase'}
              </button>
            </div>
          </form>
        )}

        <div className="search-wrap" style={{ marginBottom: '0.85rem' }}>
          <Search size={15} className="search-icon" />
          <input
            type="text"
            className="input search-input"
            dir="auto"
            placeholder="Search saved phrases..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && (
            <button
              type="button"
              className="search-clear"
              onClick={() => setSearch('')}
              aria-label="Clear phrase search"
            >
              <X size={14} />
            </button>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
          {filtered.length === 0 ? (
            <div className="empty-state" style={{ padding: '1.75rem' }}>
              {phrases.length === 0
                ? 'No saved phrases yet. Save greetings, openings, or closings to reuse anytime.'
                : 'No phrases match your search.'}
            </div>
          ) : (
            filtered.map((phrase) => {
              const isConfirming = confirmDeleteId === phrase.id;
              return (
                <div
                  key={phrase.id}
                  style={{
                    padding: '0.75rem 0.85rem',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--bg-page)',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '0.5rem',
                      marginBottom: '0.35rem',
                      flexWrap: 'wrap',
                    }}
                  >
                    <strong style={{ fontSize: '0.92rem' }} dir="auto">
                      {phrase.title}
                    </strong>

                    {isConfirming ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                        <span className="muted-text">Delete?</span>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => {
                            onDeletePhrase(phrase.id);
                            setConfirmDeleteId(null);
                          }}
                        >
                          Delete
                        </button>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                        {onInsertPhrase && (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => {
                              onInsertPhrase(phrase.text);
                              onClose();
                            }}
                          >
                            <CornerDownLeft size={13} />
                            <span>Insert</span>
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon-sm"
                          onClick={() => startEdit(phrase)}
                          title="Edit phrase"
                          aria-label={`Edit ${phrase.title}`}
                        >
                          <Pencil size={14} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon-sm"
                          onClick={() => setConfirmDeleteId(phrase.id)}
                          title="Delete phrase"
                          aria-label={`Delete ${phrase.title}`}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    )}
                  </div>
                  <div
                    className="bidi-plaintext"
                    dir="auto"
                    style={{
                      fontSize: '0.88rem',
                      color: 'var(--text-secondary)',
                      whiteSpace: 'pre-wrap',
                      overflowWrap: 'anywhere',
                    }}
                  >
                    {phrase.text}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
