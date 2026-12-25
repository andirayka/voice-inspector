/**
 * Turns a spoken due phrase into a local calendar date (YYYY-MM-DD).
 * Dates are counted as whole days since 1970-01-01 in UTC, so no time zone or
 * daylight saving change can move a date.
 */

const DAY_MS = 86_400_000;
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december',
];

const NUMBER_WORDS = new Map<string, string>(
  [
    'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
    'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen',
    'nineteen', 'twenty',
  ].map((word, n) => [word, String(n)]),
);

/**
 * Lowercase words without punctuation, with number words written as digits,
 * so "Floor three." and "floor 3" give the same words. Shared with review.ts.
 */
export function toWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/['’]/g, '') // "isn't" -> "isnt"
    .replace(/-(?=\d)/g, ' minus ') // "level -1" is not "level 1"
    .split(/[^a-z0-9]+/)
    .filter((word) => word !== '')
    .map((word) => NUMBER_WORDS.get(word) ?? word.replace(/^(\d+)(st|nd|rd|th)$/, '$1')); // "5th" -> "5"
}

/** Whole days since 1970-01-01, or null for an impossible date such as February 30. */
function dayNumber(year: number, month: number, day: number): number | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  const real =
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return real ? date.getTime() / DAY_MS : null;
}

function parseIsoDate(iso: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return match ? dayNumber(Number(match[1]), Number(match[2]), Number(match[3])) : null;
}

function formatDay(days: number): string {
  return new Date(days * DAY_MS).toISOString().slice(0, 10);
}

export function isValidDate(iso: string): boolean {
  return parseIsoDate(iso) !== null;
}

/** True when `iso` is a valid date on or after `today`. */
export function isTodayOrLater(iso: string, today: string): boolean {
  const day = parseIsoDate(iso);
  return day !== null && day >= todayNumber(today);
}

function todayNumber(today: string): number {
  const day = parseIsoDate(today);
  if (day === null) throw new Error(`today must be YYYY-MM-DD, got "${today}"`);
  return day;
}

/**
 * Returns the date for a spoken phrase, or null when the phrase has no single meaning.
 * "next Friday" is null: English speakers disagree whether it means this week or next.
 */
export function resolveDueDate(spoken: string, today: string): string | null {
  const start = todayNumber(today);
  const words = toWords(spoken);
  if (words[0] === 'by' || words[0] === 'on') words.shift();
  const [first, second, third] = words;

  if (words.length === 1 && first === 'today') return formatDay(start);
  if (words.length === 1 && first === 'tomorrow') return formatDay(start + 1);

  if (words.length === 1 && WEEKDAYS.includes(first)) {
    const todayWeekday = new Date(start * DAY_MS).getUTCDay();
    const ahead = (WEEKDAYS.indexOf(first) - todayWeekday + 7) % 7 || 7; // strictly after today
    return formatDay(start + ahead);
  }

  if (words.length === 3 && first === 'in') {
    const number = second === 'a' ? 1 : /^\d{1,4}$/.test(second) ? Number(second) : null;
    const count = number !== null && number <= 3650 ? number : null; // "in 999999999 days" is not a date
    if (count !== null && (third === 'day' || third === 'days')) return formatDay(start + count);
    if (count !== null && (third === 'week' || third === 'weeks')) return formatDay(start + count * 7);
    return null;
  }

  if (words.length === 2) {
    // "January 5", "January 5th" or "5 January".
    const monthWord = MONTHS.includes(first) ? first : second;
    const dayWord = monthWord === first ? second : first;
    const dayMatch = /^\d{1,2}$/.exec(dayWord);
    if (MONTHS.includes(monthWord) && dayMatch) {
      return nextOccurrence(MONTHS.indexOf(monthWord) + 1, Number(dayWord), today, start);
    }
  }

  return null;
}

/** The first date on or after today with this month and day. Looks 8 years ahead for February 29. */
function nextOccurrence(month: number, day: number, today: string, start: number): string | null {
  const year = Number(today.slice(0, 4));
  for (let y = year; y <= year + 8; y++) {
    const candidate = dayNumber(y, month, day);
    if (candidate !== null && candidate >= start) return formatDay(candidate);
  }
  return null;
}
