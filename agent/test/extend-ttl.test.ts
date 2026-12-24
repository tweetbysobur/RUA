import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { fromRoot } from "../src/config.js";
import { balanceKey, mandateKey } from "../src/storage-keys.js";
import { TESTNET_PASSPHRASE } from "../src/constants.js";
import { contractId } from "./fixtures.js";

// Runs scripts/extend-ttl.sh against a stub stellar CLI and a local fake RPC.
// Nothing touches a network.
test("extend-ttl.sh extends the wallet's token balance along with the contracts and mandates", async () => {
  const dir = mkdtempSync(join(tmpdir(), "rua-ttl-"));
  const server = createServer((_q, res) => res.end(JSON.stringify({ result: { passphrase: TESTNET_PASSPHRASE } })));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  try {
    mkdirSync(join(dir, "scripts"));
    mkdirSync(join(dir, "deployments"));
    mkdirSync(join(dir, "bin"));
    for (const f of ["extend-ttl.sh", "lib.sh"]) copyFileSync(fromRoot(`scripts/${f}`), join(dir, "scripts", f));
    symlinkSync(fromRoot("agent"), join(dir, "agent"));
    const [wallet, verifier, token] = [contractId(1), contractId(3), contractId(2)];
    writeFileSync(join(dir, "deployments/testnet.local.json"), JSON.stringify({ wallet, verifier, token }));
    const log = join(dir, "calls");
    writeFileSync(
      join(dir, "bin/stellar"),
      `#!/bin/sh\ncase "$*" in *invoke*) echo '{"mandates":2}' ;; *) echo "$*" >>"${log}"; echo 1 ;; esac\n`,
    );
    chmodSync(join(dir, "bin/stellar"), 0o755);

    const address = server.address();
    assert.ok(address && typeof address === "object");
    await promisify(execFile)("bash", [join(dir, "scripts/extend-ttl.sh"), "1000"], {
      env: { PATH: `${join(dir, "bin")}:${process.env.PATH}`, RPC_URL: `http://127.0.0.1:${address.port}`, NO_PROXY: "127.0.0.1" },
    });

    const calls = readFileSync(log, "utf8").trim().split("\n");
    assert.ok(calls.some((c) => c.includes(`--id ${token} --key-xdr ${balanceKey(wallet)}`)), "balance entry not extended");
    for (const id of [1, 2]) assert.ok(calls.some((c) => c.includes(`--id ${wallet} --key-xdr ${mandateKey(id)}`)), `mandate ${id}`);
    for (const id of [wallet, verifier]) assert.ok(calls.some((c) => c.endsWith(`--id ${id}`)), id);
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
