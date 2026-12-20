import { build } from "esbuild";
import { writeFile, readdir, readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
await build({
  entryPoints: ["client/app.js"],
  bundle: true,
  minify: true,
  outdir: "public/dist",
  format: "esm",
  loader: { ".woff2": "file", ".woff": "file", ".ttf": "file" },
  target: "es2022",
});
const assets = [
  "/",
  "/index.html",
  "/manifest.json",
  "/icon.svg",
  ...(await readdir("public/dist"))
    .filter((f) => f.endsWith(".woff2") || /app\.(css|js)/.test(f))
    .map((f) => "/dist/" + f),
];
const hash = createHash("sha256");
for (const path of assets.slice(1))
  hash.update(await readFile("public" + path));
await writeFile(
  "public/dist/cache.js",
  "self.shell=" +
    JSON.stringify(assets) +
    ';self.version="coco-' +
    hash.digest("hex").slice(0, 14) +
    '"',
);
