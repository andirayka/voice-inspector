import { createLLMChatSession, download, llm, models } from 'react-native-executorch';

import { CONDITIONS, ITEMS, type Extraction } from '../domain/types.ts';

export const languageModel = models.llm.QWEN3_0_6B.XNNPACK_8DA4W;

const words = { type: ['string', 'null'], maxLength: 80 } as const;

/** The sampler can only pick tokens that keep the output valid against this schema. */
const SCHEMA = {
  type: 'object',
  properties: {
    item: { enum: [...ITEMS, null] },
    condition: { enum: [...CONDITIONS, null] },
    location: words,
    problem: words,
    due: words,
  },
  required: ['item', 'condition', 'location', 'problem', 'due'],
  additionalProperties: false,
};

const SYSTEM = `You copy facts from one spoken building inspection note into JSON.
item: what was inspected. Use "other" for anything not in the list.
condition: ok, damaged or missing. damaged also means broken, loose, blocked, expired or not working.
location: where it is, copied word for word.
problem: what is wrong, copied word for word.
due: when to fix or check it, copied word for word.
If the speaker corrects themselves, use the corrected words.
Use null for everything that was not said. Never guess.`;

const json = (value: Extraction) => JSON.stringify(value);

const EXAMPLES: [string, Extraction][] = [
  [
    'The handrail in the west lobby is loose, please fix it by Tuesday.',
    { item: 'handrail', condition: 'damaged', location: 'the west lobby', problem: 'loose', due: 'Tuesday' },
  ],
  [
    'Exit sign looks fine.',
    { item: 'exit_sign', condition: 'ok', location: null, problem: null, due: null },
  ],
  [
    'What time is lunch today?',
    { item: null, condition: null, location: null, problem: null, due: null },
  ],
];

type Constraints = Awaited<ReturnType<typeof llm.compileJsonSchemaConstraints>>;
let constraints: Constraints | undefined;

/** Loads the language model. Each call to extract is independent of the ones before it. */
export async function openExtractor() {
  const model = await download(languageModel);
  // Reads the whole tokenizer on the JavaScript thread, so it is done once and not for every sentence.
  const rules = (constraints ??= await llm.compileJsonSchemaConstraints(SCHEMA, model));
  const session = await createLLMChatSession(model, {
    generationConfig: { temperature: 0, maxNewTokens: 200 },
    initialMessages: [
      { role: 'system', content: SYSTEM },
      ...EXAMPLES.flatMap(([note, answer]) => [
        { role: 'user' as const, content: note },
        { role: 'assistant' as const, content: json(answer) },
      ]),
    ],
  });
  return {
    dispose: session.dispose,
    async extract(transcript: string, signal?: AbortSignal): Promise<Extraction> {
      signal?.throwIfAborted();
      signal?.addEventListener('abort', session.stop);
      try {
        session.reset();
        const turn = await session.sendMessage(transcript, undefined, {
          constraints: rules.forGeneration(),
          enableThinking: false,
        });
        signal?.throwIfAborted();
        // Hitting the token limit leaves the JSON unfinished, so parse throws and nothing is proposed.
        return JSON.parse(String(turn.messages.at(-1)?.content)) as Extraction;
      } finally {
        signal?.removeEventListener('abort', session.stop);
      }
    },
  };
}
