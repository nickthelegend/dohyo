/**
 * Everything the social server keeps, in one SQLite file next to the old JSON. Node's own SQLite, so nothing native to
 * build. The old file is read once, on the first start, and never written by this module.
 */
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLInputValue, type StatementSync } from "node:sqlite";
import { cleanName, cleanText, roomChannel } from "@dohyo/sdk";

const SCHEMA = `
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;

-- people and their keys
CREATE TABLE people (
  address TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', name_key TEXT NOT NULL DEFAULT '', picture TEXT NOT NULL DEFAULT '',
  bio TEXT NOT NULL DEFAULT '', private INTEGER NOT NULL DEFAULT 0, dms TEXT NOT NULL DEFAULT 'following', notify TEXT NOT NULL DEFAULT '{}',
  joined_at INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX people_name ON people (name_key);
CREATE TABLE challenges (
  nonce TEXT PRIMARY KEY, args TEXT NOT NULL, entry TEXT NOT NULL, expires_at INTEGER NOT NULL, ledger INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;
CREATE TABLE keys (
  key TEXT PRIMARY KEY, account TEXT NOT NULL, home TEXT NOT NULL, made_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, ended_at INTEGER,
  approval TEXT NOT NULL
) WITHOUT ROWID;
CREATE INDEX keys_account ON keys (account);
-- each signed action once: its answer is kept for a client that lost it
CREATE TABLE done (key TEXT NOT NULL, nonce TEXT NOT NULL, at INTEGER NOT NULL, result TEXT, PRIMARY KEY (key, nonce)) WITHOUT ROWID;
CREATE INDEX done_at ON done (at);

-- chat
CREATE TABLE messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, channel TEXT NOT NULL, by TEXT NOT NULL DEFAULT 'player', author TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL,
  text TEXT NOT NULL DEFAULT '', sticker TEXT, reply_to INTEGER, mentions TEXT NOT NULL DEFAULT '[]', card TEXT, hash TEXT, coach TEXT,
  deleted TEXT, nonce TEXT, proof TEXT, fact TEXT UNIQUE
);
CREATE INDEX messages_channel ON messages (channel, id);
CREATE INDEX messages_card ON messages (card) WHERE card IS NOT NULL;
CREATE TABLE reactions (
  message INTEGER NOT NULL, who TEXT NOT NULL, emoji TEXT NOT NULL, at INTEGER NOT NULL, proof TEXT NOT NULL, PRIMARY KEY (message, who, emoji)
) WITHOUT ROWID;
CREATE TABLE reads (who TEXT NOT NULL, channel TEXT NOT NULL, up_to INTEGER NOT NULL, PRIMARY KEY (who, channel)) WITHOUT ROWID;
CREATE TABLE dms (channel TEXT PRIMARY KEY, a TEXT NOT NULL, b TEXT NOT NULL, opened_by TEXT NOT NULL, state TEXT NOT NULL, at INTEGER NOT NULL) WITHOUT ROWID;
CREATE INDEX dms_a ON dms (a);
CREATE INDEX dms_b ON dms (b);

-- squads: what isn't on chain
CREATE TABLE squads (id TEXT PRIMARY KEY, about TEXT NOT NULL DEFAULT '', crest TEXT NOT NULL DEFAULT '', banner TEXT NOT NULL DEFAULT '', joining TEXT NOT NULL DEFAULT 'invite') WITHOUT ROWID;
CREATE TABLE channels (id TEXT PRIMARY KEY, squad TEXT NOT NULL, slug TEXT NOT NULL, topic TEXT NOT NULL DEFAULT '', slow_mode INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL) WITHOUT ROWID;
CREATE INDEX channels_squad ON channels (squad);
CREATE TABLE friends (squad TEXT NOT NULL, who TEXT NOT NULL, since INTEGER NOT NULL, PRIMARY KEY (squad, who)) WITHOUT ROWID;
CREATE INDEX friends_who ON friends (who);
-- when this server saw a keyholder take their seat: the contract doesn't keep it
CREATE TABLE seats (squad TEXT NOT NULL, who TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (squad, who)) WITHOUT ROWID;
CREATE TABLE removed (squad TEXT NOT NULL, who TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (squad, who)) WITHOUT ROWID;
CREATE TABLE invites (
  id TEXT PRIMARY KEY, code_hash TEXT NOT NULL UNIQUE, squad TEXT NOT NULL, by TEXT NOT NULL, at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
  uses INTEGER NOT NULL DEFAULT 0, max_uses INTEGER NOT NULL DEFAULT 0, revoked INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;

-- people towards each other
CREATE TABLE follows (who TEXT NOT NULL, whom TEXT NOT NULL, state TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (who, whom)) WITHOUT ROWID;
CREATE INDEX follows_whom ON follows (whom, state);
CREATE TABLE blocks (who TEXT NOT NULL, whom TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (who, whom)) WITHOUT ROWID;
-- what: an address or a channel
CREATE TABLE mutes (who TEXT NOT NULL, what TEXT NOT NULL, PRIMARY KEY (who, what)) WITHOUT ROWID;
CREATE TABLE reports (id INTEGER PRIMARY KEY, by TEXT NOT NULL, who TEXT NOT NULL, why TEXT NOT NULL, message INTEGER, post INTEGER, at INTEGER NOT NULL);
CREATE TABLE notices (
  id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL, kind TEXT NOT NULL, at INTEGER NOT NULL, read INTEGER NOT NULL DEFAULT 0, who TEXT,
  channel TEXT, message INTEGER, clash TEXT, squad TEXT, post INTEGER, text TEXT NOT NULL DEFAULT '', once TEXT, UNIQUE (owner, once)
);
CREATE INDEX notices_owner ON notices (owner, id);

-- calls
CREATE TABLE posts (id INTEGER PRIMARY KEY AUTOINCREMENT, author TEXT NOT NULL, at INTEGER NOT NULL, text TEXT NOT NULL, call TEXT, parent INTEGER, deleted INTEGER NOT NULL DEFAULT 0, proof TEXT NOT NULL);
CREATE INDEX posts_author ON posts (author, id);
CREATE INDEX posts_parent ON posts (parent, id);
CREATE INDEX posts_call ON posts (call) WHERE call IS NOT NULL;
CREATE TABLE likes (post INTEGER NOT NULL, who TEXT NOT NULL, at INTEGER NOT NULL, proof TEXT NOT NULL, PRIMARY KEY (post, who)) WITHOUT ROWID;

-- what the chain said last, so a restart doesn't ask for all of it again
CREATE TABLE facts (kind TEXT NOT NULL, id TEXT NOT NULL, value TEXT NOT NULL, final INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL, PRIMARY KEY (kind, id)) WITHOUT ROWID;

-- the stream's last day, for catching up
CREATE TABLE events (seq INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, scope TEXT NOT NULL, event TEXT NOT NULL);
-- the coach's day (UTC): questions by address, by squad and by all, and the nano-dollars spent
CREATE TABLE coach_use (day TEXT NOT NULL, who TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, who)) WITHOUT ROWID;
`;

