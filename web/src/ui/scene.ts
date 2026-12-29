/**
 * The dunes and the gate, drawn as SVG in the style of the landing artwork.
 * A seed picks the dunes, so one policy commitment always gives one landscape.
 * Decorative: whatever a scene shows is also written next to it.
 */
export interface Scene {
  seed: string;
  width: number;
  height: number;
  /** "open" lets the path through, "shut" bars it. Leave out for dunes only. */
  gate?: "open" | "shut";
  /** Where the gate stands, 0 to 1 across. */
  gateAt?: number;
  /** How far the traveller has walked to the gate, 0 to 1. */
  walker?: number;
  /** Slides the world sideways, so neighbouring panels join up. */
  offset?: number;
  /** Extra SVG placed on the ground. (x, y) is where it stands. */
  prop?: (ground: (x: number) => number) => string;
  /** Leaves the sky clear so the scene can sit on any surface. */
  sky?: boolean;
  /** Draws the nearest dune alone: sand to stand something in. */
  near?: boolean;
}

export const INK = "#16140f";
const GOLD = "#d4a537";
const WOOD = "#a06b00";
const PAPER = "#fdfbf4";
const LAYERS = ["#f1e3b8", "#e2c471", GOLD] as const;

/** FNV-1a, then a small generator. Enough to tell two commitments apart. */
function random(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822519) + 0x6d2b79f5;
    h = Math.imul(h ^ (h >>> 13), 3266489917);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
}

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const n = (v: number) => String(Math.round(v * 10) / 10);

interface Ridge {
  base: number;
  height: number;
  length: number;
  phase: number;
  crest: number;
}

/** A dune: a long windward slope, a crest, a short slip face. */
function dune(r: Ridge, x: number) {
  const u = x / r.length + r.phase + 0.12 * Math.sin((x / r.length) * 2.1 + r.phase * 9);
  const p = u - Math.floor(u);
  const up = p < r.crest;
  const t = up ? p / r.crest : (1 - p) / (1 - r.crest);
  return { y: r.base - r.height * (up ? t ** 1.5 : t ** 1.2), slip: !up, t };
}

