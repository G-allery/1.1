import React, { useMemo, useState } from 'react';
import {
  FileArchive,
  FileText,
  Plus,
  Search,
  Shuffle,
  Star,
  Tag,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { Category, FilterState, MessageStatus, Person, SortOption } from '../types';
import { exportBulkCombinedTxt, exportBulkZipTxt } from '../utils/backup';
import type { SearchMatchInfo } from '../utils/peopleQuery';
import { computeTextStats, formatShortDate } from '../utils/textStats';
import { ConfirmModal } from './ConfirmModal';

interface DashboardProps {
  people: Person[];
  filteredResults: SearchMatchInfo[];
  categories: Category[];
  allTags: string[];
  filters: FilterState;
  sortBy: SortOption;
  onChangeFilters: (next: FilterState) => void;
  onChangeSort: (sort: SortOption) => void;
  onOpenAddPerson: (mode?: 'single' | 'bulk') => void;
  onOpenPerson: (personId: string) => void;
  onOpenRandomPerson: () => void;
  onToggleFavorite: (personId: string) => void;
  onDeletePeople: (personIds: string[]) => void;
  onBulkSetStatus: (personIds: string[], status: MessageStatus) => void;
  onBulkSetCategory: (personIds: string[], categoryId: string | null) => void;
  onBulkAddTag: (personIds: string[], tag: string) => void;
  onBulkRemoveTag: (personIds: string[], tag: string) => void;
  onBulkSetFavorite: (personIds: string[], favorite: boolean) => void;
  onNotify: (type: 'info' | 'success' | 'error', message: string) => void;
}

const STATUS_LABELS: Record<MessageStatus, string> = {
  not_started: 'Not Started',
  draft: 'Draft',
  completed: 'Completed',
};

function highlightText(text: string, query: string): React.ReactNode {
  const q = query.trim();
  if (!q) return text;
  const lower = text.toLowerCase();
  const qLower = q.toLowerCase();
  const idx = lower.indexOf(qLower);
  if (idx === -1) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="search-highlight">{text.slice(idx, idx + q.length)}</mark>
      {text.slice(idx + q.length)}
    </>
  );
}

