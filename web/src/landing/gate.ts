/**
 * The way from the landing page into the dashboard. The page rushes at the gate
 * you can see, its doors fill the screen, and they open once the dashboard is
 * ready behind them. The download hides behind shut doors.
 */
export const INK = "#16140f";
const WOOD = "#b5841a";
export const STONE = "#e6cb80";

type Side = "l" | "r";

/** Ink dots on a turned grid, like the printed artwork. */
function print(x: number, y: number, w: number, h: number, pitch: number, size: number) {
  let d = "";
  for (let row = 0; row * pitch < h; row++) for (let col = 0; col * pitch * 2 < w; col++) d += `M${x + col * pitch * 2 + (row % 2 ? pitch * 1.5 : pitch / 2)} ${y + row * pitch + pitch / 2}h0`;
  return `<path d="${d}" stroke="${INK}" stroke-width="${size}" stroke-linecap="round"/>`;
}

/** Half of the gate in the artwork. The pair is 100 wide and 98 tall, or taller, with the extra planks at the top. */
export function leaf(side: Side, bar?: string, tall = 98) {
  const x = side === "l" ? 0 : 50;
  const from = tall - 98;
  const planks = (side === "l" ? [9, 19.5, 29.5, 40] : [60, 70, 80.5, 90]).map((at) => `M${at} 0V${tall}`).join("");
  const beam = bar ? `<path d="M${x} ${from + 46}h50v10.5h-50Z" fill="${bar}"/><path d="M${x} ${from + 46}h50" stroke="#d4a537"/>` : "";
  return `<rect x="${x}" width="50" height="${tall}" fill="${WOOD}"/><g opacity=".4">${print(x, 0, 50, tall, 2.5, 2.1)}</g><path d="${planks}" stroke="${INK}"/><path d="M${x} ${from + 20.5}h50M${x} ${from + 82}h50" stroke="${INK}" stroke-width="7"/>${beam}<path d="M50 0V${tall}" stroke="${INK}" stroke-width="3.4"/>`;
}

/** Stone blocks: rows of joints, every other row shifted by half a block. */
function blocks(x: number, y: number, w: number, h: number) {
  let d = "";
  for (let row = 0; row * 8 < h; row++) {
    d += `M${x} ${y + row * 8}h${w}`;
    for (let at = row % 2 ? 8 : 16; at < w; at += 16) d += `M${x + at} ${y + row * 8}v8`;
  }
  return `<path d="${d}" stroke="${INK}" stroke-width=".7" opacity=".55" fill="none"/>`;
}
const tower = (x: number) =>
  `<path d="M${x - 4} 30V4h11v9h9V4h18v9h9V4h11v26Z" fill="${STONE}" stroke="${INK}"/><rect x="${x}" y="30" width="50" height="180" fill="${STONE}" stroke="${INK}"/>${print(x + 1, 31, 48, 178, 2.6, 0.9)}${blocks(x, 30, 50, 180)}`;

/** The gate at the end of the page, standing in the wall that carries the text. */
export const gatehouse = `<svg class="gatehouse" viewBox="0 0 280 210" aria-hidden="true" focusable="false">
  <rect x="50" y="26" width="180" height="184" fill="${STONE}" stroke="${INK}"/>${blocks(50, 26, 180, 24)}
  <g class="gate-door" transform="translate(55 43.4) scale(1.7)">${leaf("l", "#d4a537")}${leaf("r", "#d4a537")}</g>${tower(4)}${tower(226)}
</svg>`;

interface Box {
  x: number;
  y: number;
  width: number;
}

/** Where the gate is drawn in the hero artwork, in the pixels of each picture. */
const ARTWORK = {
  wide: { width: 1920, height: 1200, x: 963.5, y: 932, door: 167 },
  phone: { width: 780, height: 1456, x: 384, y: 1134, door: 142 },
};

/** The hero picture covers its box from the bottom centre, so the gate can be worked out from the box. */
function inArtwork(img: HTMLImageElement): Box {
  const box = img.getBoundingClientRect();
  const art = window.matchMedia("(max-width: 640px)").matches ? ARTWORK.phone : ARTWORK.wide;
  const k = Math.max(box.width / art.width, box.height / art.height);
  return { x: box.x + box.width / 2 + (art.x - art.width / 2) * k, y: box.bottom + (art.y - art.height) * k, width: art.door * k };
}

