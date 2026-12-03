# Agent Note: Serve static skin assets with no-cache and weak ETag

Status: implemented

## Problem

`serveAsset` in `src/routes-v2.ts` previously served every skin asset under `/api/skin-center/v2/skins/<id>/assets/*` and `preview/*` with `cache-control: no-store`. Over remote or proxied connections, every page load re-downloaded background images and media in full. PR `#112` (`Poyo-Yon`, `fix(skin-center): serve static skin assets with no-cache plus weak ETag`, no prior collaborator review) switches static asset responses to `cache-control: no-cache` paired with a weak ETag (`W/"<sizeHex>-<mtimeMsRoundedHex>"`) and evaluates `If-None-Match` (wildcard, comma-separated list, and RFC 9110 weak comparison) before `Range` handling, returning a bodyless `304` without calling `readFileSync` when matched.

## Decision

Approve and squash-merge `#112` into `main` (squash commit `b2847ebd7faf657b9160156769db89b43bee7389`).

- Local isolated worktree verification (`HEAD` `ca39ca24e44d25db69d7aa235a87c063d0c064aa`, Node `v26.13.1`):
  - `pnpm build` + `git diff --exit-code -- lib`: passed (`lib/index.js` matches `src/`).
  - `pnpm skin-hooks:check`: `skin-hooks-registry: check OK`.
  - `pnpm skin-center:check`: `check OK (66 repo catalog skins; package ships blue-fantasy only)`.
  - `node --test scripts/*.test.mjs`: 51/51 passed.
  - `pnpm typecheck` (`tsc -p tsconfig.json --noEmit`): passed.
  - `pnpm exec vitest run tests/routes-v2.spec.ts`: 42/42 passed (including weak ETag revalidation, `W/` stripping, wildcard `*`, list match, conditional `Range` returning 304, and asset change invalidating stale ETag to 200).
  - `pnpm test`: 76 test files, 842/842 tests passed.
- GitHub Actions CI run `46931068659` (`skin catalog, typecheck, test and build` on pinned Node `24.22.3`): approved and completed with `success` in 35s.
- Dynamic/trust-gated endpoints (`stylesheet`, `patches`, `hooks.mjs`) retain `cache-control: no-store`.

## Alternatives considered

- **Extending ETag caching to `stylesheet`, `patches`, or `hooks.mjs` in the same PR.** Rejected: stylesheet responses depend on transform pipeline output and `hooks.mjs` enforces per-request hash/provenance verification, so keeping `no-store` avoids serving stale transforms or bypassing per-serve checks.
- **Blocking merge on deduplicating the two `statSync(abs)` calls in `serveAsset`.** Rejected: both calls are local stat checks on the happy path; left as a non-blocking follow-up note in the PR review.

## Consequences

- `dsh-skins` open PR queue returns to 0.
- Because `#112` touches only `src/routes-v2.ts`, `tests/routes-v2.spec.ts`, and `lib/index.js` (zero files under `skins/`), `dsh-web`'s `satellites/dsh-skins` gitlink remains at content commit `da2df184` and no `market/dist` rebuild is required until the next skin-center npm release or skin content change.
- Unverified boundary: static asset 200/304 revalidation was verified via `tests/routes-v2.spec.ts` HTTP tests and CI rather than a live `dsh web` browser reload capture in this session.
