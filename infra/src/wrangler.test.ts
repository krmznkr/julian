import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { RATE_LIMITS, WORKER_SECRETS } from "./config.ts";
import { renderWranglerConfig, WRANGLER_CONFIG_PATH, wranglerConfig } from "./wrangler.ts";

const checkedIn = readFileSync(
  fileURLToPath(new URL(`../../${WRANGLER_CONFIG_PATH}`, import.meta.url)),
  "utf8",
);

describe("config", () => {
  it("uses periods the rate limiting binding accepts and distinct namespaces", () => {
    expect(RATE_LIMITS.every((limit) => limit.period === 10 || limit.period === 60)).toBe(true);
    const ids = RATE_LIMITS.map((limit) => limit.namespaceId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("keeps the documented limits", () => {
    expect(RATE_LIMITS.map(({ binding, limit, period }) => [binding, limit, period])).toEqual([
      ["SITE_RATELIMIT", 240, 60],
      ["OAUTH_RATELIMIT", 12, 60],
    ]);
  });
});

describe("wranglerConfig", () => {
  const config = wranglerConfig();

  it("routes every request through the Worker with an SPA fallback", () => {
    expect(config.assets).toMatchObject({
      directory: "../web/dist",
      not_found_handling: "single-page-application",
      run_worker_first: true,
    });
  });

  it("serves only the production domain", () => {
    expect(config).toMatchObject({
      name: "julian",
      preview_urls: false,
      workers_dev: false,
      vars: { APP_CHANNEL: "dev" },
      routes: [{ pattern: "julian.krmznkr.com", custom_domain: true }],
    });
    expect(config).not.toHaveProperty("env");
  });

  it("never carries a secret", () => {
    const rendered = renderWranglerConfig();
    expect(rendered).not.toMatch(/GOCSPX-/);
    expect(WORKER_SECRETS.every((name) => !rendered.includes(name))).toBe(true);
  });

  it("matches the checked-in apps/edge/wrangler.jsonc", () => {
    expect(checkedIn).toBe(renderWranglerConfig());
  });
});
