/** The RUA shopper: the hooded traveller of the landing artwork, with the logo for a face. */
import { INK } from "./scene";

const HOOD = "M0-112C-20-110-27-90-26-72-25-58-14-52 0-52S25-58 26-72C27-90 20-110 0-112Z";
const face = `<circle cy="-78" r="17" fill="#b5841a" stroke="#fdfbf4" stroke-width="2"/><path d="M-6.5-77.5v1a6.5 6.5 0 0 0 13 0v-1M-7.5-84.5h15" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/>`;

/** The whole figure. (x, y) is between the feet and `size` is its height. */
export const mascot = (x: number, y: number, size: number) =>
  `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${(size / 112).toFixed(3)})"><path d="M0 0 84-18 104-11 34 3Z" fill="${INK}" opacity=".45"/><path d="M-18-60C-28-40-32-18-32 0c10 4 20 2 32 2s22 2 32-2c0-18-4-40-14-60Z" fill="${INK}"/><path d="M-6-50-11 0M9-50 15 0" stroke="#fdfbf4" stroke-width="1.2" opacity=".35"/><path d="M41 3 37-100" stroke="${INK}" stroke-width="4.5" stroke-linecap="round"/><path d="M16-48 38-38" stroke="${INK}" stroke-width="9" stroke-linecap="round"/><circle cx="38.500" cy="-38" r="4.500" fill="#d4a537" stroke="${INK}" stroke-width="1.500"/><path d="${HOOD}" fill="${INK}"/>${face}</g>`;

/** Head only, for beside an answer. */
export const mascotHead = () => `<svg class="mascot-head" viewBox="-30 -116 60 66" width="36" height="36" aria-hidden="true" focusable="false"><path d="${HOOD}" fill="${INK}"/>${face}</svg>`;

const GOLD = "#d4a537";
const DEEP = "#b5841a";
const SAND = "#e2c471";
const STONE = "#fdfbf4";
const line = `stroke="${INK}" stroke-width="1.5" stroke-linejoin="round"`;
/** Halftone shade, as in the dunes. */
const dots = `<pattern id="shade" width="3.6" height="3.6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><circle cx="1.8" cy="1.8" r=".8" fill="${INK}"/></pattern>`;
/** One turn of the Greek key, 16 wide and 12 high. */
const KEY = "M0 10.500H13V2.500H4.500V7H8.5";

/** A fluted column standing at `x`. */
const pillar = (x: number) =>
  `<g transform="translate(${x} 0)"><path d="M-7-26V-120H7V-26Z" fill="${STONE}" ${line}/><path d="M1-26V-120H7V-26Z" fill="url(#shade)" opacity=".5"/><path d="M-3.5-28V-118M0-28V-118M3.5-28V-118" stroke="${DEEP}"/><path d="M-10-18v-5h2v-4H8v4h2v5ZM-7-120-10-125v-3h20v3l-3 5Z" fill="${GOLD}" ${line}/></g>`;

/** The mascot in the middle of a small temple. (0, 0) is the middle of its lowest step. */
const temple = () => {
  let frieze = "";
  for (let i = -6; i < 6; i++) frieze += `<path transform="translate(${i * 16 + 0.5} -143)" d="${KEY}"/>`;
  return `<defs>${dots}<clipPath id="arch"><path d="M-40-18V-82a40 40 0 0 1 80 0V-18Z"/></clipPath></defs>
  <path d="M-120 0v-6h8v-6h8v-6H104v6h8v6h8V0Z" fill="${STONE}" ${line}/><path d="M-112-6H112M-104-12H104" ${line}/>
  <path d="M-100-18V-128H100V-18Z" fill="${SAND}"/><path d="M-100-18V-128H100V-18Z" fill="url(#shade)" opacity=".55"/>
  <path d="M-45-18V-82a45 45 0 0 1 90 0V-18Z" fill="${STONE}" ${line}/>
  <g clip-path="url(#arch)"><path d="M-40-18V-130H40V-18Z" fill="${GOLD}"/>${mascot(-2, -17, 92)}</g>
  <path d="M-40-18V-82a40 40 0 0 1 80 0V-18" fill="none" ${line}/>
  ${[-89, -62, 62, 89].map(pillar).join("")}
  <path d="M-104-128V-146H104v18Z" fill="${STONE}" ${line}/><g fill="none" stroke="${DEEP}" stroke-width="1.6">${frieze}</g>
  <path d="M-112-146v-5H112v5Z" fill="${GOLD}" ${line}/><path d="M-110-151 0-194 110-151Z" fill="${STONE}" ${line}/><path d="M-84-155 0-187 84-155Z" fill="${SAND}"/><path d="M0-187 84-155H0Z" fill="url(#shade)" opacity=".55"/>
  <circle cy="-166" r="9.5" fill="${DEEP}" stroke="${STONE}" stroke-width="1.5"/><path d="M-3.7-165.500a3.7 3.7 0 0 0 7.4 0M-4.3-169.700h8.6" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/>`;
};

/** The temple standing on the dunes. */
export const templeOn = (x: number, y: number) => `<g transform="translate(${x} ${y.toFixed(1)})">${temple()}</g>`;

/** The temple alone, at the head of a conversation. */
export const shrine = () => `<svg class="shrine" viewBox="-122 -196 244 198" aria-hidden="true" focusable="false">${temple()}</svg>`;

/** A tall column that stretches to the height of its frame. */
const tall = (side: "west" | "east") =>
  `<div class="column ${side}"><svg viewBox="0 0 56 26"><path d="M4 1h48v7H4ZM8 8h40v5H8ZM12 13h32l-4 12H16Z" fill="${GOLD}" ${line}/></svg><svg class="shaft" viewBox="0 0 56 100" preserveAspectRatio="none"><path d="M14 0H42V100H14Z" fill="#fbf3dc"/><path d="M32 0H42V100H32Z" fill="#f1e3b8"/><path d="M14 0V100M42 0V100" stroke="${INK}" stroke-width="1.5" vector-effect="non-scaling-stroke"/><path d="M19.6 0V100M25.2 0V100M30.8 0V100M36.4 0V100" stroke="${GOLD}" stroke-width="1.5" vector-effect="non-scaling-stroke"/></svg><svg viewBox="0 0 56 26"><path d="M12 1h32v6H12ZM8 7h40v7H8ZM3 14h50v11H3Z" fill="${GOLD}" ${line}/></svg></div>`;

/** What frames a conversation: a Greek key along the top and a column on each side. */
export const hall = () =>
  `<div class="hall" aria-hidden="true"><svg class="frieze" width="100%" height="16"><defs><pattern id="key" width="16" height="16" patternUnits="userSpaceOnUse"><path transform="translate(0 1.5)" d="${KEY}M13 10.500h3" fill="none" stroke="${DEEP}" stroke-width="1.6"/></pattern></defs><rect width="100%" height="16" fill="url(#key)"/></svg>${tall("west")}${tall("east")}</div>`;
