# Security checklist

Run this before every release candidate and before applying to Drips Wave. It adapts a common pre-launch audit (exposed secrets, broken auth, weak database rules, unprotected API routes, form spam, payment issues, AI API abuse, privacy risks) to this stack: Soroban contracts, TypeScript/Fastify services on PostgreSQL, Next.js and Expo front ends. None of these projects use Supabase or Firebase, so "database rules" means PostgreSQL permissions and the service's own authorization checks.

## How to run the audit

Act as an application security engineer. Be skeptical and do not invent findings: if something cannot be verified from the code or a test, say so and mark it unverified. Produce, in this order:

1. Overall risk rating (Critical, High, Medium, Low) and whether the build is safe to release on testnet / mainnet.
2. The top five fixes before release.
3. Findings table: Issue | Severity | Verified? | Why it matters | How to fix | Location (file:line).
4. The manual tests below, with pass/fail.
5. Questions for the maintainer.

Severity: **Critical** means data breach, account takeover, loss or theft of funds, or secrets exposed. **High** is a serious flaw to fix before release. **Medium** should be fixed soon. **Low** is an improvement.

Save the result as `docs/security-audit-YYYY-MM-DD.md` in the repo.

## 1. Exposed secrets and keys

- [ ] No private keys, seed phrases, API keys or tokens in the repo or its git history (`gitleaks detect` over the full history).
- [ ] No secrets in front-end bundles: only `NEXT_PUBLIC_*` / `EXPO_PUBLIC_*` values reach the browser or app, and none of them is secret. Check the built output, not just the source.
- [ ] `.env` files are ignored; `.env.example` holds placeholders only.
- [ ] Service signing keys (oracles, keepers, relays) are loaded from the environment or a secret manager and never logged.
- [ ] Contract admin keys are not single keys on mainnet: use a multisig account.

## 2. Authentication and sessions

- [ ] Users sign in with SEP-10 (Stellar web authentication); the service verifies the challenge signature, the network passphrase, the home domain and the expiry.
- [ ] Session tokens (JWT) are short-lived, signed with a secret from the environment, and checked on every protected route.
- [ ] Logout and token expiry actually end access; no long-lived tokens in `localStorage` for privileged roles.
- [ ] Contracts: every state-changing function calls `require_auth()` on the right address, and there is a test proving the call fails without that signature.

## 3. Authorization and data access

- [ ] Every route checks that the caller may act on the specific record (no IDOR: changing an id in the URL must not reveal or change someone else's data). Write a test with user A requesting user B's record.
- [ ] Roles (admin, operator, verifier, clinic, lender) are enforced on the server or in the contract, never only by hiding buttons in the UI.
- [ ] Admin routes are separate, authenticated and audited.
- [ ] Contract admin functions read the admin from storage and require its authorization; admin transfer needs both old and new admin.

## 4. Database rules (PostgreSQL)

- [ ] The service connects with a role that has only the privileges it needs (no superuser, no `CREATE` in production).
- [ ] All queries are parameterized; no SQL built from strings.
- [ ] Rows that belong to users are always filtered by the authenticated owner in the query, not afterwards in code.
- [ ] Backups exist and a restore has been tested.

## 5. API routes and server logic

- [ ] Every route declares an input schema (Fastify JSON schema or zod) and rejects anything else.
- [ ] Rate limits on every public route (`@fastify/rate-limit`), stricter on sign-in, quote and webhook routes.
- [ ] Server never trusts client-supplied prices, amounts, roles, user ids or timestamps; it recomputes or looks them up.
- [ ] Error responses do not leak stack traces, SQL or internal ids.
- [ ] CORS allows only the project's own origins.

## 6. Forms and input handling

- [ ] Server-side validation for every form, not only in the browser.
- [ ] Public forms (sign-up, contact, invoice upload, evidence submission) have rate limits and a spam check (Cloudflare Turnstile or a similar challenge where bots are a risk).
- [ ] File uploads: size limit, type checked by content not extension, stored outside the web root, never executed; hashes computed for on-chain references.
- [ ] Output is escaped; no `dangerouslySetInnerHTML` with user content; a Content-Security-Policy header is set.

## 7. Payments, money and webhooks

- [ ] Amounts are integers in the asset's smallest unit end to end; no floats anywhere money flows.
- [ ] The service confirms a payment on chain (transaction hash, destination, asset, amount, memo) before treating it as paid; screenshots and client messages are never proof.
- [ ] Webhooks (anchors, SMS gateways, payment providers) verify the sender's signature, reject replays (timestamp + id), and are idempotent.
- [ ] Contracts: balances are conserved in tests; refunds and withdrawals cannot exceed what was deposited; a paused contract still lets users withdraw their own funds.
- [ ] Price, quote and fee values come from the server or the contract, not the client.

## 8. AI API abuse (only if a repo calls an AI model)

None of the ten projects needs an AI API in v1. If one is added:

- [ ] The AI key lives only on the server.
- [ ] Every AI route requires sign-in and has per-user rate limits and a monthly spending cap.
- [ ] User input is limited in size and treated as untrusted; the model's output is never executed or used to move money.

## 9. Admin and internal tools

- [ ] Admin pages are not reachable without an admin session; check by visiting them logged out.
- [ ] No role flags stored in `localStorage` or cookies that the client can edit.
- [ ] Debug, seed and test routes are disabled in production builds.

## 10. Privacy and data handling

- [ ] No personal data on chain: names, phone numbers, health data and documents are off-chain; the chain stores hashes or opaque ids.
- [ ] Only the data the product needs is collected; each field in the PRD has a reason.
- [ ] A privacy notice exists before public launch, and data can be deleted on request.
- [ ] Logs contain no tokens, keys, phone numbers or health data.

## 11. Deployment and configuration

- [ ] Debug mode off in production; source maps not public for services.
- [ ] Staging and production use different keys, databases and contract deployments.
- [ ] HTTPS everywhere; security headers set (CSP, HSTS, X-Content-Type-Options, Referrer-Policy, frame-ancestors).
- [ ] Dependencies audited (`npm audit --omit=dev`, `cargo audit`) with no unaddressed high or critical issues.

## Manual tests (must run)

- [ ] Logged out, try every protected page and API route; all must refuse.
- [ ] Create user A and user B; as A, try to read and change B's records through the UI and by editing ids in requests.
- [ ] Change ids, amounts and roles in requests with the browser dev tools or `curl`; the server must reject or recompute them.
- [ ] Check the browser's network tab and built JavaScript for keys or secrets.
- [ ] Submit oversized, malformed and script-containing input to every form.
- [ ] Send the same webhook twice and an unsigned webhook; the first must be idempotent, the second rejected.
- [ ] Try admin routes and contract admin functions as a normal user.
- [ ] Call each state-changing contract function without the required signature on testnet; it must fail.
