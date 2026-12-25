/**
 * What `pnpm close:season` was asked to do. Without `--close` it only looks: a flag that is forgotten or misspelt must never pay out a pot.
 */
export function seasonArgs(args: string[]) {
  const at = args.indexOf("--set"), set = at < 0 ? undefined : args[at + 1];
  if (at >= 0 && (!set || set.startsWith("--"))) throw new Error("--set needs the name of a set.");
  const odd = args.filter((a, i) => !["--close", "--look", "--running", "--set"].includes(a) && !(at >= 0 && i === at + 1));
  if (odd.length) throw new Error(`Unknown: ${odd.join(" ")}. There is --close, --running and --set <name>. Nothing was sent.`);
  const close = args.includes("--close"), running = args.includes("--running");
  if (close && args.includes("--look")) throw new Error("Either --look or --close. Nothing was sent.");
  if (close && running) throw new Error("The week that is still running can't be closed. Nothing was sent.");
  return { close, running, set };
}
