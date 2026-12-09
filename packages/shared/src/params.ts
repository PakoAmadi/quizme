// Strict: "05", "1e3", " 5", "1.0" are rejected (z.coerce.number() would accept them)
import {z} from "zod";

export const Id = z
  .string()
  .regex(/^[1-9]\d{0,15}$/, 'Must be a positive integer')
  .transform(Number)
  .pipe(z.number().int().max(Number.MAX_SAFE_INTEGER));

export const IdParams = z.object({ id: Id });