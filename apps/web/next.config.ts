import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // No cacheComponents / partialPrefetching: pages render in the browser, and on Cloudflare (OpenNext,
  // no incremental cache) the prerendered-shell path hung every page request.
  transpilePackages: ["@bats/sdk", "@bats/launch"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
