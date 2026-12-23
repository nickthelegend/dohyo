import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: { alias: { "@dohyo/sdk": fileURLToPath(new URL("../../packages/sdk/src/index.ts", import.meta.url)) } },
});
