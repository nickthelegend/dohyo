import { SocialClient } from "@dohyo/sdk";
import { SERVER, type SquadMatch, type SquadWaiting } from "./server";

/** This page's one connection to the social server. */
export const social = new SocialClient({ server: SERVER });

/** A squad's search for a rival. Asking while signed in as a member also tells the server that the squad is still here. */
export const squadMatch = (id: string) => social.game<SquadMatch>("GET", `/squads/${id}/match`);
/** Looks for a rival, or stops looking. Members only, by their chat sign-in. */
export const setSquadMatch = (id: string, want: Omit<SquadWaiting, "id" | "name"> | null) => social.game<SquadMatch>("POST", `/squads/${id}/match`, want ?? { leave: true });
