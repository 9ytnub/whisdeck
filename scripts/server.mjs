// Gives server/ what it takes from the app: the built pages, and the logic both of them run. Run after pnpm build.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

// These become JavaScript as they are, so nothing is written twice. Whatever they import comes along.
const deck = "server/lib/deck", wanted = new Set(["assistant-tools", "files"]);
rmSync(deck, { recursive: true, force: true });
mkdirSync(deck, { recursive: true });
for (const name of wanted) {
  const source = readFileSync(`src/lib/${name}.ts`, "utf8");
  if (/^\s*["']use client["']/m.test(source)) throw new Error(`src/lib/${name}.ts is for the browser ("use client"), but the server needs what is imported from it. Move the shared part out.`);
  const code = stripTypeScriptTypes(source).replace(/^((?:import|export)\b[^"';=]*?\bfrom\s*["']|import\s*["'])(\.[^"']*)(["'])/gm, (_, before, path, after) => {
    const next = path.match(/^\.\/([\w-]+)\.ts$/)?.[1];
    if (!next) throw new Error(`src/lib/${name}.ts imports ${path}. The server can only take files beside it, named with .ts.`);
    wanted.add(next);
    return `${before}./${next}.js${after}`;
  });
  writeFileSync(`${deck}/${name}.js`, `// Made by scripts/server.mjs from src/lib/${name}.ts. Change it there.\n${code}`);
}
const { version = "0.0.0" } = JSON.parse(readFileSync("package.json", "utf8"));
writeFileSync("server/lib/version.js", `// Made by scripts/server.mjs from package.json.\nexport const VERSION = ${JSON.stringify(version)};\n`);

if (!existsSync("out/dashboard.html")) throw new Error("out/dashboard.html is missing: run pnpm build first");
rmSync("server/public", { recursive: true, force: true });
cpSync("out", "server/public", { recursive: true });
console.log("server/ is ready to run or deploy");