/** Added later. A server without these tables can still open the file, so its version stays the same. */
const LATER = `
CREATE TABLE IF NOT EXISTS play_limits (
  who TEXT PRIMARY KEY, fights INTEGER, xlm INTEGER, next_fights INTEGER, next_fights_at INTEGER, next_xlm INTEGER, next_xlm_at INTEGER, break_until INTEGER
) WITHOUT ROWID;
-- what the relay was asked to start, two days' worth. With a hash: nobody could say yet whether it landed
CREATE TABLE IF NOT EXISTS plays (id INTEGER PRIMARY KEY, who TEXT NOT NULL, at INTEGER NOT NULL, stake INTEGER NOT NULL, hash TEXT, asked_at INTEGER);
CREATE INDEX IF NOT EXISTS plays_who ON plays (who, at);
-- a party game as it was last told, for its card
CREATE TABLE IF NOT EXISTS parties (id INTEGER PRIMARY KEY AUTOINCREMENT, channel TEXT NOT NULL, at INTEGER NOT NULL, state TEXT NOT NULL, party TEXT NOT NULL);
-- a fight's ring and how it was won, the same for everybody. seen: 0 when there were no minute prices to see it by
CREATE TABLE IF NOT EXISTS bouts (clash TEXT PRIMARY KEY, pull REAL, winner TEXT, technique TEXT, seen INTEGER) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS bouts_winner ON bouts (winner) WHERE winner IS NOT NULL;
-- which of a day's three goals somebody did
CREATE TABLE IF NOT EXISTS goals (who TEXT NOT NULL, day INTEGER NOT NULL, goal TEXT NOT NULL, PRIMARY KEY (who, day, goal)) WITHOUT ROWID;
-- the name an account signed for together with a transaction, before it ever signed in here. With the salt anybody can check it against the nonce on chain
CREATE TABLE IF NOT EXISTS named (address TEXT PRIMARY KEY, name TEXT NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL, at INTEGER NOT NULL) WITHOUT ROWID;
`;

