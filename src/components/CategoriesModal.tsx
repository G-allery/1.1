import React, { useEffect, useState } from 'react';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import type { Category, Person } from '../types';

interface CategoriesModalProps {
  open: boolean;
  categories: Category[];
  people: Person[];
  onClose: () => void;
  onCreateCategory: (name: string) => void;
  onRenameCategory: (id: string, name: string) => void;
  onDeleteCategory: (id: string) => void;
}

export const CategoriesModal: React.FC<CategoriesModalProps> = ({
  open,
  categories,
  people,
  onClose,
  onCreateCategory,
  onRenameCategory,
  onDeleteCategory,
}) => {
  const [newName, setNewName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const countForCategory = (catId: string) =>
    people.filter((p) => p.categoryId === catId).length;

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    if (categories.some((c) => c.name.trim().toLowerCase() === trimmed.toLowerCase())) {
      setError('A category with that name already exists.');
      return;
    }
    setError('');
    onCreateCategory(trimmed);
    setNewName('');
  };

  const handleSaveRename = (id: string) => {
    const trimmed = editingName.trim();
    if (!trimmed) return;
    if (
      categories.some(
        (c) => c.id !== id && c.name.trim().toLowerCase() === trimmed.toLowerCase()
      )
    ) {
      setError('Another category already has that name.');
      return;
    }
    setError('');
    onRenameCategory(id, trimmed);
    setEditingId(null);
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="categories-modal-title"
      onClick={onClose}
    >
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 id="categories-modal-title" className="modal-title">
            Manage Categories
          </h2>
          <button
            type="button"
            className="btn btn-ghost btn-icon-sm"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleCreate} style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.85rem' }}>
          <input
            type="text"
            className="input"
            dir="auto"
            placeholder="New category name..."
            value={newName}
            onChange={(e) => {
              setNewName(e.target.value);
              setError('');
            }}
          />
          <button type="submit" className="btn btn-primary" disabled={!newName.trim()}>
            <Plus size={15} />
            <span>Add</span>
          </button>
        </form>

        {error && (
          <div className="error-box" style={{ marginBottom: '0.75rem' }}>
            {error}
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
          {categories.length === 0 ? (
            <div className="empty-state" style={{ padding: '1.5rem' }}>
              No categories yet. Add one above.
            </div>
          ) : (
            categories.map((cat) => {
              const count = countForCategory(cat.id);
              const isEditing = editingId === cat.id;
              const isConfirmingDelete = confirmDeleteId === cat.id;

              return (
                <div
                  key={cat.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.5rem',
                    padding: '0.55rem 0.7rem',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--bg-page)',
                  }}
                >
                  {isEditing ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flex: 1 }}>
                      <input
                        type="text"
                        className="input"
                        dir="auto"
                        value={editingName}
                        onChange={(e) => setEditingName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleSaveRename(cat.id);
                          } else if (e.key === 'Escape') {
                            setEditingId(null);
                          }
                        }}
                        autoFocus
                      />
                      <button
                        type="button"
                        className="btn btn-primary btn-icon-sm"
                        onClick={() => handleSaveRename(cat.id)}
                        aria-label="Save name"
                      >
                        <Check size={14} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-icon-sm"
                        onClick={() => setEditingId(null)}
                        aria-label="Cancel rename"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  ) : isConfirmingDelete ? (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '0.5rem',
                        flex: 1,
                        flexWrap: 'wrap',
                      }}
                    >
                      <span style={{ fontSize: '0.84rem' }}>
                        Delete "{cat.name}"? ({count} {count === 1 ? 'person' : 'people'} will become Uncategorized)
                      </span>
                      <div style={{ display: 'flex', gap: '0.35rem' }}>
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
                            onDeleteCategory(cat.id);
                            setConfirmDeleteId(null);
                          }}
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0 }}>
                        <span style={{ fontWeight: 500 }} dir="auto">
                          {cat.name}
                        </span>
                        <span className="muted-text">({count})</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon-sm"
                          onClick={() => {
                            setEditingId(cat.id);
                            setEditingName(cat.name);
                            setConfirmDeleteId(null);
                          }}
                          title="Rename category"
                          aria-label={`Rename ${cat.name}`}
                        >
                          <Pencil size={14} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon-sm"
                          onClick={() => {
                            setConfirmDeleteId(cat.id);
                            setEditingId(null);
                          }}
                          title="Delete category"
                          aria-label={`Delete ${cat.name}`}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              );
            })
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
