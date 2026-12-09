import type { z } from 'zod';

/**
 * Flattens Zod issues into { "field.path": "first message" } for the error `details`.
 * Issues about the whole value (empty path) go under "_".
 */
export const toFieldErrors = (error: z.ZodError): Record<string, string> => {
  const errors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.') || '_';
    errors[key] ??= issue.message; // first message per field
  }
  return errors;
};