export class Db {
  readonly raw: DatabaseSync;
  private readonly prepared = new Map<string, StatementSync>();

  constructor(file: string) {
    if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
    this.raw = new DatabaseSync(file);
    this.raw.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 3000;");
    const { user_version } = this.raw.prepare("PRAGMA user_version").get() as { user_version: number };
    if (user_version === 0) this.tx(() => this.raw.exec(`${SCHEMA} PRAGMA user_version = 1;`));
    else if (user_version !== 1) throw new Error(`${file} was written by a newer version of this server (schema ${user_version}).`);
    this.raw.exec(LATER);
  }

  private stmt(sql: string): StatementSync {
    let s = this.prepared.get(sql);
    if (!s) this.prepared.set(sql, (s = this.raw.prepare(sql)));
    return s;
  }
  get<T>(sql: string, ...p: SQLInputValue[]): T | undefined {
    return this.stmt(sql).get(...p) as T | undefined;
  }
  all<T>(sql: string, ...p: SQLInputValue[]): T[] {
    return this.stmt(sql).all(...p) as T[];
  }
  /** How many rows it changed. */
  run(sql: string, ...p: SQLInputValue[]): number {
    return Number(this.stmt(sql).run(...p).changes);
  }
  insert(sql: string, ...p: SQLInputValue[]): number {
    return Number(this.stmt(sql).run(...p).lastInsertRowid);
  }
  private depth = 0;
  /** All of it or none of it. A call inside another one joins it. */
  tx<T>(fn: () => T): T {
    if (this.depth) return fn();
    this.raw.exec("BEGIN IMMEDIATE");
    this.depth++;
    try {
      const out = fn();
      this.raw.exec("COMMIT");
      return out;
    } catch (e) {
      this.raw.exec("ROLLBACK");
      throw e;
    } finally {
      this.depth--;
    }
  }

  meta(key: string): string | undefined {
    return this.get<{ value: string }>("SELECT value FROM meta WHERE key = ?", key)?.value;
  }
  setMeta(key: string, value: string) {
    this.run("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", key, value);
  }
  close() {
    this.raw.close();
  }
}

/** Whoever signed for their name: in the chat, or together with a transaction. Names from before sign-in were never proven. */
export const PROVEN = "(EXISTS (SELECT 1 FROM keys WHERE account = people.address) OR EXISTS (SELECT 1 FROM named WHERE address = people.address))";

/** Two names that look the same are the same: case, width and spacing don't count. */
export const nameKey = (name: string) => name.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();

interface OldChat {
  room: number;
  author: string;
  text: string;
  at: number;
}

/**
 * Takes over the chat and the names of the JSON file, once. Nobody signed those, so the messages carry no proof and
 * the app marks them. Returns what it took, or null if it had been done before or there is no file.
 */
export function importOld(db: Db, file: string): { messages: number; names: number } | null {
  if (db.meta("imported") || !existsSync(file)) return null;
  const old = JSON.parse(readFileSync(file, "utf8")) as { chat?: OldChat[]; names?: Record<string, string> };
  return db.tx(() => {
    let names = 0;
    let messages = 0;
    const now = Date.now();
    for (const [address, raw] of Object.entries(old.names ?? {})) {
      const name = cleanName(String(raw));
      if (name) names += db.run("INSERT INTO people (address, name, name_key, joined_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING", address, name, nameKey(name), now);
    }
    for (const m of [...(old.chat ?? [])].sort((a, b) => a.at - b.at)) {
      const text = cleanText(String(m.text));
      if (text) messages += db.run("INSERT INTO messages (channel, author, at, text) VALUES (?, ?, ?, ?)", roomChannel(m.room), String(m.author), Number(m.at), text);
    }
    db.setMeta("imported", JSON.stringify({ at: now, messages, names }));
    return { messages, names };
  });
}
