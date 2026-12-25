/**
 * The three things a wallet needs, drawn as one gatehouse in the dunes. The words
 * are on its wall and each doorway shows what they mean. On a phone the three
 * parts stack into a tower.
 */
import { key, scene, tablet, traveller } from "../ui/scene";
import { INK, STONE, leaf } from "./gate";

/** A doorway is 100 wide and 118 tall inside, under a round arch. */
const WIDE = 100;
const TALL = 118;
const RADIUS = WIDE / 2;
const RING = 12;

const svg = (name: string, box: string, body: string) => `<svg class="${name}" viewBox="${box}" aria-hidden="true" focusable="false">${body}</svg>`;

/** Cut stones around the doorway: thirteen in the arch, five in each side. */
const stones = (() => {
  const outer = RADIUS + RING;
  const at = (i: number, r: number) => `${(RADIUS - Math.cos((Math.PI * i) / 13) * r).toFixed(1)} ${(RADIUS - Math.sin((Math.PI * i) / 13) * r).toFixed(1)}`;
  let joints = "";
  for (let i = 0; i < 14; i++) joints += `M${at(i, RADIUS)}L${at(i, outer)}`;
  for (let y = RADIUS; y < TALL; y += (TALL - RADIUS) / 5) joints += `M${-RING} ${y}h${RING}M${WIDE} ${y}h${RING}`;
  const frame = `M${-RING} ${TALL}V${RADIUS}A${outer} ${outer} 0 0 1 ${WIDE + RING} ${RADIUS}V${TALL}H${WIDE}V${RADIUS}A${RADIUS} ${RADIUS} 0 0 0 0 ${RADIUS}V${TALL}Z`;
  return svg("ring", `${-RING - 1} ${-RING - 1} ${WIDE + 2 * RING + 2} ${TALL + RING + 1}`, `<path d="${frame}" fill="${STONE}" stroke="${INK}"/><path d="${joints}" stroke="${INK}" stroke-width=".8"/>`);
})();

/** The dunes through a doorway. Wider units make smaller dots, so each width keeps the print even. */
const view = (seed: string, width: number, prop: (ground: (x: number) => number) => string) => scene({ seed, width, height: (width * TALL) / WIDE, prop });
/** The road beyond the gate, and the same road on the sand in front of it. */
const beyond = `<path d="M22 236C40 210 128 200 118 180C110 167 92 165 97 152C103 163 126 164 138 178C152 197 170 206 176 236Z" fill="#fdfbf4"/>`;
const before = (g: (x: number) => number) => `<path d="M530 ${g(530) - 1}C520 256 486 268 452 280H764C726 266 692 256 676 ${g(676) - 1}Q600 ${g(600) - 8} 530 ${g(530) - 1}Z" fill="#fdfbf4"/>`;

/** A gate on the road: two leaves and the beam that bars them. Open and shut are set in landing.css. */
const gate = `${view("proofs", 200, () => beyond)}${svg("leaf l", `0 0 ${RADIUS} ${TALL}`, leaf("l", undefined, TALL))}${svg("leaf r", `${RADIUS} 0 ${RADIUS} ${TALL}`, leaf("r", undefined, TALL))}${svg("beam", "0 0 100 14", `<path d="M-2 1.5H102V12.5H-2Z" fill="#d4a537" stroke="${INK}" stroke-width="1.4"/>`)}`;

const doorway = (state: string, inside: string, front = "") => `<div class="doorway ${state}"><div class="way">${inside}</div>${stones}${front}</div>`;
const bay = (act: string, title: string, text: string, art: string) => `<li data-act="${act}"><div class="stone"><h3>${title}</h3><p>${text}</p>${art}</div></li>`;

export const doorways = `<div class="keep">
  ${scene({ seed: "keep", width: 1200, height: 150, sky: false })}
  <ul class="trio">
    ${bay("terms", "Private limits", "Your approved merchants, limit per payment and budget stay with you. The agent and the public see only the payments it makes.", doorway("", view("terms", 160, (g) => tablet(80, g(80) + 3, 1.7))))}
    ${bay("proofs", "Proven payments", `Every payment carries a <span class="whole">zero-knowledge</span> proof that it fits your rules. No proof, no payment.`, doorway("open", gate, svg("token", "-29 -18 82 38", key(0, 0))))}
    ${bay("stop", "Owner control", "Pause, revoke or withdraw at any time. Set a recovery address in case you lose your key.", doorway("shut", gate, svg("walker", "-16 -106 96 108", traveller(0, 0, 100))))}
  </ul>
  ${scene({ seed: "sand1467", width: 1200, height: 280, near: true, prop: before })}
</div>`;
