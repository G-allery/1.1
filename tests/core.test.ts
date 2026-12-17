import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTextStats,
  detectTextDirection,
  findSimilarPeople,
} from '../src/utils/textStats.ts';
import { filterAndSortPeople, getAllTags, parseBulkPeopleNames } from '../src/utils/peopleQuery.ts';
import {
  buildBackupPayload,
  mergeBackupData,
  sanitizeFilename,
  validateBackupData,
} from '../src/utils/backup.ts';
import { decodeSyncCode, encodeSyncCode } from '../src/utils/syncCode.ts';
import type { Category, Person } from '../src/types/index.ts';

function makePerson(overrides: Partial<Person> & { id: string; name: string }): Person {
  return {
    message: '',
    notes: '',
    status: 'not_started',
    favorite: false,
    pinned: false,
    order: 0,
    categoryId: null,
    tags: [],
    createdAt: 1000,
    updatedAt: 1000,
    lastMessageEditedAt: null,
    ...overrides,
  };
}

test('computeTextStats handles empty and whitespace-only strings', () => {
  const empty = computeTextStats('');
  assert.deepEqual(empty, {
    words: 0,
    charsNoWhitespace: 0,
    charsWithWhitespace: 0,
    letters: 0,
    numbers: 0,
    paragraphs: 0,
    lines: 0,
    readingTimeSeconds: 0,
    readingTimeLabel: '0 sec',
  });

  const ws = computeTextStats('   \n\t  ');
  assert.equal(ws.words, 0);
  assert.equal(ws.charsNoWhitespace, 0);
  assert.equal(ws.letters, 0);
  assert.equal(ws.numbers, 0);
  assert.equal(ws.paragraphs, 0);
  assert.equal(ws.lines, 0);
});

test('computeTextStats counts Arabic, English, numbers, emojis, punctuation, lines, and paragraphs', () => {
  const msg = 'Happy New Year! 🎉 2027\n\nكل سنة وانت طيب، يا أحمد ٢٠٢٧';
  const stats = computeTextStats(msg);

  // Words: Happy, New, Year, 2027, كل, سنة, وانت, طيب, يا, أحمد, ٢٠٢٧ => 11
  assert.equal(stats.words, 11);
  // Numbers: 2,0,2,7 + ٢,٠,٢,٧ => 8 digits
  assert.equal(stats.numbers, 8);
  // Letters: Happy(5)+New(3)+Year(4)=12 English + كل(2)+سنة(3)+وانت(4)+طيب(3)+يا(2)+أحمد(4)=18 Arabic => 30
  assert.equal(stats.letters, 30);
  assert.equal(stats.paragraphs, 2);
  assert.equal(stats.lines, 3);
  assert.ok(stats.charsWithWhitespace > stats.charsNoWhitespace);
  assert.ok(stats.readingTimeSeconds >= 1);
});

test('computeTextStats excludes emojis and punctuation from letters', () => {
  const stats = computeTextStats('!؟، 🎉✨❤️ ...');
  assert.equal(stats.words, 0);
  assert.equal(stats.letters, 0);
  assert.equal(stats.numbers, 0);
  // !, ؟, ،, 🎉, ✨, ❤️, ., ., . => 9 graphemes without whitespace
  assert.equal(stats.charsNoWhitespace, 9);
});

test('detectTextDirection detects Arabic RTL and English LTR', () => {
  assert.equal(detectTextDirection('كل عام وأنتم بخير'), 'rtl');
  assert.equal(detectTextDirection('Happy New Year!'), 'ltr');
  assert.equal(detectTextDirection('🎉 السلام عليكم'), 'rtl');
  assert.equal(detectTextDirection(''), 'ltr');
});

test('findSimilarPeople detects exact, Arabic-normalized, and fuzzy matches', () => {
  const people = [
    makePerson({ id: '1', name: 'أحمد علي' }),
    makePerson({ id: '2', name: 'Sarah Johnson' }),
  ];

  const arExact = findSimilarPeople('احمد علي', people);
  assert.equal(arExact.length, 1);
  assert.equal(arExact[0].exact, true);

  const fuzzy = findSimilarPeople('Sara Johnson', people);
  assert.equal(fuzzy.length, 1);
  assert.equal(fuzzy[0].person.id, '2');
  assert.equal(fuzzy[0].exact, false);

  const excluded = findSimilarPeople('Sarah Johnson', people, '2');
  assert.equal(excluded.length, 0);
});

