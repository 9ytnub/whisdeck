// Gives server/ what it takes from the app: the built pages, and what Claude is told. Run after pnpm build.
import { cpSync, existsSync, rmSync, writeFileSync } from "node:fs";
import { SYSTEM, TOOLS } from "../src/lib/assistant-tools.ts";

writeFileSync("server/lib/assistant.js", `// Made by scripts/server.mjs from src/lib/assistant-tools.ts. Change it there.\nexport const SYSTEM = ${JSON.stringify(SYSTEM)};\nexport const TOOLS = ${JSON.stringify(TOOLS, null, 1)};\n`);
if (!existsSync("out/dashboard.html")) throw new Error("out/dashboard.html is missing: run pnpm build first");
rmSync("server/public", { recursive: true, force: true });
cpSync("out", "server/public", { recursive: true });
console.log("server/ is ready to run or deploy");
