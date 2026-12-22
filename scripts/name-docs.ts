/**
 * Puts the product's name (packages/sdk/src/brand.ts) in the docs, in place of an old one.
 *
 *   npx tsx scripts/name-docs.ts <old name>
 *
 * Only prose changes. Code, commands and links keep what they say, because package names, settings, files and the
 * deployed contracts don't change with the product's name.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PRODUCT } from "../packages/sdk/src/brand.ts";

const DOCS = ["README.md", "JUDGES.md", "TESTING.md", "SECURITY.md", "HACKATHON_SUBMISSION_FORM.md", "docs/ART.md"];
const old = process.argv[2];
if (!old || !/^\w+$/.test(old)) throw new Error("usage: npx tsx scripts/name-docs.ts <old name>");

const article = /^[aeiou]/i.test(PRODUCT) ? "an" : "a";
/** Fenced blocks, `code`, link targets and bare addresses. */
const KEEP = /(```[\s\S]*?```|`[^`\n]*`|\]\([^)\s]*\)|https?:\/\/[^\s)>|]+)/;
for (const file of DOCS) {
  const path = fileURLToPath(new URL(`../${file}`, import.meta.url));
  const before = readFileSync(path, "utf8");
  let n = 0;
  const after = before
    .split(KEEP)
    .map((part, i) => (i % 2 ? part : part.replace(new RegExp(`(\\b[Aa]n? )?\\b${old}\\b`, "g"), (_m, a?: string) => (n++, `${a ? (a[0] === "A" ? article[0].toUpperCase() + article.slice(1) : article) + " " : ""}${PRODUCT}`))))
    .join("");
  if (after !== before) writeFileSync(path, after);
  console.log(`${file}: ${n}`);
}
