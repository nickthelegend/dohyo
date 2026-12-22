import { SocialClient } from "@agon/sdk";
import { SERVER } from "./server";

/** This page's one connection to the social server. */
export const social = new SocialClient({ server: SERVER });
