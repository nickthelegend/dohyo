import "../../packages/sdk/src/old-names.ts";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { PRODUCT } from "../../packages/sdk/src/brand.ts";
import { HEAD } from "./src/head.ts";

export default defineConfig({
  plugins: [react(), { name: "product-name", transformIndexHtml: (html) => Object.entries({ PRODUCT, ...HEAD }).reduce((s, [k, v]) => s.replaceAll(`%${k}%`, v), html) }],
  define: { global: "globalThis" },
  resolve: {
    alias: {
      buffer: "buffer/",
      "@dohyo/sdk": fileURLToPath(new URL("../../packages/sdk/src/index.ts", import.meta.url)),
    },
  },
  server: { port: Number(process.env.DOHYO_WEB_PORT ?? 5190), strictPort: true, fs: { allow: ["../.."] } },
  build: { target: "es2022", chunkSizeWarningLimit: 3000 },
});
