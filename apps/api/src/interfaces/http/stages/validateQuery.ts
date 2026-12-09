import type {Stage} from "../types.ts";
import {z} from "zod";
import {ValidationError} from "../errors.ts";
import {toFieldErrors} from "../zodErrors.ts";

const toObject = (params: URLSearchParams): Record<string, string> => {
  const out: Record<string, string> = {};
  params.forEach((value, key) => {
    out[key] ??= value; // ?a=1&a=2 → first value wins
  });
  return out;
};

export const validateQuery =
  <S extends z.ZodType>(schema: S): Stage<object, { query: z.output<S> }> =>
    (_req, _res, route) => {
      const result = schema.safeParse(toObject(route.query));
      if (!result.success) throw new ValidationError(toFieldErrors(result.error));
      return { query: result.data };
    };