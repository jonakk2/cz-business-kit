/** Error value returned by the `parse*` functions. `code` is stable, `message` is for humans. */
export interface KitError<Code extends string = string> {
  readonly code: Code;
  readonly message: string;
}

/** Validation never throws: a wrong identifier is an ordinary value, not an exception. */
export type Result<T, Code extends string = string> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: KitError<Code> };

export function ok<T>(value: T): { readonly ok: true; readonly value: T } {
  return { ok: true, value };
}

export function fail<Code extends string>(
  code: Code,
  message: string,
): { readonly ok: false; readonly error: KitError<Code> } {
  return { ok: false, error: { code, message } };
}

/** Thrown by {@link unwrap} and by the builder functions, which take data your own code produced. */
export class KitException extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'KitException';
    this.code = code;
  }
}

/** Returns the parsed value or throws a {@link KitException}. */
export function unwrap<T>(result: Result<T>): T {
  if (result.ok) return result.value;
  throw new KitException(result.error.code, result.error.message);
}
