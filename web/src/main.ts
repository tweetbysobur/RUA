/**
 * Picks the landing page or the dashboard. The dashboard (and the Stellar SDK)
 * loads only when it is opened.
 */
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/components.css";
import { isLanding } from "./app/logic";

const $ = (id: string) => document.getElementById(id)!;
const hasWallet = () => Boolean(new URLSearchParams(location.search).get("wallet") ?? import.meta.env.VITE_WALLET_ID);

let app: Promise<typeof import("./app/app")> | null = null;
let landing: Promise<typeof import("./landing/landing")> | null = null;

async function show() {
  const front = isLanding(location.hash, hasWallet());
  $("landing").hidden = !front;
  $("app").hidden = front;
  if (front) {
    landing ??= import("./landing/landing");
    (await landing).show();
    return;
  }
  document.title = "RUA wallet";
  if (!app) {
    app = import("./app/app");
    (await app).start();
  } else (await app).route();
}

window.addEventListener("hashchange", () => void show());
void show();
