/** Off-chain state (the squads' votes, and squads from before the contract, which are only read): one JSON file. Chat and names are in social/. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Followed } from "@dohyo/sdk";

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
export type Vote = Pick<Proposal, "func" | "auth"> & { otherAuth?: string[] };

export interface Proposal {
  id: string;
  squad: string;
  /** What the call does, read from the call. */
  summary: string;
  func: string;
  /** The auth entry for the vault, partially signed. */
  auth: string;
  contextRuleIds: number[];
  expiration: number;
  deadline?: number;
  /** Whose signatures are in it. Each was checked before it was put in. */
  signers: string[];
  /** Why the squad's house bot leaves this vote to two member keys, in words. */
  needsTwo?: string;
  /** A house bot signed after one person. */
  followed?: Followed;
  /** Missing on votes from before signatures were checked. */
  checked?: true;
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
