/** Requests to Stellar that get lost on the way. No DOM, so it is unit tested. */

export const UNREACHABLE = "Your browser could not reach Stellar testnet. Check your internet connection, then try again.";
export const isUnreachable = (err: unknown) => String((err as Error)?.message).includes(UNREACHABLE);

export const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const WAITS = [500, 1500, 3000];

/**
 * A fetch that asks again when a request to `base` is lost. Only reads: a lost
 * send is settled by `send`, because the network may already have it.
 */
export function patient(ask: typeof fetch, base: string, wait = pause): typeof fetch {
  return async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!url.startsWith(base)) return ask(input, init);
    const waits = String(init?.body ?? "").includes('"sendTransaction"') ? [] : WAITS;
    for (let attempt = 0; ; attempt++) {
      try {
        return await ask(input, init);
      } catch (err) {
        if (init?.signal?.aborted) throw err;
        if (attempt >= waits.length) throw new Error(UNREACHABLE);
        await wait(waits[attempt]!);
      }
    }
  };
}

/**
 * Hands one signed transaction to the network. The same transaction can only
 * land once, so a lost send is safe to repeat. After a lost send any other
 * answer than "taken" can mean the first one landed, so the ledger decides.
 */
export async function send(once: () => Promise<{ status: string }>, wait = pause): Promise<void> {
  let lost = false;
  for (let attempt = 0; attempt <= WAITS.length; attempt++) {
    try {
      const { status } = await once();
      if (status === "PENDING" || status === "DUPLICATE" || lost) return;
      if (status !== "TRY_AGAIN_LATER") break;
    } catch (err) {
      if (!isUnreachable(err)) throw err;
      lost = true;
    }
    if (attempt < WAITS.length) await wait(WAITS[attempt]!);
  }
  if (!lost) throw new Error("Testnet did not take the transaction. No money moved. Try again in a minute.");
}
