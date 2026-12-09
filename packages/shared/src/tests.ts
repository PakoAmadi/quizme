import { z } from 'zod';

export const DIRECTIONS = ['forward', 'backward'] as const;
/** forward: term -> translation; backward: translation -> term. */
export type Direction = (typeof DIRECTIONS)[number];

const MAX_ITEMS = 200;

const count = z.number().int().min(1).max(MAX_ITEMS);

/** Which items an attempt gets: the fixed set, a random sample from the topic, or both. */
export const TestSelection = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('fixed') }),
  z.object({ mode: z.literal('random'), count, includeSubtopics: z.boolean() }),
  z.object({ mode: z.literal('mixed'), randomCount: count, includeSubtopics: z.boolean() }),
]);
export type TestSelection = z.output<typeof TestSelection>;

/** Stored in tests.settings (jsonb) and copied to attempts.settings when an attempt starts. */
export const TestSettings = z.object({
  selection: TestSelection,
  showAnswer: z.enum(['after_each', 'at_end']),
  /** null: no time limit. */
  timeLimitSec: z.number().int().min(10).max(24 * 60 * 60).nullable(),
  shuffleQuestions: z.boolean(),
  shuffleOptions: z.boolean(),
  /** Vocabulary tests only; 'both' picks a direction per word. */
  direction: z.enum([...DIRECTIONS, 'both']).optional(),
});
export type TestSettings = z.output<typeof TestSettings>;
