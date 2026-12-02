// Bundles main, preloads and renderers with esbuild, and copies static files into dist/.
import { build } from "esbuild";
import { cpSync, rmSync, mkdirSync, readdirSync, existsSync, readFileSync } from "node:fs";

if (process.argv.includes("--test")) {
  rmSync("dist-test", { recursive: true, force: true });
  const tests = readdirSync("test").filter((f) => f.endsWith(".test.ts")).map((f) => `test/${f}`);
  await build({ entryPoints: tests, outdir: "dist-test", bundle: true, platform: "node", format: "esm", external: ["electron"], outExtension: { ".js": ".mjs" } });
  process.exit(0);
}

rmSync("dist", { recursive: true, force: true });
mkdirSync("dist", { recursive: true });

const common = { bundle: true, sourcemap: true, logLevel: "info" };

// Google sign-in client (Desktop app) from google-oauth.json, which is not in git.
// Without it the app runs with sample tasks.
let google = null;
if (existsSync("google-oauth.json")) {
  const j = JSON.parse(readFileSync("google-oauth.json", "utf8"));
  const c = j.installed ?? j;
  google = { clientId: c.client_id, clientSecret: c.client_secret };
} else if (process.argv.includes("--release")) {
  // An installer without Google sign-in would only show sample tasks.
  console.error("google-oauth.json is missing: the installer needs it (see README, Google sign-in).");
  process.exit(1);
} else console.warn("google-oauth.json not found: building with sample tasks");

await build({
  ...common,
  entryPoints: ["src/main/index.ts"],
  outfile: "dist/main/index.js",
  platform: "node",
  format: "cjs",
  // Firebase is bundled in (its Node build); koffi (native) and electron-updater stay in node_modules.
  external: ["electron", "koffi", "electron-updater"],
  define: { __GOOGLE_CLIENT__: JSON.stringify(google) },
});

// One preload + renderer per window.
for (const name of ["panel", "card", "dashboard", "companion", "celebrate"]) {
  await build({ ...common, entryPoints: [`src/preload/${name}.ts`], outfile: `dist/preload/${name}.js`, platform: "node", format: "cjs", external: ["electron"] });
  await build({ ...common, entryPoints: [`src/renderer/${name}.ts`], outfile: `dist/renderer/${name}.js`, platform: "browser", format: "iife" });
  cpSync(`src/renderer/${name}.html`, `dist/renderer/${name}.html`);
}

cpSync("assets", "dist/assets", { recursive: true, filter: (src) => !src.endsWith(".jpg") && !src.endsWith(".md") && !/[\\/]old$/.test(src) });
cpSync("content", "dist/content", { recursive: true });