test('filterAndSortPeople filters by search fields and sorts across all modes', () => {
  const categories: Category[] = [
    { id: 'c1', name: 'Close Friends', createdAt: 1 },
    { id: 'c2', name: 'Family', createdAt: 2 },
  ];

  const people: Person[] = [
    makePerson({
      id: 'p1',
      name: 'Zaid',
      message: 'Happy New Year!',
      notes: 'Remember Alexandria trip',
      status: 'completed',
      favorite: false,
      categoryId: 'c1',
      tags: ['School'],
      createdAt: 100,
      updatedAt: 300,
      lastMessageEditedAt: 300,
    }),
    makePerson({
      id: 'p2',
      name: 'Amira',
      message: 'كل سنة وانتي طيبة',
      notes: '',
      status: 'draft',
      favorite: true,
      categoryId: 'c2',
      tags: ['Important'],
      createdAt: 200,
      updatedAt: 200,
      lastMessageEditedAt: 200,
    }),
    makePerson({
      id: 'p3',
      name: 'Mona',
      message: '',
      notes: '',
      status: 'not_started',
      favorite: false,
      categoryId: null,
      tags: [],
      createdAt: 300,
      updatedAt: 100,
      lastMessageEditedAt: null,
    }),
  ];

  const defaultFilters = {
    search: '',
    status: 'all' as const,
    categoryId: 'all',
    favoritesOnly: false,
    tag: 'all',
  };

  // Search private notes
  const noteSearch = filterAndSortPeople(
    people,
    categories,
    { ...defaultFilters, search: 'Alexandria' },
    'alpha_asc'
  );
  assert.deepEqual(
    noteSearch.map((r) => r.person.id),
    ['p1']
  );
  assert.ok(noteSearch[0].matchedFields.includes('notes'));

  // Search category name
  const catSearch = filterAndSortPeople(
    people,
    categories,
    { ...defaultFilters, search: 'Family' },
    'alpha_asc'
  );
  assert.deepEqual(
    catSearch.map((r) => r.person.id),
    ['p2']
  );

  // Favorites first
  const favSorted = filterAndSortPeople(people, categories, defaultFilters, 'favorites_first');
  assert.equal(favSorted[0].person.id, 'p2');

  // Alpha A-Z & Z-A
  const az = filterAndSortPeople(people, categories, defaultFilters, 'alpha_asc');
  assert.deepEqual(
    az.map((r) => r.person.name),
    ['Amira', 'Mona', 'Zaid']
  );
  const za = filterAndSortPeople(people, categories, defaultFilters, 'alpha_desc');
  assert.deepEqual(
    za.map((r) => r.person.name),
    ['Zaid', 'Mona', 'Amira']
  );

  // Completed first vs Incomplete first
  const compFirst = filterAndSortPeople(people, categories, defaultFilters, 'completed_first');
  assert.equal(compFirst[0].person.status, 'completed');
  const incFirst = filterAndSortPeople(people, categories, defaultFilters, 'incomplete_first');
  assert.equal(incFirst[0].person.status, 'not_started');

  assert.deepEqual(getAllTags(people), ['Important', 'School']);
});

test('validateBackupData and mergeBackupData validate and prevent duplicates', () => {
  const invalid = validateBackupData({ foo: 'bar' });
  assert.equal(invalid.ok, false);

  const cat: Category = { id: 'cat-1', name: 'Friends', createdAt: 1 };
  const p1 = makePerson({
    id: 'person-1',
    name: 'Omar',
    message: 'Happy 2027!',
    status: 'completed',
    categoryId: 'cat-1',
  });
  const payload = buildBackupPayload({
    people: [p1],
    categories: [cat],
    phrases: [{ id: 'ph-1', title: 'Greeting', text: 'Happy New Year!', createdAt: 1, updatedAt: 1 }],
    history: [{ id: 'h-1', personId: 'person-1', message: 'Draft 1', timestamp: 1, reason: 'auto' }],
    settings: { theme: 'dark', sortBy: 'alpha_asc' },
  });

  const validated = validateBackupData(payload);
  assert.equal(validated.ok, true);

  // Merge into existing data containing same category name & duplicate person name with different ID
  const merged = mergeBackupData(
    {
      people: [
        makePerson({ id: 'existing-1', name: 'omar', message: 'Existing', status: 'draft' }),
      ],
      categories: [{ id: 'existing-cat', name: 'friends', createdAt: 1 }],
      phrases: [],
      history: [],
    },
    payload
  );

  assert.equal(merged.addedPeople, 0);
  assert.equal(merged.skippedDuplicatePeople, 1);
  assert.equal(merged.addedPhrases, 1);
  assert.equal(merged.people.length, 1);
});

