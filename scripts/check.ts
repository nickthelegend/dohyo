import { checkBout, readBout } from "../packages/sdk/src/index.ts";

try {
  const result = checkBout(await readBout(process.argv[2] ?? ""));
  console.log(result.lines.join("\n"));
  if (!result.ok) process.exitCode = result.ok === null ? 2 : 1;
} catch (e) {
  console.error("Could not check this bout.", (e as Error).message.split("\n")[0]);
  process.exitCode = 2;
}
