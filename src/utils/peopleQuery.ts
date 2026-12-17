import type { Category, FilterState, MessageStatus, Person, SortOption } from '../types';
import { findSimilarPeople, normalizeName } from './textStats';

export interface SearchMatchInfo {
  person: Person;
  matchedFields: Array<'name' | 'message' | 'notes' | 'category' | 'tag'>;
}

const STATUS_COMPLETED_ORDER: Record<MessageStatus, number> = {
  completed: 0,
  draft: 1,
  not_started: 2,
};

const STATUS_INCOMPLETE_ORDER: Record<MessageStatus, number> = {
  not_started: 0,
  draft: 1,
  completed: 2,
};

export function filterAndSortPeople(
  people: Person[],
  categories: Category[],
  filters: FilterState,
  sortBy: SortOption
): SearchMatchInfo[] {
  const categoryNameById = new Map<string, string>();
  for (const cat of categories) {
    categoryNameById.set(cat.id, cat.name);
  }

  const query = filters.search.trim().toLowerCase();

  const filtered: SearchMatchInfo[] = [];

  for (const person of people) {
    if (filters.status !== 'all' && person.status !== filters.status) {
      continue;
    }

    if (filters.favoritesOnly && !person.favorite) {
      continue;
    }

    if (filters.categoryId === 'uncategorized') {
      if (person.categoryId !== null) continue;
    } else if (filters.categoryId !== 'all') {
      if (person.categoryId !== filters.categoryId) continue;
    }

    if (filters.tag !== 'all') {
      if (!person.tags.includes(filters.tag)) continue;
    }

    const matchedFields: SearchMatchInfo['matchedFields'] = [];

    if (query) {
      const catName = person.categoryId ? categoryNameById.get(person.categoryId) ?? '' : '';
      if (person.name.toLowerCase().includes(query)) matchedFields.push('name');
      if (person.message.toLowerCase().includes(query)) matchedFields.push('message');
      if (person.notes.toLowerCase().includes(query)) matchedFields.push('notes');
      if (catName.toLowerCase().includes(query)) matchedFields.push('category');
      if (person.tags.some((t) => t.toLowerCase().includes(query))) matchedFields.push('tag');

      if (matchedFields.length === 0) continue;
    }

    filtered.push({ person, matchedFields });
  }

  filtered.sort((aItem, bItem) => {
    const a = aItem.person;
    const b = bItem.person;

    // Pinned people always stay at the top (no pin limit)
    if (a.pinned !== b.pinned) {
      return a.pinned ? -1 : 1;
    }

    switch (sortBy) {
      case 'custom': {
        if (a.order !== b.order) return a.order - b.order;
        if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
        return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
      }
      case 'recently_edited': {
        const aTime = a.lastMessageEditedAt ?? a.updatedAt;
        const bTime = b.lastMessageEditedAt ?? b.updatedAt;
        if (bTime !== aTime) return bTime - aTime;
        return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
      }
      case 'recently_added': {
        if (b.createdAt !== a.createdAt) return b.createdAt - a.createdAt;
        return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
      }
      case 'alpha_asc':
        return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
      case 'alpha_desc':
        return b.name.localeCompare(a.name, undefined, { sensitivity: 'base' });
      case 'completed_first': {
        const diff = STATUS_COMPLETED_ORDER[a.status] - STATUS_COMPLETED_ORDER[b.status];
        if (diff !== 0) return diff;
        return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
      }
      case 'incomplete_first': {
        const diff = STATUS_INCOMPLETE_ORDER[a.status] - STATUS_INCOMPLETE_ORDER[b.status];
        if (diff !== 0) return diff;
        return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
      }
      case 'favorites_first': {
        if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
        const aTime = a.lastMessageEditedAt ?? a.updatedAt;
        const bTime = b.lastMessageEditedAt ?? b.updatedAt;
        if (bTime !== aTime) return bTime - aTime;
        return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
      }
    }
  });

  return filtered;
}

export function getAllTags(people: Person[]): string[] {
  const tagSet = new Set<string>();
  for (const person of people) {
    for (const tag of person.tags) {
      const trimmed = tag.trim();
      if (trimmed) tagSet.add(trimmed);
    }
  }
  return Array.from(tagSet).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
}

export interface BulkParsedResult {
  uniqueNames: string[];
  namesToAdd: string[];
  skippedExactNames: string[];
  similarMatches: Array<{ inputName: string; existingName: string; exact: boolean }>;
  inBatchDuplicatesCount: number;
}

export function parseBulkPeopleNames(
  rawText: string,
  existingPeople: Person[],
  options: { splitCommas: boolean; skipExistingExact: boolean }
): BulkParsedResult {
  const separator = options.splitCommas ? /[\r\n,،]+/ : /\r?\n/;
  const rawTokens = rawText
    .split(separator)
    .map((s) => s.trim().replace(/\s+/g, ' '))
    .filter(Boolean);

  const seenNormalized = new Set<string>();
  const uniqueNames: string[] = [];
  let inBatchDuplicatesCount = 0;

  for (const token of rawTokens) {
    const norm = normalizeName(token);
    if (!norm) continue;
    if (seenNormalized.has(norm)) {
      inBatchDuplicatesCount++;
      continue;
    }
    seenNormalized.add(norm);
    uniqueNames.push(token);
  }

  const namesToAdd: string[] = [];
  const skippedExactNames: string[] = [];
  const similarMatches: BulkParsedResult['similarMatches'] = [];

  for (const name of uniqueNames) {
    const matches = findSimilarPeople(name, existingPeople);
    const exactMatch = matches.find((m) => m.exact);
    if (exactMatch) {
      similarMatches.push({
        inputName: name,
        existingName: exactMatch.person.name,
        exact: true,
      });
      if (options.skipExistingExact) {
        skippedExactNames.push(name);
      } else {
        namesToAdd.push(name);
      }
    } else {
      if (matches.length > 0) {
        similarMatches.push({
          inputName: name,
          existingName: matches[0].person.name,
          exact: false,
        });
      }
      namesToAdd.push(name);
    }
  }

  return {
    uniqueNames,
    namesToAdd,
    skippedExactNames,
    similarMatches,
    inBatchDuplicatesCount,
  };
}
