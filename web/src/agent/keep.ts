/** The agents this browser runs: their keys and private rules, saved in this browser only. */
import type { PolicyFile } from "./prover";

export interface KeptAgent {
  /** The agent's account. Each one gets a single mandate. */
  address: string;
  secret: string;
  policy: PolicyFile;
  commitment: string;
}

const at = (wallet: string) => `rua.agents.${wallet}`;

export function keptAgents(wallet: string): KeptAgent[] {
  try {
    const list = JSON.parse(localStorage.getItem(at(wallet)) ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** Throws when the browser cannot save, so no mandate is made for a key that would be lost. */
export function keepAgent(wallet: string, agent: KeptAgent) {
  const list = [...keptAgents(wallet), agent];
  localStorage.setItem(at(wallet), JSON.stringify(list));
  if (keptAgents(wallet).length !== list.length) throw new Error("This browser does not let the site save anything, so your agent would be lost.");
}

export function forgetAgent(wallet: string, address: string) {
  localStorage.setItem(at(wallet), JSON.stringify(keptAgents(wallet).filter((a) => a.address !== address)));
}
