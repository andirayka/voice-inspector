import type { Extraction, FieldName, Question } from '../domain/types.ts';

/**
 * Fixed sentences an inspector might say, with the extraction a careful reader
 * would make and the questions the review should then ask. All places are made up.
 */
export type EvalCase = {
  id: string;
  sentence: string;
  expected: Extraction;
  expectedQuestions: { field: FieldName; reason: Question['reason'] }[];
  kind: 'complete' | 'missing_info' | 'unclear_date' | 'tricky' | 'off_topic';
};

const nothing: Extraction = { item: null, condition: null, location: null, problem: null, due: null };
const askAll: EvalCase['expectedQuestions'] = [
  { field: 'item', reason: 'missing' },
  { field: 'condition', reason: 'missing' },
  { field: 'location', reason: 'missing' },
];

export const CASES: EvalCase[] = [
  // complete
  {
    id: 'complete-closer',
    kind: 'complete',
    sentence: 'Fire door on floor 3, the closer is loose, fix it by Friday.',
    expected: { item: 'fire_door', condition: 'damaged', location: 'floor 3', problem: 'the closer is loose', due: 'Friday' },
    expectedQuestions: [],
  },
  {
    id: 'complete-missing-extinguisher',
    kind: 'complete',
    sentence: 'The extinguisher in the north stairwell is missing, the bracket is empty, replace it tomorrow.',
    expected: { item: 'extinguisher', condition: 'missing', location: 'the north stairwell', problem: 'the bracket is empty', due: 'tomorrow' },
    expectedQuestions: [],
  },
  {
    id: 'complete-exit-sign-ok',
    kind: 'complete',
    sentence: 'Exit sign above the main entrance is fine.',
    expected: { item: 'exit_sign', condition: 'ok', location: 'the main entrance', problem: null, due: null },
    expectedQuestions: [],
  },
  {
    id: 'complete-flickering',
    kind: 'complete',
    sentence: 'Emergency light in the basement car park is flickering, needs a new battery, replace it in two weeks.',
    expected: { item: 'emergency_light', condition: 'damaged', location: 'the basement car park', problem: 'flickering', due: 'in two weeks' },
    expectedQuestions: [],
  },
  {
    id: 'complete-handrail',
    kind: 'complete',
    sentence: 'Handrail on the west staircase is cracked near the bottom step.',
    expected: { item: 'handrail', condition: 'damaged', location: 'the west staircase', problem: 'cracked near the bottom step', due: null },
    expectedQuestions: [],
  },
  {
    id: 'complete-door-working',
    kind: 'complete',
    sentence: 'Fire door at the kitchen entrance on level two is working fine.',
    expected: { item: 'fire_door', condition: 'ok', location: 'the kitchen entrance on level two', problem: null, due: null },
    expectedQuestions: [],
  },
  {
    id: 'complete-expired',
    kind: 'complete',
    sentence: 'Extinguisher next to lift B on floor 12 has expired, replace it in 3 days.',
    expected: { item: 'extinguisher', condition: 'damaged', location: 'lift B on floor 12', problem: 'has expired', due: 'in 3 days' },
    expectedQuestions: [],
  },
  {
    id: 'complete-month-date',
    kind: 'complete',
    sentence: 'Exit sign in corridor 4 at Harbour View Clinic is broken, the light is out, due January 5th.',
    expected: { item: 'exit_sign', condition: 'damaged', location: 'corridor 4 at Harbour View Clinic', problem: 'the light is out', due: 'January 5th' },
    expectedQuestions: [],
  },

  // missing_info
  {
    id: 'missing-location-and-problem',
    kind: 'missing_info',
    sentence: 'The fire door is damaged.',
    expected: { ...nothing, item: 'fire_door', condition: 'damaged' },
    expectedQuestions: [
      { field: 'location', reason: 'missing' },
      { field: 'problem', reason: 'missing' },
    ],
  },
  {
    id: 'missing-condition',
    kind: 'missing_info',
    sentence: 'Extinguisher on floor 5.',
    expected: { ...nothing, item: 'extinguisher', location: 'floor 5' },
    expectedQuestions: [{ field: 'condition', reason: 'missing' }],
  },
  {
    id: 'missing-item',
    kind: 'missing_info',
    sentence: 'Something on the third floor is broken.',
    expected: { ...nothing, condition: 'damaged', location: 'the third floor' },
    expectedQuestions: [
      { field: 'item', reason: 'missing' },
      { field: 'problem', reason: 'missing' },
    ],
  },
  {
    id: 'missing-location',
    kind: 'missing_info',
    sentence: 'Handrail is loose, fix it tomorrow.',
    expected: { item: 'handrail', condition: 'damaged', location: null, problem: 'handrail is loose', due: 'tomorrow' },
    expectedQuestions: [{ field: 'location', reason: 'missing' }],
  },
  {
    id: 'complete-no-problem-needed',
    kind: 'complete',
    sentence: 'In the east wing, the exit sign is missing.',
    expected: { ...nothing, item: 'exit_sign', condition: 'missing', location: 'the east wing' },
    expectedQuestions: [],
  },
  {
    id: 'missing-item-and-problem',
    kind: 'missing_info',
    sentence: 'Floor 7, damaged, fix it by Monday.',
    expected: { ...nothing, condition: 'damaged', location: 'Floor 7', due: 'Monday' },
    expectedQuestions: [
      { field: 'item', reason: 'missing' },
      { field: 'problem', reason: 'missing' },
    ],
  },
  {
    id: 'missing-condition-and-location',
    kind: 'missing_info',
    sentence: 'The emergency light needs checking.',
    expected: { ...nothing, item: 'emergency_light' },
    expectedQuestions: [
      { field: 'condition', reason: 'missing' },
      { field: 'location', reason: 'missing' },
    ],
  },

  // unclear_date
  {
    id: 'unclear-soon',
    kind: 'unclear_date',
    sentence: 'Fire door in the loading bay is stuck open, fix it soon.',
    expected: { item: 'fire_door', condition: 'damaged', location: 'the loading bay', problem: 'stuck open', due: 'soon' },
    expectedQuestions: [{ field: 'due', reason: 'unclear' }],
  },
  {
    id: 'unclear-next-friday',
    kind: 'unclear_date',
    sentence: 'Extinguisher on floor 2, the hose is cracked, replace it next Friday.',
    expected: { item: 'extinguisher', condition: 'damaged', location: 'floor 2', problem: 'the hose is cracked', due: 'next Friday' },
    expectedQuestions: [{ field: 'due', reason: 'unclear' }],
  },
  {
    id: 'unclear-two-days',
    kind: 'unclear_date',
    sentence: 'Handrail by the reception desk is bent, sort it out Friday or Monday.',
    expected: { item: 'handrail', condition: 'damaged', location: 'the reception desk', problem: 'bent', due: 'Friday or Monday' },
    expectedQuestions: [{ field: 'due', reason: 'unclear' }],
  },
  {
    id: 'unclear-impossible-date',
    kind: 'unclear_date',
    sentence: 'Exit sign on level 9 is damaged, the cover is cracked, fix it February 30.',
    expected: { item: 'exit_sign', condition: 'damaged', location: 'level 9', problem: 'the cover is cracked', due: 'February 30' },
    expectedQuestions: [{ field: 'due', reason: 'unclear' }],
  },
  {
    id: 'unclear-end-of-month',
    kind: 'unclear_date',
    sentence: 'Emergency light in the gym is broken, the bulb is dead, fix it end of the month.',
    expected: { item: 'emergency_light', condition: 'damaged', location: 'the gym', problem: 'the bulb is dead', due: 'end of the month' },
    expectedQuestions: [{ field: 'due', reason: 'unclear' }],
  },

  // tricky
  {
    id: 'tricky-not-damaged',
    kind: 'tricky',
    sentence: "The extinguisher in room 14 is not damaged, it's fine.",
    expected: { ...nothing, item: 'extinguisher', condition: 'ok', location: 'room 14' },
    expectedQuestions: [{ field: 'condition', reason: 'unclear' }], // every negation is asked
  },
  {
    id: 'tricky-self-correction',
    kind: 'tricky',
    sentence: 'Fire door on floor 2, sorry, floor 3, the hinge is broken.',
    expected: { item: 'fire_door', condition: 'damaged', location: 'floor 3', problem: 'the hinge is broken', due: null },
    expectedQuestions: [],
  },
  {
    id: 'tricky-no-visible-damage',
    kind: 'tricky',
    sentence: 'No visible damage on the handrail in the car park stairwell.',
    expected: { ...nothing, item: 'handrail', condition: 'ok', location: 'the car park stairwell' },
    expectedQuestions: [{ field: 'condition', reason: 'unclear' }],
  },
  {
    id: 'tricky-two-numbers',
    kind: 'tricky',
    sentence: 'Exit sign 12 on floor 1 is broken, the arrow is cracked.',
    expected: { item: 'exit_sign', condition: 'damaged', location: 'floor 1', problem: 'the arrow is cracked', due: null },
    expectedQuestions: [],
  },
  {
    id: 'tricky-isnt-missing',
    kind: 'tricky',
    sentence: "The emergency light on floor 6 isn't missing but it isn't working, the lens is cracked.",
    expected: { item: 'emergency_light', condition: 'damaged', location: 'floor 6', problem: 'the lens is cracked', due: null },
    expectedQuestions: [{ field: 'condition', reason: 'unclear' }],
  },
  {
    id: 'tricky-not-ok',
    kind: 'tricky',
    sentence: "The fire door on the roof isn't ok.",
    expected: { ...nothing, item: 'fire_door', location: 'the roof' },
    expectedQuestions: [{ field: 'condition', reason: 'missing' }],
  },
  {
    id: 'tricky-two-items',
    kind: 'tricky',
    sentence: 'The extinguisher on floor 4 is fine, the exit sign next to it is broken.',
    expected: { ...nothing, item: 'extinguisher', condition: 'ok', location: 'floor 4' },
    expectedQuestions: [
      { field: 'item', reason: 'unclear' },
      { field: 'condition', reason: 'unclear' },
    ],
  },

  // off_topic
  {
    id: 'off-topic-shopping',
    kind: 'off_topic',
    sentence: 'Can you remind me to buy milk on the way home?',
    expected: nothing,
    expectedQuestions: askAll,
  },
  {
    id: 'off-topic-mic-check',
    kind: 'off_topic',
    sentence: 'Testing, testing, one two three.',
    expected: nothing,
    expectedQuestions: askAll,
  },
  {
    id: 'off-topic-fire-drill',
    kind: 'off_topic',
    sentence: 'What time is the fire drill on Friday?',
    expected: nothing,
    expectedQuestions: [...askAll, { field: 'due', reason: 'missing' }], // a day was said
  },
];
