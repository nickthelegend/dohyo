/** Contract error codes by contract, mirrored from the Rust enums. */
export const CLASH_ERRORS: Record<number, string> = {
  1: "NotFound", 2: "StakeTooSmall", 3: "BadStart", 4: "BadRounds", 5: "UnknownMarket", 6: "NotOpen",
  7: "LateJoin", 8: "CannotFightYourself", 9: "SameSide", 10: "NotInvited", 11: "TooEarly",
  12: "AlreadySettled", 13: "OraclePending", 14: "NotMatched", 15: "NotCreator", 16: "WrongSide",
  17: "BellTooClose",
};

export const ROOMS_ERRORS: Record<number, string> = {
  1: "RoomNotFound", 2: "BadPeriod", 3: "BadName", 4: "UnknownMarket", 5: "BetTooSmall", 6: "BadLock",
  7: "RoundLocked", 8: "TooFarAhead", 9: "InsufficientBalance", 10: "SideLocked", 11: "RoundFull",
  12: "TooEarly", 13: "AlreadySettled", 14: "OraclePending", 15: "NoBets", 16: "BadAmount",
  17: "BellTooClose",
};

export const ROYALE_ERRORS: Record<number, string> = {
  1: "NotFound", 2: "StakeTooSmall", 3: "BadStart", 4: "BadSize", 5: "UnknownMarket", 6: "DuplicateMarket",
  7: "NotOpen", 8: "LateJoin", 9: "Full", 10: "AlreadyIn", 11: "PickTaken", 12: "TooEarly", 13: "NotLive",
  14: "DrawPending", 15: "OraclePending", 16: "NotCreator", 17: "BellTooClose",
};

export const SEASON_ERRORS: Record<number, string> = {
  1: "NoSuchFight", 2: "NotFinal", 3: "AlreadyRecorded", 4: "SeasonClosed", 5: "SeasonRunning", 6: "AmountTooSmall",
  7: "BadSeason", 8: "BadName", 9: "AlreadyScored", 10: "BadLength",
};

export const SQUADS_ERRORS: Record<number, string> = {
  1: "NoSuchSquad", 2: "BadName", 3: "BadKey", 4: "AlreadyIn", 5: "SquadFull", 6: "NotFounder", 7: "NotMember",
  8: "TooManySquads", 9: "VaultMismatch",
};

export const QUICK_ERRORS: Record<number, string> = {
  1: "NoSuchBout", 2: "StakeTooSmall", 3: "UnknownCoin", 4: "AlreadyOpen", 5: "BoutTaken", 6: "CannotFightYourself",
  7: "SameCoin", 8: "NotMatched", 9: "AlreadyOver", 10: "NumberPending", 11: "PricePending",
};

export const LIVE_ERRORS: Record<number, string> = {
  1: "NoSuchBout", 2: "StakeTooSmall", 3: "UnknownCoin", 4: "AlreadyOpen", 5: "BoutTaken", 6: "CannotFightYourself",
  7: "SameCoin", 8: "NotMatched", 9: "AlreadyOver", 10: "StillRacing", 11: "WrongTime", 12: "WrongReporter",
  13: "MissingReports", 14: "MissingPrices", 15: "BoutTooLate", 16: "CallOffTooEarly", 17: "BadReporters",
};

/** Plain-language text for the errors a player can hit. */
export const FRIENDLY: Record<string, string> = {
  LateJoin: "This fight already started: joins close at the start boundary.",
  BellTooClose: "Too close to the bell: everything closes four minutes before it. Pick the next one.",
  TooEarly: "Not yet: the oracle round this needs has not closed.",
  OraclePending: "Reflector has not published that boundary price yet. Try again in a minute.",
  AlreadySettled: "Already settled.",
  AlreadyOpen: "You have a bout open already. Take it back first, or wait for your rival.",
  BoutTaken: "Somebody was faster, or the bout was taken back.",
  SameCoin: "Your rival has that coin. Pick another one.",
  PricePending: "One price is late. It's asked again, and after an hour both stakes go back.",
  StillRacing: "The 60 seconds aren't over yet.",
  MissingReports: "One price is late. It's asked again, and after an hour both stakes go back.",
  MissingPrices: "One price is late. It's asked again, and after an hour both stakes go back.",
  BoutTooLate: "Nobody finished this for an hour. Both stakes go back.",
  NumberPending: "The random number isn't out yet. It takes about ten seconds.",
  SameSide: "You can't take the same side as your opponent.",
  InsufficientBalance: "Not enough XLM in your room wallet. Deposit first.",
  RoundLocked: "This round has locked. Bet on the next one.",
  StakeTooSmall: "The minimum stake is 0.1 XLM.",
  BetTooSmall: "The minimum bet is 0.1 XLM.",
  NotInvited: "This challenge is reserved for someone else.",
  DrawPending: "Waiting for the drand round that deals the assets.",
  Full: "This royale is full.",
  PickTaken: "Someone already holds that asset.",
  AlreadyIn: "You already have a seat here.",
  AmountTooSmall: "The smallest contribution is 0.1 XLM.",
  SeasonRunning: "This season hasn't finished yet.",
  SeasonClosed: "This season is closed and its prizes are paid.",
  AlreadyRecorded: "This fight already counts toward the season.",
  SquadFull: "This squad already has its three members.",
  TooManySquads: "You're in 20 squads already.",
};

export const NOT_ENOUGH = "Not enough XLM for this.";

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
  if (e instanceof AgonError) return e;
  const text = typeof e === "string" ? e : e instanceof Error ? e.message : JSON.stringify(e);
  const m = /Error\(Contract, #(\d+)\)/.exec(text);
  if (m) {
    const code = Number(m[1]);
    const name = table[code] ?? `ContractError${code}`;
    return new AgonError(`${name} (Error(Contract, #${code}))${FRIENDLY[name] ? ": " + FRIENDLY[name] : ""}`, code, name);
  }
  return new AgonError(text.length > 600 ? text.slice(0, 600) + "…" : text);
}
