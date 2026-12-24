/** The errors that the API gives, which say their kind. */
import type { BrisaError } from "../api/brisa";

type Kind = BrisaError["kind"];

export const problem = (kind: Kind, message: string): BrisaError => Object.assign(new Error(message), { kind });
export const isBrisaError = (error: unknown): error is BrisaError => error instanceof Error && "kind" in error;

/** What the core says when a file is not there. */
const GONE = /os error [23]\b|No such file|cannot find the (file|path)/i;

/** Any failure as one of the API's: the core gives plain text. */
export function asProblem(error: unknown): BrisaError {
  if (isBrisaError(error)) return error;
  if (error instanceof Error && error.name === "AbortError") return Object.assign(error, { kind: "cancelled" as const });
  const text = error instanceof Error ? error.message : typeof error === "object" && error ? JSON.stringify(error) : String(error);
  return problem(GONE.test(text) ? "not-found" : "failed", text);
}

/** Waits for the core, with the API's errors. */
export const asked = <T,>(answer: Promise<T>): Promise<T> => answer.catch((error) => {
  throw asProblem(error);
});
