/**
 * Public values shown by the landing page and the empty dashboard. They are the
 * testnet deployment listed in the main README. Update both together.
 */
export const DEMO_WALLET = import.meta.env.VITE_DEMO_WALLET_ID ?? "CDXNEVZWALKTDRRAHXCGOTGHMY4VM6RZ65MXGH46MVGWSKXOHMCPK2MS";
export const DEMO_VERIFIER = "CCJW2HF23A6KYIJAGFIFYOY643POHHD4KFFNDTBOPSUWWWACVFEFQRXO";
/** Hash of the wallet code in the README, checked against a build from source. */
export const DEMO_WALLET_WASM = "0de35e2fac438cece7671bea4b45a3764a02a3c79b62529adc3bd7ee4ab2c1fb";
export const REPOSITORY = "https://github.com/tweetbysobur/RUA";
/** A dashboard started for one wallet always opens that wallet. */
export const FIXED_WALLET = import.meta.env.VITE_WALLET_ID as string | undefined;