export function scene(s: Scene): string {
  const { width: w, height: h, offset = 0 } = s;
  const rand = random(s.seed);
  const ridge = (base: number, height: number, length: number): Ridge => ({
    base: base * h,
    height: height * h * (0.75 + rand() * 0.5),
    length: length * h * (0.8 + rand() * 0.5),
    phase: rand(),
    crest: 0.62 + rand() * 0.16,
  });
  const ridges = [ridge(0.6, 0.2, 1.5), ridge(0.7, 0.28, 2), ridge(0.86, 0.1, 2.8)];
  const top = (i: number, x: number) => dune(ridges[i]!, x + offset).y;
  const ground = (x: number) => top(2, x);

  // The wall and its gate.
  const gx = (s.gateAt ?? 0.72) * w;
  const door = h * 0.13;
  const tower = h * 0.1;
  const foot = ground(gx) + h * 0.04;
  const wallTop = foot - h * 0.26;
  const towerTop = foot - h * 0.44;
  const wall = (x: number, y: number) => {
    if (!s.gate || y > Math.max(foot, ground(x))) return false;
    const d = Math.abs(x - gx);
    if (d < door) return y > towerTop + h * 0.05 && y < foot - h * 0.3;
    return d < door + tower ? y > towerTop : y > wallTop;
  };

  // Halftone: ink dots on a turned grid, grouped by size so the markup stays small.
  const pitch = 3.6;
  const sizes: string[] = ["", "", "", "", "", ""];
  for (let a = 0; a * pitch < w + h; a++) {
    for (let b = Math.floor(-h / pitch); b * pitch < w; b++) {
      const x = ((a + b) * pitch) / Math.SQRT2;
      const y = ((a - b) * pitch) / Math.SQRT2;
      if (x < 0 || x > w || y < 0 || y > h) continue;
      let ink = 0;
      const nearest = y > ground(x) ? 2 : s.near ? -1 : wall(x, y) ? 3 : y > top(1, x) ? 1 : y > top(0, x) ? 0 : -1;
      if (nearest === 3) {
        // The sun is on the left, so each tower shades the wall to its right.
        const shade = x - gx - door - tower;
        ink = 0.17 + (shade > 0 && shade < h * 0.07 ? 0.45 : 0);
      } else if (nearest >= 0) {
        const r = ridges[nearest]!;
        const depth = y - top(nearest, x);
        const face = dune(r, x + offset - depth * 0.55);
        const strength = [0.3, 0.62, 0.7][nearest]!;
        ink = face.slip ? strength * (0.45 + 0.55 * face.t) : 0.06 + 0.12 * (1 - face.t) * strength;
        if (nearest === 2) ink += 0.16 * clamp((y - h * 0.86) / (h * 0.14));
      }
      const size = Math.round(clamp(ink) * 6) - 1;
      if (size >= 0) sizes[Math.min(size, 5)] += `M${n(x)} ${n(y)}h0`;
    }
  }
  const dots = sizes.map((d, i) => (d ? `<path d="${d}" stroke-width="${n(pitch * (0.32 + i * 0.155))}"/>` : "")).join("");

  const area = (i: number) => {
    let d = `M0 ${h}`;
    for (let x = 0; x <= w; x += 4) d += `L${x} ${n(top(i, x))}`;
    return `<path d="${d}L${w} ${n(top(i, w))}V${h}Z" fill="${LAYERS[i]}"/>`;
  };

  let gate = "";
  let path = "";
  let person = "";
  if (s.gate) {
    // The road runs along the foreground and turns up to the gate.
    const y = h * 0.95;
    path = `<path d="M0 ${n(y)}C${n(gx * 0.55)} ${n(y)} ${n(gx - door)} ${n(y)} ${n(gx)} ${n(foot - 2)}" fill="none" stroke="${PAPER}" stroke-width="${n(h * 0.085)}"/>`;
    const left = gx - door;
    const rise = foot - h * 0.3;
    // The way through, then two leaves in front of it. components.css swings them.
    const leaf = (x: number, side: "l" | "r") =>
      `<g class="leaf ${side}"><rect x="${n(x)}" y="${n(rise)}" width="${n(door)}" height="${n(foot - rise)}" fill="${WOOD}"/><path d="M${n(x + door / 3)} ${n(rise)}V${n(foot)}M${n(x + (door * 2) / 3)} ${n(rise)}V${n(foot)}M${n(gx)} ${n(rise)}V${n(foot)}" stroke="${GOLD}" stroke-width=".7" opacity=".55"/></g>`;
    gate = `<g class="gate ${s.gate}"><rect x="${n(left)}" y="${n(rise)}" width="${n(door * 2)}" height="${n(foot - rise)}" fill="${PAPER}"/><path d="M${n(left)} ${n(foot)}L${n(gx - 2)} ${n(rise + h * 0.12)}h4L${n(gx + door)} ${n(foot)}Z" fill="${LAYERS[1]}"/>${leaf(left, "l")}${leaf(gx, "r")}<rect class="bar" x="${n(left + 1.5)}" y="${n(foot - h * 0.18)}" width="${n(door * 2 - 3)}" height="${n(h * 0.045)}" fill="${GOLD}"/></g>`;
    if (s.walker !== undefined) {
      const at = clamp(s.walker);
      const end = gx - door * 1.7;
      const x = h * 0.12 + (end - h * 0.12) * at;
      person = `<g class="walker">${traveller(x, y + 1 - h * 0.02 * at, h * 0.3)}</g>`;
    }
  }
  const sky = s.sky === false || s.near ? "" : `<rect width="${w}" height="${h}" fill="${PAPER}"/>`;
  // Wall in one flat tone behind the dots.
  const stone = s.gate
    ? `<path d="M0 ${n(wallTop)}H${n(gx - door - tower)}V${n(towerTop)}H${n(gx - door)}V${n(towerTop + h * 0.05)}H${n(gx + door)}V${n(towerTop)}H${n(gx + door + tower)}V${n(wallTop)}H${w}V${h}H0Z" fill="#e6cb80"/>`
    : "";
  let courses = "";
  if (s.gate) {
    const brick = h * 0.13;
    const course = h * 0.052;
    for (let row = 1; foot - row * course > towerTop; row++) {
      const y = foot - row * course;
      for (let x = -((offset + (row % 2) * brick * 0.5) % brick); x < w; x += brick) {
        if ([0, 0.4, 0.8].every((f) => wall(x + brick * f, y + 1) && wall(x + brick * f, y + course - 1))) courses += `M${n(x)} ${n(y)}h${n(brick * 0.8)}m0 0v${n(course)}`;
      }
    }
    courses = `<path d="${courses}" stroke="${INK}" stroke-width=".6" opacity=".5" fill="none"/>`;
  }
  return `<svg class="scene" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">${sky}${s.near ? "" : area(0) + area(1)}${stone}${courses}${area(2)}<g stroke="${INK}" stroke-linecap="round" fill="none">${dots}</g>${path}${gate}${s.prop?.(ground) ?? ""}${person}</svg>`;
}

