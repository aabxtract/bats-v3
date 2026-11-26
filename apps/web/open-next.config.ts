import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// Defaults: no incremental cache. Pages read the chain and the indexer in the browser; the only server
// routes are /api/launch and /api/metadata.
export default defineCloudflareConfig();
