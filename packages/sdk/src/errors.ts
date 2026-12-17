/** Contract error codes by contract, mirrored from the Rust enums. */
export const CLASH_ERRORS: Record<number, string> = {
  1: "NotFound", 2: "StakeTooSmall", 3: "BadStart", 4: "BadRounds", 5: "UnknownMarket", 6: "NotOpen",
  7: "LateJoin", 8: "CannotFightYourself", 9: "SameSide", 10: "NotInvited", 11: "TooEarly",
  12: "AlreadySettled", 13: "OraclePending", 14: "NotMatched", 15: "NotCreator", 16: "WrongSide",
};

export const ROOMS_ERRORS: Record<number, string> = {
  1: "RoomNotFound", 2: "BadPeriod", 3: "BadName", 4: "UnknownMarket", 5: "BetTooSmall", 6: "BadLock",
  7: "RoundLocked", 8: "TooFarAhead", 9: "InsufficientBalance", 10: "SideLocked", 11: "RoundFull",
  12: "TooEarly", 13: "AlreadySettled", 14: "OraclePending", 15: "NoBets", 16: "BadAmount",
};

export const ROYALE_ERRORS: Record<number, string> = {
  1: "NotFound", 2: "StakeTooSmall", 3: "BadStart", 4: "BadSize", 5: "UnknownMarket", 6: "DuplicateMarket",
  7: "NotOpen", 8: "LateJoin", 9: "Full", 10: "AlreadyIn", 11: "PickTaken", 12: "TooEarly", 13: "NotLive",
  14: "DrawPending", 15: "OraclePending", 16: "NotCreator",
};

/** Plain-language text for the errors a player can hit. */
export const FRIENDLY: Record<string, string> = {
  LateJoin: "This fight already started: joins close at the start boundary.",
  TooEarly: "Not yet: the oracle round this needs has not closed.",
  OraclePending: "Reflector has not published that boundary price yet. Try again in a minute.",
  AlreadySettled: "Already settled.",
  SameSide: "You can't take the same side as your opponent.",
  InsufficientBalance: "Not enough XLM in your room wallet. Deposit first.",
  RoundLocked: "This round has locked. Bet on the next one.",
  StakeTooSmall: "The minimum stake is 0.1 XLM.",
  BetTooSmall: "The minimum bet is 0.1 XLM.",
  NotInvited: "This challenge is reserved for someone else.",
  DrawPending: "Waiting for the drand round that deals the assets.",
  Full: "This royale is full.",
  PickTaken: "Someone already holds that asset.",
};

export class AgonError extends Error {
  constructor(
    message: string,
    readonly code?: number,
    readonly name_?: string,
  ) {
    super(message);
    this.name = "AgonError";
  }
}

/** Turns a simulation or submit failure into a named contract error when possible. */
export function explain(e: unknown, table: Record<number, string>): AgonError {
  const text = typeof e === "string" ? e : e instanceof Error ? e.message : JSON.stringify(e);
  const m = /Error\(Contract, #(\d+)\)/.exec(text);
  if (m) {
    const code = Number(m[1]);
    const name = table[code] ?? `ContractError${code}`;
    return new AgonError(`${name} (Error(Contract, #${code}))${FRIENDLY[name] ? ": " + FRIENDLY[name] : ""}`, code, name);
  }
  return new AgonError(text.length > 600 ? text.slice(0, 600) + "…" : text);
}
