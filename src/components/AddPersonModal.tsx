import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import type { Category, Person } from '../types';
import { parseBulkPeopleNames } from '../utils/peopleQuery';
import { findSimilarPeople } from '../utils/textStats';

export type AddPersonMode = 'single' | 'bulk';

interface AddPersonModalProps {
  open: boolean;
  initialMode?: AddPersonMode;
  people: Person[];
  categories: Category[];
  onClose: () => void;
  onAdd: (input: { name: string; categoryId: string | null; openAfter: boolean }) => void;
  onBulkAdd: (input: {
    names: string[];
    categoryId: string | null;
    tags: string[];
    skippedDuplicates: number;
  }) => void;
  onOpenExisting: (personId: string) => void;
}

export const AddPersonModal: React.FC<AddPersonModalProps> = ({
  open,
  initialMode = 'single',
  people,
  categories,
  onClose,
  onAdd,
  onBulkAdd,
  onOpenExisting,
}) => {
  const [mode, setMode] = useState<AddPersonMode>(initialMode);
  const [name, setName] = useState('');
  const [bulkText, setBulkText] = useState('');
  const [splitCommas, setSplitCommas] = useState(false);
  const [skipExistingExact, setSkipExistingExact] = useState(true);
  const [categoryId, setCategoryId] = useState<string>('');
  const [tagsText, setTagsText] = useState('');

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const similarMatches = useMemo(() => findSimilarPeople(name, people), [name, people]);

  const bulkParsed = useMemo(
    () =>
      parseBulkPeopleNames(bulkText, people, {
        splitCommas,
        skipExistingExact,
      }),
    [bulkText, people, splitCommas, skipExistingExact]
  );

  if (!open) return null;

  const trimmed = name.trim();
  const hasExactMatch = similarMatches.some((m) => m.exact);

  const handleSingleSubmit = (e: React.FormEvent, openAfter = true) => {
    e.preventDefault();
    if (!trimmed) return;
    onAdd({
      name: trimmed,
      categoryId: categoryId || null,
      openAfter,
    });
    onClose();
  };

  const handleBulkSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (bulkParsed.namesToAdd.length === 0) return;
    const tags = Array.from(
      new Set(
        tagsText
          .split(/[,،]+/)
          .map((t) => t.trim())
          .filter(Boolean)
      )
    );
    onBulkAdd({
      names: bulkParsed.namesToAdd,
      categoryId: categoryId || null,
      tags,
      skippedDuplicates:
        bulkParsed.skippedExactNames.length + bulkParsed.inBatchDuplicatesCount,
    });
    onClose();
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-person-title"
      onClick={onClose}
    >
      <div
        className={`modal-card ${mode === 'bulk' ? 'wide' : ''}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            <h2 id="add-person-title" className="modal-title">
              {mode === 'single' ? 'Add Person' : 'Bulk Add People'}
            </h2>
            <div className="status-segmented" role="tablist" aria-label="Add mode">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'single'}
                className={mode === 'single' ? 'active' : ''}
                onClick={() => setMode('single')}
              >
                Single
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'bulk'}
                className={mode === 'bulk' ? 'active' : ''}
                onClick={() => setMode('bulk')}
              >
                Bulk Add
              </button>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon-sm"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>

        {mode === 'single' ? (
          <form onSubmit={(e) => handleSingleSubmit(e, true)}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              <div>
                <label
                  htmlFor="new-person-name"
                  style={{
                    display: 'block',
                    fontSize: '0.84rem',
                    fontWeight: 500,
                    marginBottom: '0.35rem',
                  }}
                >
                  Name
                </label>
                <input
                  id="new-person-name"
                  type="text"
                  className="input bidi-plaintext"
                  dir="auto"
                  placeholder="e.g. Omar, سارة..."
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoFocus
                  required
                />
              </div>

              {similarMatches.length > 0 && (
                <div className="warning-box" role="alert">
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.4rem',
                      fontWeight: 600,
                      marginBottom: '0.35rem',
                    }}
                  >
                    <AlertTriangle size={15} />
                    <span>
                      {hasExactMatch
                        ? 'A person with this exact name already exists:'
                        : 'Similar name(s) already in your list:'}
                    </span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                    {similarMatches.slice(0, 4).map(({ person, exact }) => (
                      <div
                        key={person.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '0.5rem',
                        }}
                      >
                        <span dir="auto">
                          {person.name} {exact ? '(exact match)' : '(similar)'}
                        </span>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => {
                            onOpenExisting(person.id);
                            onClose();
                          }}
                        >
                          Open
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label
                  htmlFor="new-person-category"
                  style={{
                    display: 'block',
                    fontSize: '0.84rem',
                    fontWeight: 500,
                    marginBottom: '0.35rem',
                  }}
                >
                  Category <span className="muted-text">(optional)</span>
                </label>
                <select
                  id="new-person-category"
                  className="select"
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                >
                  <option value="">Uncategorized</option>
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="modal-footer">
              <button type="button" className="btn" onClick={onClose}>
                Cancel
              </button>
              <button
                type="button"
                className="btn"
                disabled={!trimmed}
                onClick={(e) => handleSingleSubmit(e, false)}
              >
                Add to List
              </button>
              <button type="submit" className="btn btn-primary" disabled={!trimmed}>
                {similarMatches.length > 0 ? 'Add Anyway & Open' : 'Add & Open Page'}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleBulkSubmit}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              <div>
                <label
                  htmlFor="bulk-people-names"
                  style={{
                    display: 'block',
                    fontSize: '0.84rem',
                    fontWeight: 500,
                    marginBottom: '0.35rem',
                  }}
                >
                  Names <span className="muted-text">(one per line)</span>
                </label>
                <textarea
                  id="bulk-people-names"
                  className="textarea bidi-plaintext"
                  dir="auto"
                  rows={7}
                  placeholder={'Omar\nسارة\nKarim\nيوسف'}
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                  autoFocus
                />
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', fontSize: '0.85rem' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    className="checkbox"
                    checked={splitCommas}
                    onChange={(e) => setSplitCommas(e.target.checked)}
                  />
                  <span>Also split on commas (, / ،)</span>
                </label>

                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    className="checkbox"
                    checked={skipExistingExact}
                    onChange={(e) => setSkipExistingExact(e.target.checked)}
                  />
                  <span>Skip existing exact matches</span>
                </label>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                  gap: '0.75rem',
                }}
              >
                <div>
                  <label
                    htmlFor="bulk-person-category"
                    style={{
                      display: 'block',
                      fontSize: '0.84rem',
                      fontWeight: 500,
                      marginBottom: '0.35rem',
                    }}
                  >
                    Category for all <span className="muted-text">(optional)</span>
                  </label>
                  <select
                    id="bulk-person-category"
                    className="select"
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                  >
                    <option value="">Uncategorized</option>
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="bulk-person-tags"
                    style={{
                      display: 'block',
                      fontSize: '0.84rem',
                      fontWeight: 500,
                      marginBottom: '0.35rem',
                    }}
                  >
                    Tags for all <span className="muted-text">(comma-separated)</span>
                  </label>
                  <input
                    id="bulk-person-tags"
                    type="text"
                    className="input bidi-plaintext"
                    dir="auto"
                    placeholder="e.g. School, Important"
                    value={tagsText}
                    onChange={(e) => setTagsText(e.target.value)}
                  />
                </div>
              </div>

              {bulkText.trim().length > 0 && (
                <div className="warning-box">
                  <div style={{ fontWeight: 600 }}>
                    Ready to add {bulkParsed.namesToAdd.length}{' '}
                    {bulkParsed.namesToAdd.length === 1 ? 'person' : 'people'}
                    {bulkParsed.inBatchDuplicatesCount > 0 &&
                      ` · ${bulkParsed.inBatchDuplicatesCount} duplicate(s) in list ignored`}
                    {bulkParsed.skippedExactNames.length > 0 &&
                      ` · ${bulkParsed.skippedExactNames.length} already exist (skipped)`}
                  </div>

                  {bulkParsed.similarMatches.length > 0 && (
                    <div className="muted-text" style={{ marginTop: '0.35rem' }}>
                      Matches in existing list:{' '}
                      {bulkParsed.similarMatches
                        .slice(0, 5)
                        .map(
                          (m) =>
                            `${m.inputName} (${m.exact ? 'exact' : `similar to ${m.existingName}`})`
                        )
                        .join(', ')}
                      {bulkParsed.similarMatches.length > 5 &&
                        ` +${bulkParsed.similarMatches.length - 5} more`}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="modal-footer">
              <button type="button" className="btn" onClick={onClose}>
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={bulkParsed.namesToAdd.length === 0}
              >
                Add {bulkParsed.namesToAdd.length}{' '}
                {bulkParsed.namesToAdd.length === 1 ? 'Person' : 'People'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
