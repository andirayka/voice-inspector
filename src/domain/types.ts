/** What an inspector can report on. "other" is a real answer; null means the model did not find one. */
export const ITEMS = ['fire_door', 'extinguisher', 'exit_sign', 'emergency_light', 'handrail', 'other'] as const;
export type Item = (typeof ITEMS)[number];

export const CONDITIONS = ['ok', 'damaged', 'missing'] as const;
export type Condition = (typeof CONDITIONS)[number];

/**
 * Exactly what the language model returns. It only copies words out of the transcript.
 * It never computes a date and never decides whether a value may be saved.
 */
export type Extraction = {
  item: Item | null;
  condition: Condition | null;
  /** As spoken, for example "floor 3" or "the north stairwell". */
  location: string | null;
  /** As spoken, for example "the closer is loose". */
  problem: string | null;
  /** As spoken, for example "Friday". Code turns it into a date. */
  due: string | null;
};

export type FieldName = keyof Extraction;

/** Why a field needs the inspector before the record can be saved. */
export type Question =
  /** A required field is empty. */
  | { field: FieldName; reason: 'missing' }
  /** The model returned words that were not spoken. The value was removed. */
  | { field: FieldName; reason: 'not_spoken'; rejected: string }
  /** The words were spoken but have no single meaning, for example "soon". */
  | { field: FieldName; reason: 'unclear'; spoken: string };

export type Review = {
  transcript: string;
  item: Item | null;
  condition: Condition | null;
  location: string | null;
  problem: string | null;
  /** Local calendar date, YYYY-MM-DD. */
  dueDate: string | null;
  /** Empty means the inspector may confirm. */
  questions: Question[];
};

export type SavedRecord = Omit<Review, 'questions' | 'item' | 'condition' | 'location'> & {
  id: string;
  item: Item;
  condition: Condition;
  location: string;
  /** ISO time of the inspector's confirmation. */
  confirmedAt: string;
};

/** Runs on the phone. Loads one model at a time and frees it before the next one. */
export type VoiceEngine = {
  transcribe(wavPath: string, signal: AbortSignal): Promise<string>;
  extract(transcript: string, signal: AbortSignal): Promise<Extraction>;
};