export const Dashboard: React.FC<DashboardProps> = ({
  people,
  filteredResults,
  categories,
  allTags,
  filters,
  sortBy,
  onChangeFilters,
  onChangeSort,
  onOpenAddPerson,
  onOpenPerson,
  onOpenRandomPerson,
  onToggleFavorite,
  onDeletePeople,
  onBulkSetStatus,
  onBulkSetCategory,
  onBulkAddTag,
  onBulkRemoveTag,
  onBulkSetFavorite,
  onNotify,
}) => {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [deleteConfirmIds, setDeleteConfirmIds] = useState<string[] | null>(null);
  const [bulkTagInput, setBulkTagInput] = useState('');
  const [showBulkTagModal, setShowBulkTagModal] = useState(false);

  const categoryById = useMemo(() => {
    const map = new Map<string, Category>();
    for (const c of categories) map.set(c.id, c);
    return map;
  }, [categories]);

  const personStatsMap = useMemo(() => {
    const map = new Map<string, { words: number; charsNoWhitespace: number }>();
    for (const p of people) {
      const s = computeTextStats(p.message);
      map.set(p.id, { words: s.words, charsNoWhitespace: s.charsNoWhitespace });
    }
    return map;
  }, [people]);

  const overview = useMemo(() => {
    let completed = 0;
    let draft = 0;
    let notStarted = 0;
    let totalWords = 0;
    let totalCharsNoWs = 0;

    for (const p of people) {
      if (p.status === 'completed') completed++;
      else if (p.status === 'draft') draft++;
      else notStarted++;

      const st = personStatsMap.get(p.id);
      if (st) {
        totalWords += st.words;
        totalCharsNoWs += st.charsNoWhitespace;
      }
    }

    const total = people.length;
    const pct = total === 0 ? 0 : Math.round((completed / total) * 100);

    return {
      total,
      completed,
      draft,
      notStarted,
      pct,
      totalWords,
      totalCharsNoWs,
    };
  }, [people, personStatsMap]);

  const activeSelectedIds = useMemo(() => {
    const existing = new Set(people.map((p) => p.id));
    return Array.from(selectedIds).filter((id) => existing.has(id));
  }, [people, selectedIds]);

  const visibleIds = useMemo(
    () => filteredResults.map((r) => r.person.id),
    [filteredResults]
  );

  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const id of visibleIds) next.delete(id);
        return next;
      });
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const id of visibleIds) next.add(id);
        return next;
      });
    }
  };

  const hasActiveFilters =
    filters.search.trim() !== '' ||
    filters.status !== 'all' ||
    filters.categoryId !== 'all' ||
    filters.favoritesOnly ||
    filters.tag !== 'all';

  const resetFilters = () => {
    onChangeFilters({
      search: '',
      status: 'all',
      categoryId: 'all',
      favoritesOnly: false,
      tag: 'all',
    });
  };

  const selectedPeople = useMemo(
    () => people.filter((p) => activeSelectedIds.includes(p.id)),
    [people, activeSelectedIds]
  );

  const handleBulkExportZip = async () => {
    if (selectedPeople.length === 0) return;
    try {
      const count = await exportBulkZipTxt(selectedPeople);
      onNotify('success', `Exported ${count} message(s) as ZIP.`);
    } catch {
      onNotify('error', 'Failed to export ZIP archive.');
    }
  };

  const handleBulkExportCombined = () => {
    if (selectedPeople.length === 0) return;
    try {
      const count = exportBulkCombinedTxt(selectedPeople);
      onNotify('success', `Exported ${count} message(s) into combined TXT.`);
    } catch {
      onNotify('error', 'Failed to export combined TXT.');
    }
  };

  return (
    <div>
      {/* A. Overview Statistics */}
      <section className="surface stats-section" aria-label="Overview Statistics">
        <div className="stats-header">
          <div>
            <h1 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 600 }}>
              Writing Progress
            </h1>
            <span className="muted-text">
              {overview.completed} of {overview.total} messages completed
            </span>
          </div>
          <div style={{ fontSize: '1.35rem', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
            {overview.pct}%
          </div>
        </div>

        <div
          className="progress-track"
          role="progressbar"
          aria-valuenow={overview.pct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div className="progress-fill" style={{ width: `${overview.pct}%` }} />
        </div>

        <div className="stats-grid">
          <div className="stat-card">
            <div className="stat-value">{overview.total}</div>
            <div className="stat-label">People</div>
          </div>
          <div className="stat-card">
            <div className="stat-value">{overview.completed}</div>
            <div className="stat-label">Completed</div>
          </div>
          <div className="stat-card">
            <div className="stat-value">{overview.draft}</div>
            <div className="stat-label">Drafts</div>
          </div>
          <div className="stat-card">
            <div className="stat-value">{overview.notStarted}</div>
            <div className="stat-label">Not Started</div>
          </div>
          <div className="stat-card">
            <div className="stat-value">{overview.pct}%</div>
            <div className="stat-label">Completion</div>
          </div>
          <div className="stat-card">
            <div className="stat-value">{overview.totalWords.toLocaleString()}</div>
            <div className="stat-label">Total Words</div>
          </div>
          <div className="stat-card">
            <div className="stat-value">{overview.totalCharsNoWs.toLocaleString()}</div>
            <div className="stat-label">Chars (no spaces)</div>
          </div>
        </div>
      </section>

      {/* B & C. Toolbar, Search, Sort, Filters */}
      <section className="dashboard-toolbar" aria-label="People Controls">
        <div className="toolbar-top">
          <div className="search-wrap">
            <Search size={16} className="search-icon" />
            <input
              type="search"
              className="input search-input"
              dir="auto"
              placeholder="Search names, messages, notes, categories, or tags..."
              value={filters.search}
              onChange={(e) => onChangeFilters({ ...filters, search: e.target.value })}
              aria-label="Search people"
            />
            {filters.search && (
              <button
                type="button"
                className="search-clear"
                onClick={() => onChangeFilters({ ...filters, search: '' })}
                aria-label="Clear search"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <button
            type="button"
            className="btn"
            onClick={onOpenRandomPerson}
            disabled={people.length === 0}
            title="Open a random person"
          >
            <Shuffle size={15} />
            <span>Random</span>
          </button>

          <button
            type="button"
            className="btn"
            onClick={() => onOpenAddPerson('bulk')}
            title="Add multiple people at once"
          >
            <Users size={15} />
            <span>Bulk Add</span>
          </button>

          <button type="button" className="btn btn-primary" onClick={() => onOpenAddPerson('single')}>
            <Plus size={16} />
            <span>Add Person</span>
          </button>
        </div>

        <div className="filters-row">
          <select
            className="select filter-select"
            value={sortBy}
            onChange={(e) => onChangeSort(e.target.value as SortOption)}
            aria-label="Sort people"
          >
            <option value="recently_edited">Sort: Recently edited</option>
            <option value="recently_added">Sort: Recently added</option>
            <option value="alpha_asc">Sort: Alphabetical (A–Z)</option>
            <option value="alpha_desc">Sort: Alphabetical (Z–A)</option>
            <option value="completed_first">Sort: Completed first</option>
            <option value="incomplete_first">Sort: Incomplete first</option>
            <option value="favorites_first">Sort: Favorites first</option>
          </select>

          <select
            className="select filter-select"
            value={filters.status}
            onChange={(e) =>
              onChangeFilters({ ...filters, status: e.target.value as FilterState['status'] })
            }
            aria-label="Filter by status"
          >
            <option value="all">Status: All</option>
            <option value="not_started">Not Started</option>
            <option value="draft">Draft</option>
            <option value="completed">Completed</option>
          </select>

          <select
            className="select filter-select"
            value={filters.categoryId}
            onChange={(e) => onChangeFilters({ ...filters, categoryId: e.target.value })}
            aria-label="Filter by category"
          >
            <option value="all">Category: All</option>
            <option value="uncategorized">Uncategorized</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>

          {allTags.length > 0 && (
            <select
              className="select filter-select"
              value={filters.tag}
              onChange={(e) => onChangeFilters({ ...filters, tag: e.target.value })}
              aria-label="Filter by tag"
            >
              <option value="all">Tag: All</option>
              {allTags.map((tag) => (
                <option key={tag} value={tag}>
                  #{tag}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            className={`btn ${filters.favoritesOnly ? 'btn-primary' : ''}`}
            onClick={() =>
              onChangeFilters({ ...filters, favoritesOnly: !filters.favoritesOnly })
            }
            aria-pressed={filters.favoritesOnly}
          >
            <Star size={15} fill={filters.favoritesOnly ? 'currentColor' : 'none'} />
            <span>Favorites</span>
          </button>

          {hasActiveFilters && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={resetFilters}>
              Clear filters
            </button>
          )}
        </div>
      </section>

      {/* Selection Header */}
      {filteredResults.length > 0 && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '0.55rem',
            padding: '0 0.25rem',
            fontSize: '0.82rem',
            color: 'var(--text-muted)',
          }}
        >
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', cursor: 'pointer' }}>
            <input
              type="checkbox"
              className="checkbox"
              checked={allVisibleSelected}
              onChange={toggleSelectAllVisible}
            />
            <span>
              Select all ({filteredResults.length}
              {filteredResults.length !== people.length ? ` of ${people.length}` : ''})
            </span>
          </label>
          {activeSelectedIds.length > 0 && (
            <span>{activeSelectedIds.length} selected</span>
          )}
        </div>
      )}

      {/* People List */}
      {people.length === 0 ? (
        <div className="empty-state">
          <p style={{ margin: '0 0 0.75rem 0', fontWeight: 500, color: 'var(--text-primary)' }}>
            No people added yet
          </p>
          <p className="muted-text" style={{ margin: '0 0 1rem 0' }}>
            Add someone to create their personal 1/1 New Year&apos;s message page.
          </p>
          <button type="button" className="btn btn-primary" onClick={() => onOpenAddPerson('single')}>
            <Plus size={16} />
            <span>Add Your First Person</span>
          </button>
        </div>
      ) : filteredResults.length === 0 ? (
        <div className="empty-state">
          <p style={{ margin: '0 0 0.5rem 0', fontWeight: 500, color: 'var(--text-primary)' }}>
            No matching people found
          </p>
          <p className="muted-text" style={{ margin: '0 0 1rem 0' }}>
            Try adjusting your search or clearing active filters.
          </p>
          <button type="button" className="btn" onClick={resetFilters}>
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="people-list">
          {filteredResults.map(({ person, matchedFields }) => {
            const isSelected = selectedIds.has(person.id);
            const stats = personStatsMap.get(person.id) ?? { words: 0, charsNoWhitespace: 0 };
            const category = person.categoryId ? categoryById.get(person.categoryId) : undefined;
            const lastEdited = person.lastMessageEditedAt ?? person.updatedAt;

            return (
              <article
                key={person.id}
                className={`person-row ${isSelected ? 'selected' : ''}`}
              >
                <div className="person-checkbox-col">
                  <input
                    type="checkbox"
                    className="checkbox"
                    checked={isSelected}
                    onChange={() => toggleSelect(person.id)}
                    aria-label={`Select ${person.name}`}
                  />
                </div>

                <div
                  className="person-row-main"
                  onClick={() => onOpenPerson(person.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onOpenPerson(person.id);
                    }
                  }}
                >
                  <div className="person-row-top">
                    <span className="person-name" dir="auto">
                      {highlightText(person.name, filters.search)}
                    </span>
                    <span className="status-badge" data-status={person.status}>
                      {STATUS_LABELS[person.status]}
                    </span>
                  </div>

                  <div className="person-meta-row">
                    <span>{stats.words} words</span>
                    <span>·</span>
                    <span>{stats.charsNoWhitespace} chars</span>
                    <span>·</span>
                    <span>Edited {formatShortDate(lastEdited)}</span>
                    {category && (
                      <>
                        <span>·</span>
                        <span className="tag-pill">{category.name}</span>
                      </>
                    )}
                    {person.tags.map((tag) => (
                      <span key={tag} className="tag-pill">
                        #{tag}
                      </span>
                    ))}
                    {matchedFields.length > 0 &&
                      matchedFields.some((f) => f !== 'name') && (
                        <span className="muted-text" style={{ fontStyle: 'italic' }}>
                          (matched in {matchedFields.filter((f) => f !== 'name').join(', ')})
                        </span>
                      )}
                  </div>
                </div>

                <div className="person-row-actions">
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon-sm"
                    onClick={() => onToggleFavorite(person.id)}
                    title={person.favorite ? 'Remove from favorites' : 'Add to favorites'}
                    aria-label={
                      person.favorite
                        ? `Unfavorite ${person.name}`
                        : `Favorite ${person.name}`
                    }
                  >
                    <Star
                      size={16}
                      fill={person.favorite ? 'currentColor' : 'none'}
                    />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon-sm"
                    onClick={() => setDeleteConfirmIds([person.id])}
                    title={`Delete ${person.name}`}
                    aria-label={`Delete ${person.name}`}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Bulk Actions Bar */}
      {activeSelectedIds.length > 0 && (
        <div className="bulk-bar" role="region" aria-label="Bulk actions">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <strong style={{ fontSize: '0.88rem' }}>
              {activeSelectedIds.length} selected
            </strong>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setSelectedIds(new Set())}
            >
              Clear
            </button>
          </div>

          <div className="bulk-actions-group">
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => onBulkSetStatus(activeSelectedIds, 'completed')}
            >
              Mark Completed
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => onBulkSetStatus(activeSelectedIds, 'draft')}
            >
              Mark Draft
            </button>
            <select
              className="select"
              style={{ width: 'auto', minHeight: '32px', fontSize: '0.8rem', padding: '0.2rem 1.5rem 0.2rem 0.5rem' }}
              value=""
              onChange={(e) => {
                if (e.target.value === '__none__') {
                  onBulkSetCategory(activeSelectedIds, null);
                } else if (e.target.value) {
                  onBulkSetCategory(activeSelectedIds, e.target.value);
                }
              }}
              aria-label="Bulk assign category"
            >
              <option value="" disabled>
                Assign Category...
              </option>
              <option value="__none__">Uncategorized</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                setBulkTagInput('');
                setShowBulkTagModal(true);
              }}
            >
              <Tag size={13} />
              <span>Tags</span>
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => onBulkSetFavorite(activeSelectedIds, true)}
            >
              Favorite
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => onBulkSetFavorite(activeSelectedIds, false)}
            >
              Unfavorite
            </button>
            <button type="button" className="btn btn-sm" onClick={handleBulkExportZip}>
              <FileArchive size={13} />
              <span>ZIP</span>
            </button>
            <button type="button" className="btn btn-sm" onClick={handleBulkExportCombined}>
              <FileText size={13} />
              <span>TXT</span>
            </button>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() => setDeleteConfirmIds(activeSelectedIds)}
            >
              <Trash2 size={13} />
              <span>Delete</span>
            </button>
          </div>
        </div>
      )}

      {/* Bulk Tags Modal */}
      {showBulkTagModal && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setShowBulkTagModal(false)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title">Bulk Manage Tags ({activeSelectedIds.length})</h2>
              <button
                type="button"
                className="btn btn-ghost btn-icon-sm"
                onClick={() => setShowBulkTagModal(false)}
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>
            <input
              type="text"
              className="input"
              dir="auto"
              placeholder="Enter tag name (e.g. Childhood friend, School)..."
              value={bulkTagInput}
              onChange={(e) => setBulkTagInput(e.target.value)}
              autoFocus
            />
            {allTags.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', marginTop: '0.65rem' }}>
                {allTags.map((t) => (
                  <button
                    key={t}
                    type="button"
                    className="tag-pill"
                    onClick={() => setBulkTagInput(t)}
                  >
                    #{t}
                  </button>
                ))}
              </div>
            )}
            <div className="modal-footer">
              <button
                type="button"
                className="btn"
                onClick={() => setShowBulkTagModal(false)}
              >
                Close
              </button>
              <button
                type="button"
                className="btn"
                disabled={!bulkTagInput.trim()}
                onClick={() => {
                  onBulkRemoveTag(activeSelectedIds, bulkTagInput.trim());
                  setShowBulkTagModal(false);
                }}
              >
                Remove Tag
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!bulkTagInput.trim()}
                onClick={() => {
                  onBulkAddTag(activeSelectedIds, bulkTagInput.trim());
                  setShowBulkTagModal(false);
                }}
              >
                Add Tag
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Delete Modal */}
      <ConfirmModal
        open={deleteConfirmIds !== null}
        title={
          deleteConfirmIds && deleteConfirmIds.length > 1
            ? `Delete ${deleteConfirmIds.length} People`
            : 'Delete Person'
        }
        message={
          deleteConfirmIds && deleteConfirmIds.length === 1
            ? `Are you sure you want to delete "${
                people.find((p) => p.id === deleteConfirmIds[0])?.name ?? 'this person'
              }"? Their message, private notes, and editing history will be permanently removed.`
            : `Are you sure you want to permanently delete ${
                deleteConfirmIds?.length ?? 0
              } selected people, including all their messages, private notes, and editing history?`
        }
        confirmLabel="Delete Permanently"
        danger
        onCancel={() => setDeleteConfirmIds(null)}
        onConfirm={() => {
          if (!deleteConfirmIds) return;
          onDeletePeople(deleteConfirmIds);
          setSelectedIds((prev) => {
            const next = new Set(prev);
            for (const id of deleteConfirmIds) next.delete(id);
            return next;
          });
          setDeleteConfirmIds(null);
        }}
      />
    </div>
  );
};
