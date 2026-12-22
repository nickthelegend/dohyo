/** Off-chain state (room chat, squad registry and proposals, display names): one JSON file. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export interface ChatMessage {
  id: number;
  room: number;
  author: string;
  name: string;
  text: string;
  at: number;
}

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
  chat: ChatMessage[];
  squads: Squad[];
  proposals: Proposal[];
  names: Record<string, string>;
  nextChat: number;
}

export class Store {
  data: Data;
  constructor(readonly file: string) {
    this.data = existsSync(file)
      ? JSON.parse(readFileSync(file, "utf8"))
      : { chat: [], squads: [], proposals: [], names: {}, nextChat: 1 };
  }
  save() {
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(this.file, JSON.stringify(this.data, null, 1));
  }
}
