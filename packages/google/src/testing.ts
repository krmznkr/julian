// Test layer for the app's Effect service graph.
//
// Tests assemble the real services over a stubbed `fetch`, in-memory storage
// and recording navigation, rather than mutating globals and running through
// the shared app runtime. That matters here for a concrete reason:
// `FetchHttpClient.Fetch` is a `Context.Reference` whose default is resolved
// once per runtime, so a `vi.spyOn(globalThis, "fetch")` installed after the
// runtime is first used is silently ignored. Providing the reference explicitly
// makes the transport an ordinary, per-test dependency.
import { Effect, Layer, Ref } from "effect";
import { FetchHttpClient } from "effect/http";
import { AppConfigShape, appConfigLayerWith } from "./config";
import { keyValueStoreMemoryLayer } from "./key-value-store";
import { NavigationCall, recordingNavigationLayer } from "./navigation";
import { STORAGE_KEYS, tokenStoreLayer } from "./token-store";
import { googleHttpLayer } from "./google-http";
import { googleAuthLayer } from "./google-auth";
import { googleCalendarApiLayer } from "./google-calendar-api";
import { googleTasksLayer } from "./google-tasks";

export interface RecordedRequest {
  readonly url: string;
  readonly method: string;
  // Lowercased header names -> value, so tests can assert on what actually goes
  // on the wire (e.g. that no header shows up which would break CORS preflight).
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: string | undefined;
}

export interface FetchStub {
  // Requests seen so far, in order.
  readonly requests: Ref.Ref<ReadonlyArray<RecordedRequest>>;
  readonly layer: Layer.Layer<never>;
}

export const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

// Build a fetch stub from an ordered list of responses; the last response is
// reused once the list is exhausted so retries stay deterministic.
export const makeFetchStub = (
  responses: ReadonlyArray<Response | (() => Response)>,
): Effect.Effect<FetchStub> =>
  Effect.gen(function* () {
    const requests = yield* Ref.make<ReadonlyArray<RecordedRequest>>([]);
    const cursor = yield* Ref.make(0);
    const runSync = Effect.runSyncWith(yield* Effect.context<never>());

    const fetchImpl: typeof globalThis.fetch = (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const method =
        init?.method ?? (typeof input === "object" && "method" in input ? input.method : "GET");
      const headers = Object.fromEntries(
        new Headers(
          init?.headers ?? (typeof input === "object" && "headers" in input ? input.headers : {}),
        ).entries(),
      );

      const body =
        typeof init?.body === "string"
          ? init.body
          : init?.body instanceof Uint8Array
            ? new TextDecoder().decode(init.body)
            : undefined;

      runSync(Ref.update(requests, (seen) => [...seen, { url, method, headers, body }]));

      const index = runSync(Ref.getAndUpdate(cursor, (n) => n + 1));
      const entry = responses[Math.min(index, responses.length - 1)];
      if (entry === undefined) return Promise.reject(new Error("No stubbed response"));
      return Promise.resolve(typeof entry === "function" ? entry() : entry.clone());
    };

    return {
      requests,
      layer: Layer.succeed(FetchHttpClient.Fetch, fetchImpl),
    };
  });

export interface TestEnv {
  readonly fetch: FetchStub;
  readonly navigations: Ref.Ref<ReadonlyArray<NavigationCall>>;
}

// The full application graph over test transports.
export const layer = (options: {
  readonly fetch: FetchStub;
  readonly navigations: Ref.Ref<ReadonlyArray<NavigationCall>>;
  readonly storage?: Readonly<Record<string, string>> | undefined;
  readonly config?: Partial<AppConfigShape> | undefined;
}) => {
  const infrastructure = Layer.mergeAll(
    FetchHttpClient.layer.pipe(Layer.provide(options.fetch.layer)),
    keyValueStoreMemoryLayer(options.storage),
    recordingNavigationLayer(options.navigations),
  );

  const credentials = tokenStoreLayer.pipe(
    Layer.provideMerge(appConfigLayerWith(options.config)),
    Layer.provideMerge(infrastructure),
  );

  return Layer.mergeAll(
    googleCalendarApiLayer,
    googleTasksLayer,
    googleAuthLayer.pipe(Layer.provide(credentials)),
  ).pipe(Layer.provide(googleHttpLayer), Layer.provideMerge(credentials));
};

// Stored credentials for a signed-in user whose access token is still fresh.
export const validTokenStorage = (): Readonly<Record<string, string>> => ({
  [STORAGE_KEYS.accessToken]: "token",
  [STORAGE_KEYS.expiresAt]: String(Date.now() + 120_000),
});

// Stored credentials whose access token has expired but can be refreshed.
export const expiredTokenStorage = (): Readonly<Record<string, string>> => ({
  [STORAGE_KEYS.accessToken]: "old",
  // Past on the live clock and on a `TestClock`, which starts at 0.
  [STORAGE_KEYS.expiresAt]: "0",
  [STORAGE_KEYS.refreshToken]: "refresh",
});

// Assemble a fresh graph for one test case, with retries off unless asked for.
export const makeTestEnv = (options: {
  readonly responses: ReadonlyArray<Response | (() => Response)>;
  readonly storage?: Readonly<Record<string, string>>;
  readonly config?: Partial<AppConfigShape>;
}) =>
  Effect.gen(function* () {
    const fetch = yield* makeFetchStub(options.responses);
    const navigations = yield* Ref.make<ReadonlyArray<NavigationCall>>([]);
    return {
      fetch,
      navigations,
      layer: layer({
        fetch,
        navigations,
        storage: options.storage,
        // Absolute, because outside a browser there is no origin to resolve against.
        config: {
          retryTimes: 0,
          proxyBaseUrl: "http://localhost:3000/api/oauth",
          ...options.config,
        },
      }),
    };
  });
