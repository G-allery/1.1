import type { Person, TextStats } from '../types';

const wordSegmenter =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter('und', { granularity: 'word' })
    : null;

const graphemeSegmenter =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter('und', { granularity: 'grapheme' })
    : null;

// Arabic alphabetic letters (\p{Script=Arabic} intersected with \p{L}) + English A-Z/a-z
const ARABIC_OR_ENGLISH_LETTER_REGEX = /(?:[A-Za-z]|(?=\p{Script=Arabic})\p{L})/gu;
const NUMBER_REGEX = /\p{N}/gu;
const WHITESPACE_REGEX = /\s+/gu;
const STRONG_RTL_REGEX = /[\u0591-\u07FF\u200F\u202B\u202E\uFB1D-\uFDFD\uFE70-\uFEFC]/;
const STRONG_LTR_REGEX = /[A-Za-z\u00C0-\u024F\u200E\u202A\u202D]/;

export function countGraphemes(text: string): number {
  if (!text) return 0;
  if (graphemeSegmenter) {
    let count = 0;
    for (const _ of graphemeSegmenter.segment(text)) {
      count++;
    }
    return count;
  }
  return Array.from(text).length;
}

export function countWords(text: string): number {
  if (!text || !text.trim()) return 0;
  if (wordSegmenter) {
    let count = 0;
    for (const seg of wordSegmenter.segment(text)) {
      if (seg.isWordLike) count++;
    }
    return count;
  }
  const matches = text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu);
  return matches ? matches.length : 0;
}

export function formatReadingTime(seconds: number): string {
  if (seconds <= 0) return '0 sec';
  if (seconds < 60) return `~${seconds} sec`;
  const mins = Math.floor(seconds / 60);
  const remSecs = seconds % 60;
  if (remSecs < 10) return `~${mins} min`;
  return `~${mins}m ${remSecs}s`;
}

export function computeTextStats(text: string): TextStats {
  if (!text) {
    return {
      words: 0,
      charsNoWhitespace: 0,
      charsWithWhitespace: 0,
      letters: 0,
      numbers: 0,
      paragraphs: 0,
      lines: 0,
      readingTimeSeconds: 0,
      readingTimeLabel: '0 sec',
    };
  }

  const trimmed = text.trim();
  const words = countWords(text);
  const charsWithWhitespace = countGraphemes(text);
  const stripped = text.replace(WHITESPACE_REGEX, '');
  const charsNoWhitespace = countGraphemes(stripped);

  const letterMatches = text.match(ARABIC_OR_ENGLISH_LETTER_REGEX);
  const letters = letterMatches ? letterMatches.length : 0;

  const numberMatches = text.match(NUMBER_REGEX);
  const numbers = numberMatches ? numberMatches.length : 0;

  const lines = trimmed.length === 0 ? 0 : text.split(/\r\n|\r|\n/).length;
  const paragraphs =
    trimmed.length === 0
      ? 0
      : trimmed
          .split(/\r?\n\s*\r?\n+/)
          .filter((block) => block.trim().length > 0).length;

  // ~180 words per minute (3 words/sec) for mixed Arabic/English personal messages
  const readingTimeSeconds = words === 0 ? 0 : Math.max(1, Math.ceil((words / 180) * 60));

  return {
    words,
    charsNoWhitespace,
    charsWithWhitespace,
    letters,
    numbers,
    paragraphs,
    lines,
    readingTimeSeconds,
    readingTimeLabel: formatReadingTime(readingTimeSeconds),
  };
}

export function detectTextDirection(text: string): 'rtl' | 'ltr' {
  if (!text) return 'ltr';
  for (const ch of text) {
    if (STRONG_RTL_REGEX.test(ch)) return 'rtl';
    if (STRONG_LTR_REGEX.test(ch)) return 'ltr';
  }
  return 'ltr';
}

export function hasMeaningfulText(text: string): boolean {
  return text.trim().length > 0;
}

export function normalizeName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[\u064B-\u065F\u0670]/g, '') // strip Arabic diacritics
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه');
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let curr = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) {
      prev[j] = curr[j];
    }
  }
  return prev[b.length];
}

export interface SimilarPersonMatch {
  person: Person;
  exact: boolean;
}

export function findSimilarPeople(
  candidateName: string,
  people: Person[],
  excludePersonId?: string
): SimilarPersonMatch[] {
  const norm = normalizeName(candidateName);
  if (!norm) return [];

  const matches: SimilarPersonMatch[] = [];
  for (const person of people) {
    if (excludePersonId && person.id === excludePersonId) continue;
    const pNorm = normalizeName(person.name);
    if (!pNorm) continue;

    if (pNorm === norm) {
      matches.push({ person, exact: true });
      continue;
    }

    if (norm.length >= 3 && (pNorm.includes(norm) || norm.includes(pNorm))) {
      matches.push({ person, exact: false });
      continue;
    }

    const maxDist = Math.min(2, Math.floor(Math.max(norm.length, pNorm.length) / 3));
    if (maxDist >= 1 && levenshtein(norm, pNorm) <= maxDist) {
      matches.push({ person, exact: false });
    }
  }

  return matches.sort((a, b) => Number(b.exact) - Number(a.exact));
}

export function formatDateTime(timestamp: number | null): string {
  if (!timestamp) return 'Never';
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(timestamp));
  } catch {
    return new Date(timestamp).toLocaleString();
  }
}

export function formatShortDate(timestamp: number | null): string {
  if (!timestamp) return '—';
  const now = Date.now();
  const diffMs = now - timestamp;
  const diffMins = Math.floor(diffMs / 60000);
  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
    }).format(new Date(timestamp));
  } catch {
    return new Date(timestamp).toLocaleDateString();
  }
}
