import {
  ASSETS_DIRECTORY,
  COMPATIBILITY_DATE,
  GOOGLE_CLIENT_ID,
  RATE_LIMITS,
  WORKER,
} from "./config.ts";

export const WRANGLER_CONFIG_PATH = "apps/edge/wrangler.jsonc";

const HEADER = `// Generated from infra/src/config.ts by \`bun run --cwd infra wrangler:generate\`.
// Do not edit by hand: change infra/src/config.ts and regenerate.
`;

export const wranglerConfig = () => ({
  name: WORKER.name,
  compatibility_date: COMPATIBILITY_DATE,
  workers_dev: false,
  preview_urls: false,
  main: "src/index.ts",
  assets: {
    directory: ASSETS_DIRECTORY,
    html_handling: "auto-trailing-slash",
    not_found_handling: "single-page-application",
    binding: "ASSETS",
    run_worker_first: true,
  },
  vars: {
    GOOGLE_CLIENT_ID,
    APP_VERSION: "unknown",
    APP_CHANNEL: WORKER.channel,
    APP_COMMIT: "unknown",
  },
  ratelimits: RATE_LIMITS.map((limit) => ({
    name: limit.binding,
    namespace_id: limit.namespaceId,
    simple: { limit: limit.limit, period: limit.period },
  })),
  routes: [{ pattern: WORKER.domain, custom_domain: true }],
});

export const renderWranglerConfig = (): string =>
  `${HEADER}${JSON.stringify(wranglerConfig(), null, 2)}\n`;
