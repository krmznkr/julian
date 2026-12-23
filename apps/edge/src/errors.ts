// Every way a request can be turned away, as tagged errors.
//
// Each one knows its HTTP status and the response body it renders to, so the
// pipeline just fails with the right error and `toResponse` in `index.ts` is the
// single place errors become HTTP.
import { Schema } from "effect";

// Plain-text rejections for the whole site (bots, volumetric abuse).
export class BlockedClient extends Schema.TaggedError<
  BlockedClient,
  { readonly brand: unique symbol }
>()("BlockedClient", {}) {}

export class SiteRateLimited extends Schema.TaggedError<
  SiteRateLimited,
  { readonly brand: unique symbol }
>()("SiteRateLimited", {}) {}

// A PR preview whose PR has closed. CI points its alias at a build of main
// with the `closed` channel, so the branch's code stops running.
export class PreviewClosed extends Schema.TaggedError<
  PreviewClosed,
  { readonly brand: unique symbol }
>()("PreviewClosed", {}) {}

// JSON rejections for the OAuth proxy, in Google's `error` / `error_description` shape.
class OAuthRejected extends Schema.TaggedError<OAuthRejected, { readonly brand: unique symbol }>()(
  "OAuthRejected",
  {
    status: Schema.Finite,
    error: Schema.String,
    description: Schema.optional(Schema.String),
  },
) {}

export type EdgeError = BlockedClient | SiteRateLimited | PreviewClosed | OAuthRejected;

export const rejectOAuth = (status: number, error: string, description?: string) =>
  new OAuthRejected({ status, error, description });
