/** The guided tour: a light on one part of each real screen, and what it is for. */
import { mascotHead } from "../ui/mascot";
import { esc } from "../ui/format";
import { mandateState, parseRoute } from "./logic";
import { isOwner, nowSec, state } from "./state";

interface Stop {
  hash: string;
  /** What to light up. The first one on the page wins. */
  at: string[];
  title: string;
  text: string;
}

const panelOf = (id: string) => `#view .panel:has(> details[data-fold="${id}"])`;
const FIRST = "#view .panel, #view .state";
const OPEN = "#view .panel:has(> details[open])";

const TOUR: Stop[] = [
  { hash: "#/", at: [panelOf("balance")], title: "Your money", text: "A contract on Stellar holds it. RUA cannot move it. The gate is open while agents may pay, and the owner can shut it with one button." },
  { hash: "#/mandates/new", at: [panelOf("start-agent"), panelOf("create-mandate"), FIRST], title: "Set the rules", text: "Choose the most for one payment, the most in total and the last day. The ledger gets only a code made from them, so nobody else can read them." },
  { hash: "#/shop", at: ["#view .chat", FIRST], title: "Your AI agent works here", text: "The owner asks a question. The agent reads the shop's prices, buys what the answer needs and pays by itself. A payment outside the rules is refused." },
  { hash: "#/mandates", at: [OPEN, FIRST], title: "One mandate for each agent", text: "A mandate is the permission you give an agent. Here you see what it spent and when it must stop. Open it to pause or end it." },
  { hash: "#/activity", at: ["#view .panel"], title: "Check any payment", text: "The contract paid each of these only after it checked a zero-knowledge proof. Press Check to compare a payment with the public ledger." },
  { hash: "#/alerts", at: [panelOf("action"), FIRST], title: "Know when something is odd", text: "Many payments in a short time, or a new shop, show up here. Alerts only tell you. The rules do the stopping." },
  { hash: "#/security", at: [panelOf("money"), panelOf("who")], title: "You stay the owner", text: "Only the owner can withdraw, change the rules or set a second address in case the key is lost." },
  { hash: "#/guide", at: [panelOf("guide-browser")], title: "Now run it", text: "Follow these steps in order. Each one links to the right page, and gets a tick when it is done." },
];

/** A visitor cannot open the form for the rules, so they see a live mandate that keeps its rules private. */
function stops(): Stop[] {
  const live = isOwner() ? undefined : [...state.mandates].reverse().find((m) => mandateState(m, nowSec()).live);
  if (!live) return TOUR;
  const rules: Stop = { hash: `#/mandates/${live.id}`, at: [panelOf("rules"), FIRST], title: "The rules are private", text: "The owner chose the shops, the most for one payment and the most in total. The ledger holds only a code made from them, so you cannot read them here." };
  return TOUR.map((s) => (s.hash === "#/mandates/new" ? rules : s));
}
let STOPS = TOUR;

const same = (a: string, b: string) => {
  const [x, y] = [parseRoute(a), parseRoute(b)];
  return x.page === y.page && x.arg === y.arg;
};

let box: HTMLDialogElement | null = null;
let at = 0;
let watch: MutationObserver | null = null;

const stop = () => STOPS[at]!;
const target = () => {
  for (const s of stop().at) {
    const el = document.querySelector<HTMLElement>(s);
    if (el) return el;
  }
  return null;
};

