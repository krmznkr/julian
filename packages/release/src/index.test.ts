import { describe, expect, it } from "vitest";
import { appVersion, buildInfo, buildInputFromEnv, parseChannel } from "./index";

const commit = "0123456789abcdef";

describe("appVersion", () => {
  it("uses the release version as-is for stable", () => {
    expect(appVersion({ baseVersion: "1.4.0", channel: "stable", commit })).toBe("1.4.0");
  });

  it("marks local builds as dev", () => {
    expect(appVersion({ baseVersion: "0.1.5", channel: "dev", commit: "" })).toBe(
      "0.1.5-dev+unknown",
    );
  });
});

describe("helpers", () => {
  it("falls back to dev for unknown channels", () => {
    expect(parseChannel("stable")).toBe("stable");
    expect(parseChannel("nightly")).toBe("dev");
    expect(parseChannel(undefined)).toBe("dev");
  });

  it("reads CI inputs from the environment", () => {
    const fallback = { baseVersion: "0.1.5", commit: "fallbacksha" };
    expect(buildInputFromEnv({}, fallback)).toEqual({ ...fallback, channel: "dev" });
    expect(
      buildInputFromEnv({ APP_CHANNEL: "stable", APP_COMMIT: "abcdef0123" }, fallback),
    ).toEqual({ ...fallback, channel: "stable", commit: "abcdef0123" });
  });

  it("bundles version, channel and short commit", () => {
    expect(buildInfo({ baseVersion: "0.1.5", channel: "stable", commit })).toEqual({
      version: "0.1.5",
      channel: "stable",
      commit: "0123456",
    });
  });
});
