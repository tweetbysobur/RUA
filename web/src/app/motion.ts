/**
 * Match cuts with the View Transitions API. The card or row for one mandate,
 * agent or payment becomes its detail header, and back again. Nothing else
 * animates. Without the API, or with reduced motion, screens change at once.
 */
const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

const inView = (el: Element) => {
  const r = el.getBoundingClientRect();
  return r.height > 0 && r.bottom > 0 && r.top < window.innerHeight;
};

const find = (key: string) => Array.from(document.querySelectorAll<HTMLElement>(`#view [data-entity="${CSS.escape(key)}"]`)).find(inView);

let named: HTMLElement[] = [];
function name(el: HTMLElement) {
  el.style.viewTransitionName = "entity";
  named = [el];
  el.querySelectorAll<HTMLElement>("[data-part]").forEach((part) => {
    part.style.viewTransitionName = `entity-${part.dataset.part}`;
    named.push(part);
  });
}
function unname() {
  named.forEach((el) => (el.style.viewTransitionName = ""));
  named = [];
}

let running = 0;

/** `update` must draw the new screen synchronously, including its scroll position. */
export function matchCut(keys: (string | null)[], update: () => void) {
  unname();
  const key = reduced.matches || !document.startViewTransition ? null : keys.find((k) => k && find(k));
  if (!key) return update();
  name(find(key)!);
  const run = ++running;
  const transition = document.startViewTransition(() => {
    unname();
    update();
    const target = find(key);
    if (target) name(target);
    else transition.skipTransition();
  });
  transition.finished.finally(() => run === running && unname());
  // A skipped transition rejects `ready`. That is expected.
  transition.ready.catch(() => {});
}