/** Puts the light on the target and the card where it covers least of it. */
function place() {
  if (!box) return;
  const light = box.querySelector<HTMLElement>(".tour-light")!;
  const card = box.querySelector<HTMLElement>(".tour-card")!;
  const el = same(location.hash, stop().hash) ? target() : null;
  light.hidden = !el;
  card.removeAttribute("style");
  if (!el) return;
  const r = el.getBoundingClientRect();
  const pad = 6;
  const top = Math.max(4, r.top - pad);
  const bottom = Math.min(innerHeight - 4, r.bottom + pad);
  Object.assign(light.style, { left: `${r.left - pad}px`, top: `${top}px`, width: `${r.width + pad * 2}px`, height: `${Math.max(0, bottom - top)}px` });
  // A phone keeps the card at the bottom edge. The style sheet does that.
  if (innerWidth <= 640) return;
  const h = card.offsetHeight;
  const y = bottom + 12 + h < innerHeight ? bottom + 12 : top - 12 - h > 0 ? top - 12 - h : innerHeight - h - 24;
  Object.assign(card.style, { left: `${Math.min(r.left, innerWidth - card.offsetWidth - 24)}px`, top: `${y}px`, bottom: "auto" });
  if (y === innerHeight - h - 24) card.style.left = `${innerWidth - card.offsetWidth - 40}px`;
}

/** After the page has drawn: bring the target into view, then light it. */
function settle() {
  requestAnimationFrame(() => {
    if (!box || !same(location.hash, stop().hash)) return;
    const el = target();
    if (el) {
      const r = el.getBoundingClientRect();
      const room = innerWidth <= 640 ? innerHeight * 0.55 : innerHeight - 40;
      if (r.top < 0 || r.bottom > room) window.scrollBy(0, r.top - (r.height < room - 90 ? Math.max(20, (room - r.height) / 2) : 20));
    }
    place();
  });
}

function draw() {
  const s = stop();
  const last = at === STOPS.length - 1;
  const card = box!.querySelector<HTMLElement>(".tour-card")!;
  card.querySelector(".tour-text")!.innerHTML = `<p class="note">${at + 1} of ${STOPS.length}</p><h2 id="tour-title">${esc(s.title)}</h2><p>${esc(s.text)}</p>`;
  card.querySelector<HTMLButtonElement>("#tour-back")!.hidden = at === 0;
  card.querySelector("#tour-next")!.textContent = last ? "Start with step 1" : "Next";
  card.querySelector<HTMLButtonElement>("#tour-end")!.hidden = last;
}

function go(to: number) {
  if (to >= STOPS.length) return end();
  at = to;
  draw();
  if (same(location.hash, stop().hash)) settle();
  else location.hash = stop().hash;
  box!.querySelector<HTMLElement>("#tour-next")!.focus();
}

export function end() {
  watch?.disconnect();
  removeEventListener("resize", place);
  removeEventListener("scroll", place);
  removeEventListener("hashchange", moved);
  const old = box;
  box = null;
  old?.close();
  old?.remove();
  document.querySelector<HTMLElement>("#view h1")?.focus({ preventScroll: true });
}

/** The browser's back button leaves the tour rather than fighting it. */
const moved = () => box && !same(location.hash, stop().hash) && end();

export function startTour() {
  if (box) return;
  STOPS = stops();
  box = document.createElement("dialog");
  box.className = "tour";
  box.setAttribute("aria-labelledby", "tour-title");
  box.innerHTML = `<div class="tour-light" hidden></div><div class="tour-card">${mascotHead()}<div class="tour-text" aria-live="polite"></div>
    <div class="row"><button id="tour-end" type="button" class="plain small">Leave the tour</button><span class="grow"></span><button id="tour-back" type="button" class="ghost small">Back</button><button id="tour-next" type="button" class="small">Next</button></div></div>`;
  document.body.append(box);
  box.showModal();
  box.querySelector("#tour-next")!.addEventListener("click", () => go(at + 1));
  box.querySelector("#tour-back")!.addEventListener("click", () => go(at - 1));
  box.querySelector("#tour-end")!.addEventListener("click", end);
  // Escape.
  box.addEventListener("cancel", (e) => (e.preventDefault(), end()));
  watch = new MutationObserver(settle);
  watch.observe(document.getElementById("view")!, { childList: true });
  addEventListener("resize", place);
  addEventListener("scroll", place, { passive: true });
  addEventListener("hashchange", moved);
  go(0);
}
