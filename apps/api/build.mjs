// Bundles the API into dist/index.js. @twiggy/* workspace packages (raw .ts) are bundled in;
// every npm dependency stays external and is loaded from node_modules at runtime.
import { readFileSync } from "node:fs";
import { build } from "esbuild";

const pkg = JSON.parse(
  readFileSync(new URL("./package.json", import.meta.url), "utf8"),
);
const external = Object.keys({
  ...pkg.dependencies,
  ...pkg.peerDependencies,
}).filter((name) => !name.startsWith("@twiggy/"));

await build({
  absWorkingDir: import.meta.dirname,
  entryPoints: ["src/index.ts"],
  outfile: "dist/index.js",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  // platform "node" externalizes every package by default; allow bundling, then list the externals.
  packages: "bundle",
  external,
  sourcemap: true,
  logLevel: "info",
});
