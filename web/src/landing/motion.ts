/**
 * Motion on the landing page. Headings and cards arrive once, the first time
 * they are on screen, and each drawing acts out the sentence next to it. The
 * page is complete without any of this: with reduced motion nothing here runs.
 */
const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

export const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

interface Step {
  /** Which parts move, in the order they start. */
  part: string;
  frames: Keyframe[];
  at: number;
  ms: number;
  /** Time between one part and the next. */
  gap?: number;
  ease?: "arrive" | "travel" | "even";
}

const centre = (el: Element, part: string) => {
  const box = el.querySelector<SVGGraphicsElement>(part)!.getBBox();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
/** A walk: steps up and down while moving forward. */
const walk = (from: number, steps: number): Keyframe[] => Array.from({ length: steps + 1 }, (_, i) => ({ transform: `translate(${from * (1 - i / steps)}px, ${i % 2 ? -1.6 : 0}px)` }));
const SHUT = { transform: "none" };
const OPEN = { transform: "skewY(34deg) scaleX(0.5)" };
const OPEN_R = { transform: "skewY(-34deg) scaleX(0.5)" };

/** One act for each drawing. The last frame is always the drawing as it stands. */
const acts: Record<string, (el: Element) => Step[]> = {
  /** The rules are blanked out one by one, then sealed. */
  terms: () => [
    { part: ".rule", frames: [{ transform: "scaleX(0)" }, { transform: "none" }], at: 460, ms: 260, gap: 130 },
    { part: ".seal", frames: [{ transform: "scale(2.2)", opacity: 0 }, { transform: "none", opacity: 1 }], at: 960, ms: 220 },
  ],
  /** A key opens the gate and is used up. The next payment needs a new one. */
  proofs: (el) => {
    const key = centre(el, ".key");
    const gate = centre(el, ".gate");
    const there = `translate(${gate.x - key.x}px, ${gate.y - key.y}px) scale(0.6)`;
    return [
      {
        part: ".key",
        frames: [
          { transform: "none", easing: token("--ease-move") },
          { transform: there, offset: 0.42, easing: token("--ease") },
          { transform: `${there} rotate(90deg)`, opacity: 1, offset: 0.54 },
          { transform: `${there} rotate(90deg)`, opacity: 0, offset: 0.62, easing: "steps(1, end)" },
          { transform: "none", opacity: 0, offset: 0.84, easing: token("--ease") },
          { transform: "none", opacity: 1 },
        ],
        at: 420,
        ms: 1700,
        ease: "even",
      },
      { part: ".bar", frames: [{ opacity: 1 }, { opacity: 0 }], at: 1340, ms: 120 },
      { part: ".leaf.l", frames: [SHUT, OPEN], at: 1400, ms: 520, ease: "travel" },
      { part: ".leaf.r", frames: [SHUT, OPEN_R], at: 1400, ms: 520, ease: "travel" },
    ];
  },
  /** The gate shuts before the traveller reaches it, and the bar drops. */
  stop: () => [
    { part: ".walker", frames: walk(-64, 10), at: 420, ms: 1100, ease: "even" },
    { part: ".leaf.l", frames: [OPEN, SHUT], at: 760, ms: 420, ease: "travel" },
    { part: ".leaf.r", frames: [OPEN_R, SHUT], at: 760, ms: 420, ease: "travel" },
    { part: ".bar", frames: [{ transform: "translateY(-14px)", opacity: 0 }, { transform: "none", opacity: 1 }], at: 1180, ms: 200 },
  ],
  /** Two payments go through. The third runs into the wall and shows by how much it was over. */
  limit: () => [
    { part: ".sent", frames: [{ transform: "scaleX(0)" }, { transform: "none" }], at: 200, ms: 420, gap: 240 },
    {
      part: ".refused",
      frames: [{ clipPath: "inset(-2px 100% -2px -2px)", easing: token("--ease-move") }, { clipPath: "inset(-2px 17% -2px -2px)", offset: 0.55 }, { clipPath: "inset(-2px 17% -2px -2px)", offset: 0.72, easing: token("--ease") }, { clipPath: "inset(-2px)" }],
      at: 820,
      ms: 1100,
      ease: "even",
    },
    { part: ".limit", frames: [{ transform: "none" }, { transform: "translateX(4px)" }, { transform: "translateX(-2px)" }, { transform: "none" }], at: 1400, ms: 200 },
    { part: ".verdict", frames: [{ opacity: 0 }, { opacity: 1 }], at: 1440, ms: 160 },
  ],
  /** The command types itself in. */
  type: () => [{ part: "code", frames: [{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0)" }], at: 360, ms: 560, ease: "even" }],
};

/** Enough is on screen to follow it: most of the card, or half the window when the card is taller than that. */
const arrived = ({ intersectionRatio, intersectionRect, rootBounds }: IntersectionObserverEntry) => intersectionRatio >= 0.6 || intersectionRect.height >= rootBounds!.height / 2;

/** Sets every act to its first frame and plays it when it comes on screen. */
export function stage(root: HTMLElement) {
  if (reduced()) return;
  root.classList.add("moving");
  const easing = { arrive: token("--ease"), travel: token("--ease-move"), even: "linear" };
  const waiting = new Map<Element, Animation[]>();
  root.querySelectorAll<HTMLElement>("[data-act]").forEach((el) => {
    const steps = acts[el.dataset.act!]!(el);
    const list = steps.flatMap((s) =>
      Array.from(el.querySelectorAll(s.part)).map((part, i) => {
        const a = part.animate(s.frames, { delay: s.at + i * (s.gap ?? 0), duration: s.ms, easing: easing[s.ease ?? "arrive"], fill: "backwards" });
        a.pause();
        return a;
      }),
    );
    waiting.set(el, list);
  });
  const watch = new IntersectionObserver(
    (entries) =>
      entries.forEach((entry) => {
        if (!arrived(entry)) return;
        const { target } = entry;
        watch.unobserve(target);
        target.classList.add("seen");
        waiting.get(target)?.forEach((a) => a.play());
      }),
    { rootMargin: "0px 0px -15% 0px", threshold: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6] },
  );
  root.querySelectorAll("h2, [data-act], .rise").forEach((el) => watch.observe(el));
  // Paper shows the finished page.
  window.addEventListener("beforeprint", () => {
    root.classList.remove("moving");
    waiting.forEach((list) => list.forEach((a) => a.finish()));
  });
}

/** A tab panel comes in from the side you moved towards. */
export function pan(panel: HTMLElement, forward: boolean) {
  if (reduced()) return;
  panel.animate({ transform: [`translateX(${forward ? 36 : -36}px)`, "none"], opacity: [0, 1] }, { duration: 280, easing: token("--ease") });
}
