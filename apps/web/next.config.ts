import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // No cacheComponents / partialPrefetching: pages render in the browser, and on Cloudflare (OpenNext,
  // no incremental cache) the prerendered-shell path hung every page request.
  transpilePackages: ["@bats/sdk", "@bats/launch"],
  turbopack: {
    // The privacy SDK's Poseidon hasher (@lightprotocol/hasher.rs, browser-fat build by default).
    // Its wasm is embedded; the `new URL("<name>.wasm", import.meta.url)` fallback never runs, but the bundler still
    // resolves it at build time, so point those names at the files the package exports.
    resolveAlias: {
      "hasher_wasm_simd_bg.wasm": "@lightprotocol/hasher.rs/simd.wasm",
      "light_wasm_hasher_bg.wasm": "./node_modules/@lightprotocol/hasher.rs/dist/light_wasm_hasher_bg.wasm",
      "./hasher_wasm_simd_bg.wasm": "@lightprotocol/hasher.rs/simd.wasm",
      "./light_wasm_hasher_bg.wasm": "./node_modules/@lightprotocol/hasher.rs/dist/light_wasm_hasher_bg.wasm",
    },
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
