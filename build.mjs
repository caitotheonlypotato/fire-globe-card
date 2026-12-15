// Builds dist/fire-globe-card.js: the card and MapLibre GL JS in one file, with no runtime downloads.
import { build } from "esbuild";
import { readFileSync, mkdirSync } from "node:fs";

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const maplibreLicense = readFileSync("node_modules/maplibre-gl/LICENSE.txt", "utf8").trim();
const cardVersion = readFileSync("src/fire-globe-card.js", "utf8").match(/CARD_VERSION = "([^"]+)"/)[1];

const banner = `/*!
 * Fire Globe Card ${cardVersion}
 * Copyright (c) 2026 caitotheonlypotato
 * Licensed under the MIT License. See LICENSE in the repository.
 *
 * This file includes MapLibre GL JS ${pkg.dependencies["maplibre-gl"]}, bundled unchanged, and its CSS.
 * MapLibre GL JS is licensed under the BSD 3-Clause License, reproduced below:
 *
 * ${maplibreLicense.split("\n").join("\n * ")}
 */`;

mkdirSync("dist", { recursive: true });
await build({
  entryPoints: ["src/fire-globe-card.js"],
  bundle: true,
  format: "iife",
  target: "es2020",
  minify: true,
  legalComments: "inline",
  loader: { ".css": "text" },
  banner: { js: banner },
  outfile: "dist/fire-globe-card.js",
});
console.log(`Built dist/fire-globe-card.js (card ${cardVersion}, MapLibre ${pkg.dependencies["maplibre-gl"]})`);
