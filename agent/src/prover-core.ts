/**
 * Decisions of the owner's policy prover, apart from HTTP so they can be
 * tested. Each agent gets its own token, scoped to its mandates, with its own
 * rate limit and refusal budget. Refusals never say which rule failed: the
 * reason is kept for the owner only.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { PolicyRefusal, type SpendProof } from "./proof.js";

export interface TokenConfig {
  name: string;
  /** sha256 of the token, hex. The token itself is never stored. */
  sha256: string;
  mandates: number[];
  perMinute: number;
  refusals: { max: number; windowMinutes: number };
  lockMinutes: number;
}

export interface ProverConfig {
  network: "testnet";
  wallet: string;
  /** Mandate id to the path of its private policy file. */
  mandates: Record<string, string>;
  tokens: TokenConfig[];
  /** sha256 of the owner's admin token, hex. */
  adminTokenSha256: string;
}

export interface MandateState {
  status: number;
  validFrom: bigint;
  validUntil: bigint;
  spent: bigint;
  nonce: bigint;
  commitment: string;
  walletPaused: boolean;
}

export interface ProverDeps {
  /** Current mandate state from the chain, or null if there is none. */
  readMandate(id: number): Promise<MandateState | null>;
  /** Commitment of a policy file, hex. */
  commitmentOf(policyPath: string): Promise<string>;
  prove(policyPath: string, mandate: number, merchant: string, amount: bigint, spent: bigint, nonce: bigint): Promise<SpendProof>;
  now(): number;
}

export interface OwnerEvent {
  at: number;
  token: string;
  kind: "proved" | "refused" | "locked" | "rate_limited" | "out_of_scope" | "inactive" | "config_error";
  mandate?: number;
  merchant?: string;
  amount?: string;
  /** For the owner only. Never sent to the agent. */
  reason?: string;
}

export interface Answer {
  status: number;
  body: unknown;
}

export const sha256Hex = (s: string) => createHash("sha256").update(s).digest("hex");

function sameHex(a: string, b: string): boolean {
  const x = Buffer.from(a, "hex");
  const y = Buffer.from(b, "hex");
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

interface TokenState {
  windowStart: number;
  requests: number;
  refusals: number[];
  lockedUntil: number;
}

const REFUSED: Answer = { status: 403, body: { error: "refused" } };
const INACTIVE: Answer = { status: 409, body: { error: "mandate not active" } };

export class ProverCore {
  private state = new Map<string, TokenState>();
  readonly events: OwnerEvent[] = [];
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly config: ProverConfig,
    private readonly deps: ProverDeps,
    private readonly onEvent: (e: OwnerEvent) => void = () => {},
  ) {}

  /** The token config for a bearer token, or null. */
  tokenFor(bearer: string): TokenConfig | null {
    const h = sha256Hex(bearer);
    let found: TokenConfig | null = null;
    for (const t of this.config.tokens) if (sameHex(h, t.sha256)) found = t;
    return found;
  }

  isAdmin(bearer: string): boolean {
    return bearer.length > 0 && sameHex(sha256Hex(bearer), this.config.adminTokenSha256);
  }

  private record(e: Omit<OwnerEvent, "at">) {
    const event = { at: this.deps.now(), ...e };
    this.events.push(event);
    if (this.events.length > 500) this.events.shift();
    this.onEvent(event);
  }

  async request(bearer: string, body: unknown): Promise<Answer> {
    const token = this.tokenFor(bearer);
    if (!token) return { status: 401, body: { error: "unauthorized" } };
    const now = this.deps.now();
    const st = this.state.get(token.name) ?? { windowStart: now, requests: 0, refusals: [], lockedUntil: 0 };
    this.state.set(token.name, st);

    if (now < st.lockedUntil) return { status: 423, body: { error: "locked" } };
    if (now - st.windowStart >= 60) {
      st.windowStart = now;
      st.requests = 0;
    }
    if (++st.requests > token.perMinute) {
      this.record({ token: token.name, kind: "rate_limited" });
      return { status: 429, body: { error: "too many requests" } };
    }

    const b = (body ?? {}) as { mandate?: unknown; merchant?: unknown; amount?: unknown };
    const mandate = Number(b.mandate);
    const merchant = String(b.merchant ?? "");
    const amountText = String(b.amount ?? "");
    if (!Number.isInteger(mandate) || mandate < 1 || mandate > 0xffffffff) return { status: 400, body: { error: "mandate must be a positive integer" } };
    if (!/^[GC][A-Z2-7]{55}$/.test(merchant)) return { status: 400, body: { error: "merchant is not a Stellar address" } };
    if (!/^[1-9][0-9]{0,19}$/.test(amountText) || BigInt(amountText) > 2n ** 64n - 1n) return { status: 400, body: { error: "amount must be a positive integer below 2^64" } };
    const amount = BigInt(amountText);

    const refuse = (kind: OwnerEvent["kind"], reason: string): Answer => {
      this.record({ token: token.name, kind, mandate, merchant, amount: amountText, reason });
      st.refusals = st.refusals.filter((t) => now - t < token.refusals.windowMinutes * 60);
      st.refusals.push(now);
      if (st.refusals.length >= token.refusals.max) {
        st.lockedUntil = now + token.lockMinutes * 60;
        st.refusals = [];
        this.record({ token: token.name, kind: "locked", reason: `${token.refusals.max} refusals within ${token.refusals.windowMinutes} minutes` });
      }
      return REFUSED;
    };

    if (!token.mandates.includes(mandate)) return refuse("out_of_scope", "token is not scoped to this mandate");
    const policyPath = this.config.mandates[String(mandate)];
    if (!policyPath) return refuse("out_of_scope", "no policy file for this mandate");

    // One proof at a time: each is for the mandate's current payment slot.
    const job = this.queue.then(() => this.proveFor(token, mandate, policyPath, merchant, amount, refuse));
    this.queue = job.catch(() => {});
    return job;
  }

  private async proveFor(
    token: TokenConfig,
    mandate: number,
    policyPath: string,
    merchant: string,
    amount: bigint,
    refuse: (kind: OwnerEvent["kind"], reason: string) => Answer,
  ): Promise<Answer> {
    const m = await this.deps.readMandate(mandate);
    const now = BigInt(this.deps.now());
    if (!m || m.walletPaused || m.status !== 0 || now < m.validFrom || now >= m.validUntil) {
      this.record({ token: token.name, kind: "inactive", mandate });
      return INACTIVE;
    }
    let commitment: string;
    try {
      commitment = await this.deps.commitmentOf(policyPath);
    } catch (err) {
      this.record({ token: token.name, kind: "config_error", mandate, reason: (err as Error).message });
      return { status: 503, body: { error: "prover unavailable" } };
    }
    if (commitment !== m.commitment) {
      this.record({ token: token.name, kind: "config_error", mandate, reason: "policy file does not match the mandate's commitment on chain" });
      return { status: 503, body: { error: "prover unavailable" } };
    }
    try {
      const proof = await this.deps.prove(policyPath, mandate, merchant, amount, m.spent, m.nonce);
      this.record({ token: token.name, kind: "proved", mandate, merchant, amount: amount.toString() });
      return { status: 200, body: proof };
    } catch (err) {
      if (err instanceof PolicyRefusal) return refuse("refused", err.message);
      this.record({ token: token.name, kind: "config_error", mandate, reason: (err as Error).message });
      return { status: 500, body: { error: "prover error" } };
    }
  }
}
