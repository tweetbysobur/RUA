/** The pages of the docs on the site. The words come from the files in this repository, so the two cannot disagree. */
export interface Page {
  /** Last part of the address, under /docs/. The first page has none. */
  slug: string;
  group: string;
  title: string;
  /** The file, from the root of the repository. */
  file: string;
  /** Headings to take, each with everything under it. A "!" at the end takes only the words before the next heading. Without this, the whole file. */
  take?: string[];
}

export const PAGES: Page[] = [
  { slug: "", group: "Start", title: "What RUA is", file: "docs/overview.md" },
  { slug: "in-plain-words", group: "Start", title: "In plain words", file: "README.md", take: ["What RUA is", "How we got the idea", "Our guiding principles"] },
  { slug: "how-it-works", group: "Start", title: "How it works", file: "README.md", take: ["How RUA solves it"] },
  { slug: "words", group: "Start", title: "Words to know", file: "README.md", take: ["Words to know"] },
  { slug: "good-to-know", group: "Start", title: "Good to know", file: "README.md", take: ["Good to know"] },

  { slug: "in-your-browser", group: "Use it", title: "Use it in your browser", file: "README.md", take: ["How to use it!", "Step 1. Look at a live wallet", "Step 2. Sign in and make your own wallet", "Step 3. Start an agent in your browser"] },
  { slug: "stay-in-control", group: "Use it", title: "Stay in control", file: "README.md", take: ["Step 5. Stay in control"] },
  { slug: "on-your-computer", group: "Use it", title: "Run it on your computer", file: "README.md", take: ["Step 4. Run an agent on your computer", "Step 6. Let an AI model do the shopping", "Step 7. Use your own agent", "Keep these files private"] },
  { slug: "your-own-agent", group: "Use it", title: "Use your own agent", file: "docs/your-own-agent.md" },
  { slug: "fix-a-problem", group: "Use it", title: "Fix a problem", file: "README.md", take: ["If something does not work"] },

  { slug: "architecture", group: "Under the hood", title: "System architecture", file: "docs/architecture.md" },
  { slug: "the-proof", group: "Under the hood", title: "The proof", file: "docs/circuit.md" },
  { slug: "mandates", group: "Under the hood", title: "Mandates", file: "docs/mandate-protocol.md" },
  { slug: "receipts", group: "Under the hood", title: "Payments and receipts", file: "docs/receipts.md" },
  { slug: "security", group: "Under the hood", title: "Security", file: "docs/security.md" },

  { slug: "demo", group: "Run your own", title: "One-command demo", file: "docs/demo-runbook.md" },
  { slug: "deploy", group: "Run your own", title: "Deploy and upkeep", file: "docs/operations.md" },

  { slug: "real-payments", group: "Check it", title: "Real payments", file: "README.md", take: ["Real payments you can check"] },
  { slug: "tests", group: "Check it", title: "Tests", file: "docs/testing.md" },
];

export const href = (page: Page) => (page.slug ? `/docs/${page.slug}/` : "/docs/");
