// Typed errors for the app's effectful layer.
//
// These use `Schema.TaggedError` rather than hand-rolled `_tag` classes so
// the error payloads are schema-described: they can be encoded/decoded, they
// carry operation labels for diagnosis, and they stay discriminable in the
// Effect error channel instead of becoming untyped thrown values.
import { Schema } from "effect";

// A network/API failure while talking to Google (or the OAuth Worker proxy).
// `operation` labels the boundary that failed, which is what makes a report
// actionable; `status` is present when the failure came back as an HTTP status.
//
// `status` uses `Schema.optional`, not `optionalKey`: transport failures never
// saw a response, so callers legitimately construct this error with an explicit
// `status: undefined`. `optionalKey` would reject that at construction time.
export class GoogleApiError extends Schema.TaggedError<
  GoogleApiError,
  { readonly brand: unique symbol }
>()("Google.ApiError", {
  operation: Schema.String,
  message: Schema.String,
  status: Schema.optional(Schema.Finite),
  cause: Schema.Defect(),
}) {}

// The user is not authenticated (no valid or renewable token).
export class NotAuthenticatedError extends Schema.TaggedError<
  NotAuthenticatedError,
  { readonly brand: unique symbol }
>()("Google.NotAuthenticated", { message: Schema.String }) {}

// A local configuration problem (missing client id) or malformed OAuth state
// (missing PKCE verifier).
export class AuthConfigError extends Schema.TaggedError<
  AuthConfigError,
  { readonly brand: unique symbol }
>()("Google.AuthConfigError", { message: Schema.String }) {}

export type AppError = GoogleApiError | NotAuthenticatedError | AuthConfigError;

// The failure set every authenticated Google API call can produce.
export type GoogleApiFailure = GoogleApiError | NotAuthenticatedError;
