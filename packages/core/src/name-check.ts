/** What a customer is told about the name they typed for a payee. */
export type NameCheck = 'MATCH' | 'CLOSE' | 'NO_MATCH' | 'NOT_CHECKED';

const TITLES = new Set(['mr', 'mrs', 'ms', 'miss', 'dr', 'prof', 'shri', 'smt']);

/** The words of a name in small letters, without accents, punctuation or a title in front. */
function wordsOf(name: string): string[] {
  const words = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f'’]/g, '')
    .toLowerCase()
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean);
  while (words.length > 1 && TITLES.has(words[0]!)) words.shift();
  return words;
}

/** One spelling for names that are often written in two ways, such as Lakshmi and Laxmi. */
function commonSpelling(word: string): string {
  return word
    .replace(/^(?:md|mohd|m[ou]hamm?[ae]d)$/, 'mohammed')
    .replace(/ksh/g, 'x')
    .replace(/ee/g, 'i')
    .replace(/oo/g, 'u');
}

/** Typing mistakes between two words: a letter added, missing, changed or swapped with the next. */
function mistakes(a: string, b: string): number {
  let before: number[] = [];
  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      const changed = a[i - 1] === b[j - 1] ? 0 : 1;
      next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + changed);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        next[j] = Math.min(next[j]!, before[j - 2]! + 1);
      }
    }
    [before, row] = [row, next];
  }
  return row[b.length]!;
}

/** Longer words may hold more mistakes. In short ones a single letter makes another name. */
function nearlyEqual(a: string, b: string): boolean {
  const length = Math.max(a.length, b.length);
  const allowed = length >= 8 ? 2 : length >= 4 ? 1 : 0;
  return commonSpelling(a) === commonSpelling(b) || mistakes(a, b) <= allowed;
}

/** Takes away the words that have their own partner in the other name. */
function pairOff(
  words: string[],
  others: string[],
  alike: (word: string, other: string) => boolean,
): [string[], string[]] {
  const left = [...others];
  const unpaired = words.filter((word) => {
    const partner = left.findIndex((other) => alike(word, other));
    if (partner >= 0) left.splice(partner, 1);
    return partner < 0;
  });
  return [unpaired, left];
}

const beginsLike = (a: string, b: string) => a.startsWith(b) || b.startsWith(a);
const asInitials = (word: string) => (word.length <= 3 ? [...word] : [word]);

function isClose(a: string[], b: string[]): boolean {
  if (mistakes(a.join(''), b.join('')) <= 1) return true;

  // Every word of the shorter name needs its own word in the longer one.
  const [shorter, longer] = a.length <= b.length ? [a, b] : [b, a];
  let [words, others] = pairOff(shorter, longer, (word, other) => word === other);
  [words, others] = pairOff(words, others, nearlyEqual);
  if (words.length === shorter.length) return false; // Initials say too little on their own.
  return [words, words.flatMap(asInitials)].some(
    (rest) => pairOff(rest, others, beginsLike)[0].length === 0,
  );
}

/**
 * Compares a name typed by a customer with the name on the account. Only the same letters in the
 * same order match. A name is close when it could be the same person with a typing mistake,
 * another spelling, an initial, or a missing or moved name.
 */
export function compareNames(typed: string, onAccount: string): Exclude<NameCheck, 'NOT_CHECKED'> {
  const a = wordsOf(typed);
  const b = wordsOf(onAccount);
  if (a.length === 0 || b.length === 0) return 'NO_MATCH';
  if (a.join('') === b.join('')) return 'MATCH';
  return isClose(a, b) ? 'CLOSE' : 'NO_MATCH';
}
