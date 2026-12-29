/** The RUA shopper: the hooded traveller of the landing artwork, with the logo for a face. */
import { INK } from "./scene";

const HOOD = "M0-112C-20-110-27-90-26-72-25-58-14-52 0-52S25-58 26-72C27-90 20-110 0-112Z";
const face = `<circle cy="-78" r="17" fill="#b5841a" stroke="#fdfbf4" stroke-width="2"/><path d="M-6.5-77.5v1a6.5 6.5 0 0 0 13 0v-1M-7.5-84.5h15" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/>`;

/** The whole figure. (x, y) is between the feet and `size` is its height. */
export const mascot = (x: number, y: number, size: number) =>
  `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${(size / 112).toFixed(3)})"><path d="M0 0 84-18 104-11 34 3Z" fill="${INK}" opacity=".45"/><path d="M-18-60C-28-40-32-18-32 0c10 4 20 2 32 2s22 2 32-2c0-18-4-40-14-60Z" fill="${INK}"/><path d="M-6-50-11 0M9-50 15 0" stroke="#fdfbf4" stroke-width="1.2" opacity=".35"/><path d="M41 3 37-100" stroke="${INK}" stroke-width="4.5" stroke-linecap="round"/><path d="M16-48 38-38" stroke="${INK}" stroke-width="9" stroke-linecap="round"/><circle cx="38.500" cy="-38" r="4.500" fill="#d4a537" stroke="${INK}" stroke-width="1.500"/><path d="${HOOD}" fill="${INK}"/>${face}</g>`;

/** Head only, for beside an answer. */
export const mascotHead = () => `<svg class="mascot-head" viewBox="-30 -116 60 66" width="36" height="36" aria-hidden="true" focusable="false"><path d="${HOOD}" fill="${INK}"/>${face}</svg>`;
