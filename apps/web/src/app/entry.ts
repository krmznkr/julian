import { Cause, Effect, Layer } from "effect";
import { BrowserHost } from "effect/ui/html";
import { isProduction, startObservability } from "@julian/observability";
import { BUILD_INFO } from "@/lib/build-info";
import { Julian } from "./component";
import "@/styles/globals.css";

const telemetryBuild = {
  production: import.meta.env.PROD,
  channel: BUILD_INFO.channel,
  release: BUILD_INFO.commit,
  origin: window.location.origin,
};
const telemetry = startObservability(telemetryBuild);

// The boot placeholder in index.html stands in until the first render.
const root = document.getElementById("root")!;
root.replaceChildren();

Layer.launch(
  BrowserHost.mount(Julian, {}, root, {
    // The failure's context also holds calendar state. Only the Error may
    // cross the allowlisted telemetry boundary.
    fallback: (failure, h) => {
      if (isProduction(telemetryBuild))
        void telemetry
          .then((report) => report?.(Cause.squash(failure.cause)))
          .catch(() => undefined);
      return h.main
        .class("flex min-h-dvh items-center justify-center bg-background px-6 text-sm")
        .attr("role", "alert")
        .children("Something went wrong. Reload the page to try again.");
    },
  }),
).pipe(Effect.runFork);
