/** Reads that can hang. No DOM, so it is unit tested. */

/** How long one read may take before it counts as failed. */
export const READ_MS = 20_000;

/** Settles with the promise, or fails with `message` once `ms` have passed. */
export function within<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error(message)), ms)));
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/** Runs `task`, and once more if it fails. The second failure is the one reported. */
export async function twice<T>(task: () => Promise<T>, onRetry: () => void = () => {}): Promise<T> {
  try {
    return await task();
  } catch {
    onRetry();
    return task();
  }
}

/** A chain read with a time limit and one retry. Only for reads: a repeated send could pay twice. */
export const readChain = <T>(task: () => Promise<T>, onRetry?: () => void, ms = READ_MS): Promise<T> =>
  twice(() => within(task(), ms, `Stellar testnet did not answer in ${Math.round(ms / 1000)} seconds.`), onRetry);
