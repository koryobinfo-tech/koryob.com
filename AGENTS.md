# ViraForge AI — development instructions for coding agents

- This is a **v0.2.1 local development MVP**, not a public production SaaS. Review README.md and docs/IMPLEMENTATION_PLAN.md first.
- Preserve the established dark ViraForge interface while fixing real functionality. Do not substitute a generic UI.
- Implement functional buttons and tested workflows. When live payments or paid AI cannot run, show honest disabled/unavailable states, never fabricate a result.
- v0.2.1 includes two fal.ai adapters (Hailuo-02 text/image video); the private key and explicit daily spending limit are required for paid calls.
- Reuse the curated server-side model allowlist, atomic credit ledger, idempotency safeguards and private local file uploads. Never expose API keys to the browser.
- Develop on feature branches, with tests and PRs. Never force-push or modify other repositories.
- User develops on Windows, on E: drive, with Node.js 22.13+ and **no Docker**. Give clear CMD instructions.
- No real paid API calls, deployment, live billing, or database migration destructive actions without owner approval.
- The real connected GitHub repo name includes a trailing dot: `jumaxonsaidov4-collab/viraforge-ai.`.

- v0.3: Admin-controlled per-model/duration credit tariffs and USD package previews are stored in `model_tariffs` and `credit_packs`; do not bypass the server-side quote or allow arbitrary provider endpoint edits. Wan Fast max 5s and scheduled provider retirement 2027-01-04. No real payments.