/** The gate nearest the middle of the screen, by its centre, or null when none is in view. */
function inView(page: HTMLElement): Box | null {
  const built = page.querySelector(".gate-door")!.getBoundingClientRect();
  const middle = window.innerHeight / 2;
  const seen = [inArtwork(page.querySelector<HTMLImageElement>(".hero-art")!), { x: built.x + built.width / 2, y: built.y + built.height / 2, width: built.width }].filter((g) => g.width > 0 && g.y > 0 && g.y < window.innerHeight);
  return seen.sort((a, b) => Math.abs(a.y - middle) - Math.abs(b.y - middle))[0] ?? null;
}

const CRASH_MS = 600;
const CLOSE_MS = 340;
const OPEN_MS = 520;
const OPEN_ANGLE = 100;

export interface Gate {
  /** Settles when the doors cover the screen. */
  shut: Promise<void>;
  /** Opens the doors on whatever is now behind them. */
  open(): void;
}

export function shut(page: HTMLElement): Gate {
  const root = document.documentElement;
  const move = getComputedStyle(root).getPropertyValue("--ease-move");
  const cover = document.createElement("div");
  cover.className = "gateway";
  cover.setAttribute("aria-hidden", "true");
  // The bar is the deep gold here, because it carries words.
  const half = (side: Side) => `<svg class="${side}" viewBox="${side === "l" ? 0 : 50} 0 50 98">${leaf(side, "#a06b00")}</svg>`;
  cover.innerHTML = `<div>${half("l")}${half("r")}<p>Loading the dashboard</p></div>`;
  // The page stops scrolling. Keep the scrollbar's room, so nothing shifts when it goes.
  root.style.setProperty("--scrollbar", `${window.innerWidth - root.clientWidth}px`);
  root.classList.add("crossing");
  document.body.append(cover);
  const door = cover.firstElementChild as HTMLElement;
  const leaves = Array.from(cover.querySelectorAll("svg"));
  const turned = (i: number, angle: number) => `rotateY(${i ? -angle : angle}deg)`;

  const running: Animation[] = [];
  const from = inView(page);
  if (from) {
    // Both move by the same amounts about the same point, so the doors stay on the gate in the picture.
    const to = door.getBoundingClientRect();
    const k = to.width / from.width;
    const dx = to.x + to.width / 2 - from.x;
    const dy = to.y + to.height / 2 - from.y;
    const at = page.getBoundingClientRect();
    page.style.transformOrigin = `${from.x - at.x}px ${from.y - at.y}px`;
    const timing: KeyframeAnimationOptions = { duration: CRASH_MS, easing: move, fill: "both" };
    running.push(
      page.animate({ transform: ["translate(0px, 0px) scale(1)", `translate(${dx}px, ${dy}px) scale(${k})`] }, timing),
      door.animate({ transform: [`translate(${-dx}px, ${-dy}px) scale(${1 / k})`, "translate(0px, 0px) scale(1)"] }, timing),
      door.animate({ opacity: [0, 1] }, { duration: CRASH_MS * 0.45, fill: "both" }),
    );
  } else {
    // No gate on screen: the doors swing shut over the page.
    running.push(...leaves.map((l, i) => l.animate({ transform: [turned(i, OPEN_ANGLE), "rotateY(0deg)"] }, { duration: CLOSE_MS, easing: move, fill: "both" })));
  }

  const done = Promise.allSettled(running.map((a) => a.finished)).then(() => cover.classList.add("wait"));
  return {
    shut: done.then(() => {}),
    open() {
      void done.then(() => {
        running.forEach((a) => a.cancel());
        page.style.transformOrigin = "";
        root.classList.remove("crossing");
        cover.className = "gateway open";
        const timing: KeyframeAnimationOptions = { duration: OPEN_MS, easing: move, fill: "both" };
        const swing = leaves.map((l, i) => l.animate({ transform: ["rotateY(0deg)", turned(i, OPEN_ANGLE)] }, timing));
        door.animate({ transform: ["scale(1)", "scale(1.3)"] }, timing);
        document.querySelector("#app:not([hidden])")?.animate({ transform: ["scale(0.94)", "scale(1)"] }, { duration: OPEN_MS, easing: move });
        void swing[0]!.finished.finally(() => cover.remove());
      });
    },
  };
}
