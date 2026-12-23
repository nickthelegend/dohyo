/**
 * Live relay check: the deployer (a plain G-account, address-credential auth)
 * creates the demo "XLM · 5 min" room; the Dohyo relay pays the fee.
 */
import "../packages/sdk/src/old-names.ts";
import { RoomsApi, signAuthWithKeypair, relay, market, txUrl } from "../packages/sdk/src/index.ts";
import { identity } from "./lib.ts";

const RELAY = process.env.DOHYO_RELAY_URL ?? "http://localhost:8787/relay";
const creator = identity("agon-deployer");
const health = await (await fetch(RELAY.replace(/\/relay$/, "/health"))).json();
const rooms = new RoomsApi(health.relay);
const tx = await rooms.createRoom(creator.publicKey(), "XLM · 5 min", market("XLM"), 300);
console.log("simulated room id", tx.result);
const call = await signAuthWithKeypair(tx, creator);
const sent = await relay(RELAY, call);
console.log("create_room via relay:", sent.data.hash, txUrl(sent.data.hash));