/** The hooded traveller from the landing artwork. (x, y) is between the feet. */
export function traveller(x: number, y: number, size: number): string {
  return `<g transform="translate(${n(x)} ${n(y)}) scale(${Math.round(size * 10) / 1000})"><path d="M4 0 60 -14 78 -9 30 0Z" fill="${INK}" opacity=".45"/><path d="M-11 0h6l3-28h4L6 0h6l3-22-2-32-5-18C13-90 8-99 0-101-9-99-13-90-9-73l-7 21-4 31 8 2Z" fill="${INK}"/><path d="M27 1 23-92M8-66 24-56" stroke="${INK}" stroke-width="4" stroke-linecap="round"/></g>`;
}

// ----- Things that stand in the dunes. (x, y) is where each touches the sand. -----

/** A stone tablet with its rules blanked out and a gold seal: a policy commitment. */
export const tablet = (x: number, y: number, k = 1) =>
  `<g transform="translate(${n(x)} ${n(y)}) scale(${k})"><path d="M24 2 74-10 82-4 26 5Z" fill="${INK}" opacity=".45"/><path d="M-26 4V-60a26 22 0 0 1 52 0V4Z" fill="${PAPER}" stroke="${INK}" stroke-width="2"/>${["-56h30", "-46h22", "-36h27"].map((d) => `<path class="rule" d="M-15${d}" stroke="${INK}" stroke-width="5"/>`).join("")}<g class="seal"><circle cy="-14" r="10" fill="${GOLD}" stroke="${INK}" stroke-width="2"/><path d="M-4.5-17.5h9M-4-13a4 4 0 0 0 8 0" stroke="${INK}" stroke-width="1.8" fill="none" stroke-linecap="round"/></g></g>`;

/** A key, with a white edge so it reads on any ground. A proof opens the gate once. */
export const key = (x: number, y: number, k = 1) =>
  `<g transform="translate(${n(x)} ${n(y)}) scale(${k})" fill="none" stroke="${INK}"><path d="M0 0h46M30 0v13M40 0v11" stroke="${PAPER}" stroke-width="11"/><circle cx="-11" r="11" fill="${PAPER}" stroke="${PAPER}" stroke-width="11"/><path d="M0 0h44M30 0v11M40 0v9" stroke-width="6"/><circle cx="-11" r="11" stroke-width="6"/><path d="M0 0h44M30 0v11M40 0v9" stroke="${GOLD}" stroke-width="2.5"/><circle cx="-11" r="11" stroke="${GOLD}" stroke-width="2.5"/></g>`;

export const coin = (x: number, y: number, r: number) =>
  `<g transform="translate(${n(x)} ${n(y)})"><circle r="${n(r)}" fill="${GOLD}" stroke="${INK}" stroke-width="1.5"/><circle r="${n(r * 0.68)}" fill="none" stroke="${INK}" stroke-width=".8"/></g>`;

/** The bowl from the mark, holding coins. */
export const bowl = (x: number, y: number, k = 1) =>
  `<g transform="translate(${n(x)} ${n(y)}) scale(${k})"><path d="M26 2 84-10 92-4 30 5Z" fill="${INK}" opacity=".45"/>${coin(-14, -38, 10)}${coin(14, -38, 10)}${coin(0, -46, 10)}<path d="M-34-34h68C34-10 20 2 0 2S-34-10-34-34Z" fill="${PAPER}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/><path d="M-27-27C-25-14-16-6-4-5" stroke="${GOLD}" stroke-width="2.5" fill="none" stroke-linecap="round"/></g>`;

/** A watchtower with a bell. */
export const watchtower = (x: number, y: number, k = 1) =>
  `<g transform="translate(${n(x)} ${n(y)}) scale(${k})"><path d="M18 2 92-14 98-7 22 5Z" fill="${INK}" opacity=".45"/><path d="M-20 4-15-62h30L20 4Z" fill="${LAYERS[1]}" stroke="${INK}" stroke-width="1.5"/><path d="M4 4 7-62h8L20 4Z" fill="${INK}" opacity=".8"/><path d="M-17-92v30M17-92v30" stroke="${INK}" stroke-width="3"/><path d="M-24-90 0-108 24-90Z" fill="${INK}"/><path d="M-22-62h44" stroke="${INK}" stroke-width="4"/><path d="M-8-69c3-4 2-15 8-15s5 11 8 15Z" fill="${GOLD}" stroke="${INK}" stroke-width="1.5"/></g>`;
