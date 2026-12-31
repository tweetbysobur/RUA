# What RUA is

RUA is a privacy-preserving financial authority protocol built on Stellar. It enables autonomous AI agents to make payments without giving them unrestricted access to an owner's funds.

It is a programmable wallet system. You fund a wallet, create financial mandates, give each agent its own spending permission, approve specific merchants, limit each payment and set an overall budget.

Every payment must satisfy its mandate and carry a valid zero-knowledge proof. RUA's Soroban smart contracts verify that proof before they authorise the transfer.

So an agent can buy what it needs to finish a task by itself, while the protocol enforces the financial boundaries its owner set.

**The agent gets spending authority. It does not get unrestricted control over the owner's money.**

New to these words? [How RUA solves it](../README.md#how-rua-solves-it) says the same in plain language.

## The problem RUA solves

Autonomous AI agents can now do research, collect data, write software, run business tasks and work with outside services. Many of these activities need payments. An agent might need to:

- Buy access to an API.
- Get a premium dataset.
- Pay for an online research service.
- Use paid computing resources.
- Buy a report or another digital service.

The question is how to let an agent pay without exposing an entire wallet, and without a person approving every transaction. The existing approaches each have a limit:

| Approach | What goes wrong |
| --- | --- |
| Give the agent direct access to a wallet | It could make unintended payments, follow malicious instructions or spend beyond what the owner meant |
| Approve every transaction by hand | It defeats much of the purpose of autonomy |
| Put ordinary spending limits on a blockchain | The ledger is public, so the limits expose the owner's financial policy |

RUA combines programmable financial permissions, zero-knowledge proofs and smart contract enforcement.

## The parts of RUA

RUA separates the owner's financial authority from the agent's ability to start a payment.

### The wallet

A Soroban smart contract on Stellar. It holds the funds and the owner's mandates. It pays an agent's purchase only when every check passes. Only the owner can withdraw or change a mandate.

### Financial mandates

A mandate is the permission given to one agent. It sets the boundaries that agent works within. Each agent has its own mandate, so different tasks can have different permissions.

| Private, known to the owner and the prover | Public, on the ledger |
| --- | --- |
| Approved merchants | The agent's address |
| Maximum amount for each payment | Start and end time |
| Total spending budget | Status, and how much was spent |
| The task | The policy commitment, a code made from the private part |

### The zero-knowledge proof system

RUA uses Groth16 proofs to show that a payment satisfies the owner's private policy: the merchant is approved, the amount is within the limit for one payment, and the budget still covers it. The contract verifies the proof without seeing the policy.

### The prover

The prover holds the owner's policy and checks each payment request against it. If the payment qualifies, it makes a proof. If not, it refuses. It runs in the owner's browser or on their computer.

### The autonomous agent

The agent finds what it needs, asks merchants for prices, gets a proof and sends the payment to the wallet contract. An AI model can guide what to buy. It does not control the policy, and it cannot bypass the contract's verification.

### The dashboard

This is where owners manage their financial authority. They create and fund wallets, set up mandates, manage agents, follow payments, check receipts, read alerts, pause or revoke permissions and withdraw funds.

### Payment receipts

A successful purchase comes with a receipt that anyone can check against the public Stellar ledger. Each payment also carries a reference made from a secret that only the agent holds. The agent shows the secret to the merchant, so nobody can reuse another payer's transaction.

## The payment process

1. The agent asks a merchant for a resource.
2. The merchant answers with the payment requirements, including the amount and the destination.
3. The agent checks the merchant, destination, asset and price against its own settings.
4. The agent asks the prover for authorisation.
5. The prover checks the request against the owner's private policy.
6. If the payment qualifies, the prover makes a zero-knowledge proof.
7. The agent sends the payment and the proof to the wallet contract.
8. The contract verifies the proof and checks the mandate's current state.
9. If everything passes, the contract pays the merchant and records the payment.
10. The merchant verifies the payment and sends the resource with a receipt.

If the payment breaks the policy, the prover makes no proof. Without a valid proof, the contract does not pay.

The owner does not approve each purchase. The mandate already gave the authority.

## Privacy and financial control

The approved merchant list, the limit for one payment, the total budget and the task are private inputs. The ledger records each payment, with its amount and merchant. It does not show the policy.

The proof shows that a payment satisfies the policy without revealing the policy. Owners get financial restrictions without publishing their spending strategy.

## Security and owner control

The smart contract, not the AI model, decides whether money can move.

- Every payment authorisation is verified with cryptography.
- Merchants must be approved. Each payment and the total budget have limits.
- A mandate has a start, an end and a status, and the contract checks them.
- A proof works once, for one wallet and one mandate.
- The owner can pause the wallet, or pause or revoke a mandate.
- Ownership can move to a new owner, and a recovery address can take over after a delay.
- Receipts can be checked against the public ledger.
- Alerts point out unusual payment activity.

Alerts give visibility. They do not replace what the contract enforces. [Security](security.md) has the full design.

## Who RUA is for

- **AI agent developers.** Give an agent financial authority, so it can buy outside resources without unrestricted access to a wallet.
- **Businesses and organisations.** Give each agent its own mandate, with its own budget, approved merchants and end date.
- **Autonomous AI systems.** Buy data, use APIs, get reports or pay for digital services within set permissions.
- **Merchants and service providers.** Accept RUA payments through an x402-based flow, and verify each payment before you deliver.
- **Developers building agentic infrastructure.** Use RUA as the financial authority layer where agents need controlled access to on-chain payments.

## What makes RUA different

1. **Financial authority.** Owners define what their agents can spend, and where.
2. **Cryptographic enforcement.** Limits are proved with zero knowledge and enforced by Soroban smart contracts.
3. **Privacy.** The policy does not need to be on the public ledger.
4. **Autonomy.** Agents make permitted purchases without asking for approval each time.

RUA separates the ability to start a payment from the authority to approve it.

## Technology

| Part | Made with |
| --- | --- |
| Smart contracts | Stellar and Soroban, in Rust |
| Proofs | Groth16 with arkworks, on the BN254 curve |
| Agent and shops | TypeScript and the Stellar SDK |
| Payment messages | x402 v2, with RUA's own payment type `rua-zk` |
| Website and dashboard | TypeScript and Vite |

## Where it stands today

RUA is deployed and working on Stellar testnet. It includes the wallet contract, the proof verifier, the policy and proof system, an agent for the browser and one for your computer, an AI shopper, a merchant payment flow, the dashboard, receipts, owner recovery and a demo that starts with one command. [Automated tests](testing.md) cover the proof system, the contracts, the agent, the dashboard and the scripts.

In the browser, an agent buys from our demo shop. On your computer, you approve your own merchants. We made the proof keys ourselves, so RUA is for testnet and not for real money.

## The bigger vision

As agents become more capable, they will need to buy services, get information, pay for computing and deal with other digital businesses by themselves.

RUA aims to be the financial authority layer that makes this possible. An agent does not get a whole wallet. It gets a mandate that says what it can pay, how much it can spend and how long its permission lasts.

**RUA. Financial authority for autonomous agents.**
