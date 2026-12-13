# Changelog

## 0.1.1

- The Atlassian connector uses the current endpoint, `https://mcp.atlassian.com/v2/mcp` (HTTP).
  The old `v1/sse` endpoint is deprecated and goes away on 2027-03-01. Regenerate to pick it up.
- `LICENSE` is the plain MIT text, so GitHub recognises it; the note about bundled community
  skills moved to `NOTICE`.

## 0.1.0 (first public release)

- Onboarding as a chat interview (`/mekhor:onboard`) or a local dashboard, across 11 sections, with
  a reason shown for every generated piece.
- Engineering workflow: `implement-ticket` (plan, one approval gate, test-first build, bounded
  verify, review and repair up to 3 rounds), `pr-open`, `pr-address`, `investigate-bug`,
  `explain-ticket`, `new-service`, `learn`.
- Docs workflow: BRD, FRD, technical plan, tech docs, release notes.
- Any language: 12 built-in stacks plus any language the admin names, with a generic plugin.
  Language-agnostic engineering principles for every source file.
- The organisation's blueprint ("How we build"): must and pattern rules with ids the reviewer cites,
  and reference repos that new services copy.
- Architecture map: evidence-backed, built per organisation, with a published snapshot so nobody
  needs every repo cloned; knowledge of what code can't show, grown through reviewed pull requests.
- Safety hooks, a per-branch review ledger, optional bundled community skills, and an optional
  Herdr workspace.
- A workflow check after every generation, and an optional live smoke test in a real Claude session.
