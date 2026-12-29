/** Lucide icons as inline SVG strings. 1.75px stroke, sizes 16, 20 and 24. */
import {
  ArrowUp,
  Bell,
  Bot,
  ChartColumn,
  ChevronDown,
  Compass,
  History,
  House,
  KeyRound,
  LayoutDashboard,
  ListChecks,
  LockKeyhole,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Pause,
  Play,
  Plus,
  ReceiptText,
  RefreshCw,
  ScrollText,
  ShieldCheck,
  SlidersHorizontal,
  Store,
  TriangleAlert,
  Wallet,
  X,
} from "lucide";

type Node = [tag: string, attrs: Record<string, string | number | undefined>][];

const set = {
  overview: LayoutDashboard,
  agent: Bot,
  mandate: ScrollText,
  receipt: ReceiptText,
  chart: ChartColumn,
  bell: Bell,
  shield: ShieldCheck,
  wallet: Wallet,
  home: House,
  leave: LogOut,
  menu: Menu,
  close: X,
  collapse: PanelLeftClose,
  expand: PanelLeftOpen,
  refresh: RefreshCw,
  warn: TriangleAlert,
  pause: Pause,
  play: Play,
  chevron: ChevronDown,
  key: KeyRound,
  steps: ListChecks,
  guide: Compass,
  lock: LockKeyhole,
  settings: SlidersHorizontal,
  shop: Store,
  history: History,
  plus: Plus,
  send: ArrowUp,
};

export type IconName = keyof typeof set;

export function icon(name: IconName, size: 16 | 20 | 24 = 20): string {
  const body = (set[name] as unknown as Node)
    .map(([tag, attrs]) => `<${tag} ${Object.entries(attrs).map(([k, v]) => `${k}="${v}"`).join(" ")}/>`)
    .join("");
  return `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
}

/** Fill every <span data-icon="name"> in static markup. */
export function hydrateIcons(root: ParentNode = document) {
  root.querySelectorAll<HTMLElement>("[data-icon]").forEach((el) => {
    el.innerHTML = icon(el.dataset.icon as IconName, (Number(el.dataset.size) || 20) as 16 | 20 | 24);
  });
}
