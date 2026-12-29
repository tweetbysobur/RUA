/**
 * Some wallets, Albedo among them, ask in a window of their own. Their code
 * never answers when the browser blocks that window or the person closes it, so
 * the page would wait forever. This watches the window and says what happened.
 */
export class WalletWindowError extends Error {}

const BLOCKED = "Your browser blocked the wallet's window. Allow pop-ups for this site, then press the button again.";
const CLOSED = "The wallet's window was closed before you confirmed. Nothing was sent.";
const STOPPED = "You cancelled. Nothing was sent.";

let waiting: { win: Window | null; stop: () => void } | null = null;

/** Runs `ask`, which may open a window at once, and ends with an error if that window is blocked or closed. */
export function throughWindow<T>(ask: () => Promise<T>): Promise<T> {
  const open = window.open;
  let opened: Window | null | undefined;
  window.open = (...args) => {
    // A window left open from before is replaced, or it could stay hidden behind this one.
    waiting?.win?.close();
    return (opened = open.apply(window, args));
  };
  let answer: Promise<T>;
  try {
    answer = ask();
  } finally {
    window.open = open;
  }
  if (opened === null) {
    answer.catch(() => {});
    return Promise.reject(new WalletWindowError(BLOCKED));
  }
  const win = opened ?? null;
  win?.focus();
  return new Promise<T>((resolve, reject) => {
    let closedFor = 0;
    const timer = win && setInterval(() => (win.closed && ++closedFor > 3 ? end(() => reject(new WalletWindowError(CLOSED))) : undefined), 400);
    const mine = {
      win,
      stop: () => {
        win?.close();
        end(() => reject(new WalletWindowError(STOPPED)));
      },
    };
    const end = (settle: () => void) => {
      if (timer) clearInterval(timer);
      if (waiting === mine) waiting = null;
      settle();
    };
    waiting = mine;
    answer.then((v) => end(() => resolve(v)), (e) => end(() => reject(e)));
  });
}

/** Stops waiting for the wallet. False when it has already answered. */
export function stopWaiting(): boolean {
  if (!waiting) return false;
  waiting.stop();
  return true;
}
