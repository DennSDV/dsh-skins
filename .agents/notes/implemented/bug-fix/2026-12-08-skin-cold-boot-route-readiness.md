# Agent Note: Skin Center cold-boot route readiness

Status: implemented

## Problem

On a cold boot the renderer can load the client bundle before the Skin Center fiber has registered `/api/skin-center/v2/catalog` and `/active`. Until then the host authentication gate answers 401. `bootSkinRuntime()` fetched the catalog once, swallowed the failure and adopted the stock page with no retry, so a correctly persisted skin stayed unpainted until a reload or a plugin toggle (issue #115).

## Decision

- Boot state is read as one attempt: refresh the catalog, then resolve `/active` when the document carries no skin stamp. A non-OK catalog or active response is an error; an active response must be explicitly checked before parsing JSON.
- The attempt runs through a bounded backoff of 250 ms, 500 ms, 1 s, 2 s, 4 s, 6 s and two 8 s waits, giving nine attempts over about 30 seconds. The delays are injectable for tests through `bootRetryDelaysMs`.
- After the bounded window the runtime stops retrying, logs one explicit boot-state failure and keeps the official default. It does not make routes anonymous, and it does not extend the existing adopt retry, which still covers stylesheet failures after a successful boot read.
- Disposal stops further attempts; a successful later attempt reads the persisted selection and uses the existing adoption path.

## Testing

- `tests/skin-boot-retry.spec.ts` covers a catalog 401 that clears after two backoffs, an active-route 401 after a successful catalog, the bounded failure that keeps the stock page and logs the truthful error, and the existing adopt-retry cases.

## Alternatives considered

- Making `/api/skin-center/v2/*` truly anonymous so the early request returns data: rejected because route authentication is a security contract; the route's existing Host connection or loopback fence must remain authoritative.
- Retrying forever: rejected because an actually missing or disabled plugin would keep a background loop alive and never settle the page.
- A single immediate retry: rejected because another plugin can activate tens of seconds after the renderer, so one retry does not cover the observed cold-boot window.
- Reloading the page: rejected because it loses the session UI and still races the same route registration.

## Consequences

- A cold boot may spend up to about 30 seconds waiting for the routes before settling on the official default.
- Each retry repeats the catalog request; the wait is bounded and the request is cheap, but the delay is visible in network traces.
- Authentication behavior is unchanged for genuinely unauthorized clients, and a failed boot is now visible in the console instead of silent.
