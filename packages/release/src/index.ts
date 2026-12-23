// The product carries one semver version (root package.json, bumped by
// release-please). A local or CI build marks it as dev and adds the commit.
export const CHANNELS = ["stable", "dev"] as const;
export type Channel = (typeof CHANNELS)[number];

export interface BuildInfo {
  readonly version: string;
  readonly channel: Channel;
  readonly commit: string;
}

export interface BuildInput {
  readonly baseVersion: string;
  readonly channel: Channel;
  readonly commit: string;
}

export const parseChannel = (value: string | undefined): Channel =>
  CHANNELS.find((channel) => channel === value) ?? "dev";

export const shortCommit = (sha: string): string => sha.trim().slice(0, 7) || "unknown";

export const appVersion = ({ baseVersion, channel, commit }: BuildInput): string =>
  channel === "stable" ? baseVersion : `${baseVersion}-dev+${shortCommit(commit)}`;

export const buildInfo = (input: BuildInput): BuildInfo => ({
  version: appVersion(input),
  channel: input.channel,
  commit: shortCommit(input.commit),
});

// Reads the channel inputs the CI workflows set; anything missing means a local build.
export const buildInputFromEnv = (
  env: Readonly<Record<string, string | undefined>>,
  fallback: { readonly baseVersion: string; readonly commit: string },
): BuildInput => ({
  baseVersion: fallback.baseVersion,
  channel: parseChannel(env.APP_CHANNEL),
  commit: env.APP_COMMIT || fallback.commit,
});
