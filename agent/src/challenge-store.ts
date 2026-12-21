/**
 * Merchant-side store of one-time payment challenges. Kept in a JSON file and
 * rewritten atomically (write to a temporary file, then rename), so a restart
 * never forgets which payments were already redeemed.
 */
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export interface ChallengeRecord {
  challenge: string;
  resource: string;
  amount: string;
  asset: string;
  payTo: string;
  network: string;
  issuedAt: number;
  expiresAt: number;
  status: "issued" | "redeemed";
  tx?: string;
  wallet?: string;
  /** sha256 of the secret that redeemed it, so the payer can fetch again. */
  secretHash?: string;
  redeemedAt?: number;
}

/** How long a challenge can be paid for. */
export const CHALLENGE_SECONDS = 600;
/** Expired challenges are dropped from the file after this long. */
const KEEP_SECONDS = 2 * 86_400;

export class ChallengeStore {
  private records = new Map<string, ChallengeRecord>();

  constructor(private readonly file: string) {
    if (existsSync(file)) {
      const list = JSON.parse(readFileSync(file, "utf8")) as ChallengeRecord[];
      for (const r of list) this.records.set(r.challenge, r);
    }
  }

  issue(terms: Pick<ChallengeRecord, "resource" | "amount" | "asset" | "payTo" | "network">, now: number): ChallengeRecord {
    const record: ChallengeRecord = {
      challenge: randomBytes(32).toString("hex"),
      ...terms,
      issuedAt: now,
      expiresAt: now + CHALLENGE_SECONDS,
      status: "issued",
    };
    this.records.set(record.challenge, record);
    this.save(now);
    return record;
  }

  get(challenge: string): ChallengeRecord | undefined {
    return this.records.get(challenge);
  }

  markRedeemed(challenge: string, tx: string, wallet: string, secret: string, now: number): void {
    const r = this.records.get(challenge);
    if (!r) throw new Error("unknown challenge");
    Object.assign(r, { status: "redeemed", tx, wallet, secretHash: sha256Hex(secret), redeemedAt: now });
    this.save(now);
  }

  private save(now: number): void {
    for (const [k, r] of this.records) if (r.expiresAt + KEEP_SECONDS < now) this.records.delete(k);
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify([...this.records.values()], null, 1), { mode: 0o600 });
    renameSync(tmp, this.file);
  }
}

export function sha256Hex(hex: string): string {
  return createHash("sha256").update(Buffer.from(hex, "hex")).digest("hex");
}
