/** Off-chain state (squads from before the contract, and the squads' votes): one JSON file. Chat and names are in social/. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export interface SquadMember {
  address: string;
  name: string;
  credentialId: string;
  /** 65-byte uncompressed P-256 key, hex */
  publicKey: string;
}

export interface Squad {
  id: string;
  name: string;
  /** Empty until the three members are in and the vault is deployed. */
  vault: string;
  members: SquadMember[];
  threshold: number;
  deployTx: string;
  createdAt: number;
}

/** What a squad votes on: one call by its vault. */
export type Vote = Pick<Proposal, "summary" | "func" | "auth" | "otherAuth" | "contextRuleIds" | "createdBy">;

export interface Proposal {
  id: string;
  squad: string;
  summary: string;
  func: string;
  /** The auth entry for the vault, partially signed. */
  auth: string;
  /** Other auth entries that the tx needs (none for a vault-only action). */
  otherAuth: string[];
  contextRuleIds: number[];
  expiration: number;
  signers: string[];
  status: "collecting" | "submitted" | "failed";
  hash?: string;
  error?: string;
  createdBy: string;
  createdAt: number;
}

interface Data {
  squads: Squad[];
  proposals: Proposal[];
}

export class Store {
  data: Data;
  /** What an older version kept here, like its room chat. Nothing reads it but the social server's first start, so it goes back as it was. */
  private readonly rest: object;
  constructor(readonly file: string) {
    const { squads, proposals, ...rest } = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Partial<Data>) : {};
    this.data = { squads: squads ?? [], proposals: proposals ?? [] };
    this.rest = rest;
  }
  save() {
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(this.file, JSON.stringify({ ...this.rest, ...this.data }, null, 1));
  }
}
