/**
 * Finds a passkey's account on a device that has never seen it. The address follows from the passkey, and the ledger
 * says when the account was made, so no indexer is needed: smart-account-kit asks one, and refuses the account when
 * the indexer is behind or when the same passkey is also a key to a squad's vault. The kit still checks the creation
 * transaction itself (who made it, with which code and key), so a wrong answer here can't open anything.
 */
import { Address, StrKey, hash, xdr } from "@stellar/stellar-sdk";
import { TESTNET } from "./network.js";
import { server } from "./chain.js";

const HORIZON = "https://horizon-testnet.stellar.org";

export interface Birth {
  contractId: string;
  birthWasmHash: string;
  creationTransactionHash: string;
  creationLedger: number;
}

const bytes = (hex: string) => Uint8Array.from(hex.match(/../g) ?? [], (x) => parseInt(x, 16));

/** The account address that belongs to a passkey (its credential id in hex): made from `deployer`, with the id's hash as salt. */
export function accountOf(credentialId: string, deployer: string): string {
  return StrKey.encodeContract(
    hash(
      xdr.HashIdPreimage.envelopeTypeContractId(
        new xdr.HashIdPreimageContractId({
          networkId: hash(new TextEncoder().encode(TESTNET.passphrase)),
          contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(new xdr.ContractIdPreimageFromAddress({ address: new Address(deployer).toScAddress(), salt: hash(bytes(credentialId)) })),
        }),
      ).toXDR(),
    ),
  );
}

interface Op {
  function?: string;
  address?: string;
  salt?: string;
  transaction_hash: string;
  transaction_successful: boolean;
}
async function madeIn(ledger: number, deployer: string, salt: string): Promise<string | undefined> {
  for (let cursor = ""; ; ) {
    const r = await fetch(`${HORIZON}/ledgers/${ledger}/operations?limit=200&cursor=${cursor}`, { signal: AbortSignal.timeout(20_000) });
    if (!r.ok) throw new Error(`Testnet's history didn't answer (HTTP ${r.status}). Try again.`);
    const rows = (await r.json())._embedded.records as (Op & { paging_token: string })[];
    const op = rows.find((o) => o.transaction_successful && /CreateContract/.test(o.function ?? "") && o.address === deployer && o.salt === salt);
    if (op || rows.length < 200) return op?.transaction_hash;
    cursor = rows[rows.length - 1].paging_token;
  }
}

/**
 * When and in which transaction a passkey's account was made, or null if it has none. An account's own entry was last
 * written when it was made, unless something changed it since; `firstSeen` is asked for the ledger then.
 */
export async function birthOf(credentialId: string, deployer: string, firstSeen?: (contractId: string) => Promise<number | undefined>): Promise<Birth | null> {
  const contractId = accountOf(credentialId, deployer);
  const key = xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({ contract: new Address(contractId).toScAddress(), key: xdr.ScVal.scvLedgerKeyContractInstance(), durability: xdr.ContractDataDurability.persistent }));
  const entry = (await server.getLedgerEntries(key)).entries[0];
  if (!entry) return null;
  const salt = BigInt(`0x${Array.from(hash(bytes(credentialId)), (b) => b.toString(16).padStart(2, "0")).join("")}`).toString();
  let ledger = entry.lastModifiedLedgerSeq!;
  let tx = await madeIn(ledger, deployer, salt);
  if (!tx && firstSeen) {
    ledger = (await firstSeen(contractId)) ?? 0;
    tx = ledger ? await madeIn(ledger, deployer, salt) : undefined;
  }
  return tx ? { contractId, birthWasmHash: TESTNET.oz.accountWasmHash, creationTransactionHash: tx, creationLedger: ledger } : null;
}
