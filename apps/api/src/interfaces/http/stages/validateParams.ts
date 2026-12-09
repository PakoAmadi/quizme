// stages/validateParams.ts
import type { z } from 'zod';
import type {Stage} from "../types.ts";
import {ValidationError} from "../errors.ts";
import {toFieldErrors} from "../zodErrors.ts";

export const validateParams =
  <S extends z.ZodType>(schema: S): Stage<object, { params: z.output<S> }> =>
    (_req, _res, route) => {
      const result = schema.safeParse(route.params);
      if (!result.success) throw new ValidationError(toFieldErrors(result.error));
      return { params: result.data };
    };