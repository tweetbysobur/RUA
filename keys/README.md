# Keys

Every file in this folder is public on purpose. There is no private key, wallet key, seed phrase or API key here.

In zero-knowledge proofs, a "key" is a file of public numbers that people use to make and check proofs. It holds no money and gives nobody access to a wallet.

| File | What it is | Who uses it |
| --- | --- | --- |
| `spend.pk` | The proving key. It turns a payment that fits the rules into a proof. | The wallet owner's prover |
| `vk.json` | The verification key. The verifier contract gets a copy when it is deployed and checks every proof with it. | The contract on Stellar |
| `ceremony.json` | The record of how the two keys were made. | Anyone who wants to check them |

They have to be public. That is how anyone can check that the contract enforces the rules in [`zk/`](../zk) and nothing else.

## How they were made

- **Phase 1** is the public Hermez Powers of Tau (`powersOfTau28_hez_final_13.ptau`), built by many independent contributors. Its BLAKE2b hash is the one snarkjs publishes.
- **Phase 2** belongs to this circuit. Each contributor mixes in fresh randomness and throws it away. The keys are safe if at least one contributor did that honestly.

Both phase 2 contributions came from the builder: one GitHub Actions run and the build workspace. They are not independent. Anyone who learned both secrets could forge proofs for this circuit. That is why these keys are for testnet only.

The program makes each secret in memory and uses it once. It never prints or saves it.

## Check them yourself

Run this from the top folder of the repo. It takes about a minute and needs Rust 1.93 or later.

```bash
curl -fLO https://circom.info/powersOfTau28_hez_final_13.ptau
cargo build --release --locked --manifest-path zk/Cargo.toml
zk/target/release/zkpay ceremony verify --ptau powersOfTau28_hez_final_13.ptau --keys keys
```

The last command builds the keys again from the public file and the circuit, then checks each contribution. CI runs the same check on every push.

## Add a contribution

```bash
zk/target/release/zkpay ceremony contribute --name "your name" --keys keys
```

This changes `vk.json`, so deploy again with `scripts/start.sh --fresh` afterwards. A verifier that is already on chain keeps the key it was deployed with.

## Where the real secrets are

They are never in this repo. [Files it creates](../docs/demo-runbook.md#files-it-creates) lists each one and where it stays on your machine.