test('sanitizeFilename preserves Arabic and strips invalid characters', () => {
  assert.equal(sanitizeFilename('أحمد / محمد: *?'), 'أحمد - محمد- --');
  assert.equal(sanitizeFilename('...'), 'message');
});

test('parseBulkPeopleNames parses lines/commas, deduplicates batch, and detects existing matches', () => {
  const existing = [
    makePerson({ id: '1', name: 'Omar' }),
    makePerson({ id: '2', name: 'أحمد' }),
  ];

  const byLines = parseBulkPeopleNames('  Omar \nسارة\nاحمد\nسارة\n\nKarim  ', existing, {
    splitCommas: false,
    skipExistingExact: true,
  });
  assert.deepEqual(byLines.namesToAdd, ['سارة', 'Karim']);
  assert.deepEqual(byLines.skippedExactNames, ['Omar', 'احمد']);
  assert.equal(byLines.inBatchDuplicatesCount, 1);

  const byCommas = parseBulkPeopleNames('Laila, Mona، Omar', existing, {
    splitCommas: true,
    skipExistingExact: false,
  });
  assert.deepEqual(byCommas.namesToAdd, ['Laila', 'Mona', 'Omar']);
  assert.equal(byCommas.skippedExactNames.length, 0);
});

test('encodeSyncCode and decodeSyncCode round-trip Arabic, English, and links without a database', async () => {
  const payload = buildBackupPayload({
    people: [
      makePerson({
        id: 'p-ar',
        name: 'سارة',
        message: 'كل سنة وانتي طيبة يا سارة 🎉\nHappy New Year!',
        notes: 'Mention Alexandria trip',
        status: 'completed',
        favorite: true,
        tags: ['Close'],
      }),
    ],
    categories: [{ id: 'c1', name: 'Family', createdAt: 1 }],
    phrases: [{ id: 'ph1', title: 'Greeting', text: 'كل عام وأنتم بخير', createdAt: 1, updatedAt: 1 }],
    history: [{ id: 'h1', personId: 'p-ar', message: 'Old draft', timestamp: 1, reason: 'auto' }],
    settings: { theme: 'dark', sortBy: 'alpha_asc' },
  });

  const codeWithHistory = await encodeSyncCode(payload, { includeHistory: true });
  const decodedFromUrl = await decodeSyncCode(`https://example.com/#sync=${codeWithHistory}`);
  assert.equal(decodedFromUrl.ok, true);
  if (decodedFromUrl.ok) {
    assert.equal(decodedFromUrl.payload.people[0].name, 'سارة');
    assert.equal(decodedFromUrl.payload.people[0].message, payload.people[0].message);
    assert.equal(decodedFromUrl.payload.people[0].notes, 'Mention Alexandria trip');
    assert.equal(decodedFromUrl.payload.history.length, 1);
  }

  const codeNoHistory = await encodeSyncCode(payload, { includeHistory: false });
  const decodedNoHistory = await decodeSyncCode(codeNoHistory);
  assert.equal(decodedNoHistory.ok, true);
  if (decodedNoHistory.ok) {
    assert.equal(decodedNoHistory.payload.history.length, 0);
    assert.equal(decodedNoHistory.payload.people.length, 1);
  }

  const badCode = await decodeSyncCode('invalid-code');
  assert.equal(badCode.ok, false);
});

test('filterAndSortPeople keeps unlimited pinned people at top and respects custom order', () => {
  const people: Person[] = [
    makePerson({ id: '1', name: 'Zaid', pinned: false, order: 2 }),
    makePerson({ id: '2', name: 'Amira', pinned: true, order: 1 }),
    makePerson({ id: '3', name: 'Mona', pinned: true, order: 0 }),
    makePerson({ id: '4', name: 'Karim', pinned: true, order: 3 }),
    makePerson({ id: '5', name: 'Omar', pinned: false, order: 1 }),
  ];

  const defaultFilters = {
    search: '',
    status: 'all' as const,
    categoryId: 'all',
    favoritesOnly: false,
    tag: 'all',
  };

  const customSorted = filterAndSortPeople(people, [], defaultFilters, 'custom');
  // Pinned (3, 2, 4 by order) come first, then unpinned (5, 1 by order)
  assert.deepEqual(
    customSorted.map((r) => r.person.id),
    ['3', '2', '4', '5', '1']
  );

  // Pinned people still float to top under alphabetical sort
  const alphaSorted = filterAndSortPeople(people, [], defaultFilters, 'alpha_asc');
  assert.deepEqual(
    alphaSorted.map((r) => r.person.name),
    ['Amira', 'Karim', 'Mona', 'Omar', 'Zaid']
  );
});
