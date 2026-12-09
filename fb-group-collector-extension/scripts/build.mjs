import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const distDir = path.join(rootDir, "dist");
const isWatch = process.argv.includes("--watch");

function copyStatic() {
  fs.mkdirSync(path.join(distDir, "icons"), { recursive: true });
  fs.mkdirSync(path.join(distDir, "popup"), { recursive: true });

  fs.copyFileSync(
    path.join(rootDir, "public", "manifest.json"),
    path.join(distDir, "manifest.json")
  );

  for (const size of [16, 32, 48, 128]) {
    const src = path.join(rootDir, "public", "icons", `icon-${size}.png`);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(distDir, "icons", `icon-${size}.png`));
    }
  }

  fs.copyFileSync(
    path.join(rootDir, "src", "popup", "index.html"),
    path.join(distDir, "popup", "index.html")
  );
}

const commonOptions = {
  bundle: true,
  sourcemap: isWatch,
  minify: !isWatch,
  target: ["chrome114"],
  define: {
    "process.env.NODE_ENV": JSON.stringify(isWatch ? "development" : "production"),
  },
};

const targets = [
  {
    ...commonOptions,
    entryPoints: [path.join(rootDir, "src", "background", "index.ts")],
    outfile: path.join(distDir, "background.js"),
    format: "esm",
  },
  {
    ...commonOptions,
    entryPoints: [path.join(rootDir, "src", "content", "index.ts")],
    outfile: path.join(distDir, "content.js"),
    format: "iife",
  },
  {
    ...commonOptions,
    entryPoints: [path.join(rootDir, "src", "popup", "main.tsx")],
    outfile: path.join(distDir, "popup", "popup.js"),
    format: "iife",
    loader: { ".css": "css" },
  },
];

async function run() {
  copyStatic();
  if (isWatch) {
    const contexts = await Promise.all(targets.map((t) => esbuild.context(t)));
    await Promise.all(contexts.map((c) => c.watch()));
    console.log("Watching Akari FB Group Collector extension...");
  } else {
    await Promise.all(targets.map((t) => esbuild.build(t)));
    console.log("Built Akari FB Group Collector extension into", distDir);
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
