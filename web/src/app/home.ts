/** Which RUA wallet belongs to an account. No DOM and no network, so it is unit tested. */
import { Address, Networks, StrKey, hash, xdr } from "@stellar/stellar-sdk";

/**
 * Every wallet made on the site uses this salt, so its address follows from the
 * owner's account alone and nothing has to be stored. Never change it: people
 * would no longer find the wallets they made.
 */
export const SALT = hash(new TextEncoder().encode("RUA wallet"));

/** The address a wallet gets when `account` creates it on the site. Only that account can deploy there. */
export function siteWallet(account: string): string {
  const preimage = xdr.HashIdPreimage.envelopeTypeContractId(
    new xdr.HashIdPreimageContractId({
      networkId: hash(new TextEncoder().encode(Networks.TESTNET)),
      contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
        new xdr.ContractIdPreimageFromAddress({ address: new Address(account).toScAddress(), salt: SALT }),
      ),
    }),
  );
  return StrKey.encodeContract(hash(preimage.toXDR()));
}
