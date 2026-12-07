# Production audit: WealthOS (December 2026)

Method: inspect, identify, fix, test, verify. Everything below was executed in a sandbox with Node 22 and PostgreSQL 16. Nothing was run against real Supabase, Stripe, Sentry or Resend accounts.

## 1. Health summary
Well-engineered codebase. Defence in depth was already present: RLS on every table, permission checks inside every server action and API route, MFA gate for staff, HMAC and Stripe signature verification with replay windows, immutable audit log. No critical vulnerability was found. The confirmed defects were one stored-XSS path, several hardening gaps, a failing CI gate and compliance gaps.

## 2. Issues discovered: 14 (0 critical, 1 high, 6 medium, 7 low)
## 3. Critical fixed: none found
## 4. High fixed
- **H1 JSON-LD stored XSS** (newsroom, media, layout). `JSON.stringify` does not escape `<`; CMS title containing `</script>` would execute (CSP allows inline scripts). Fixed with `lib/json-ld.ts`; regression test added.
## 5. Medium fixed
- **M1** Rate limiting, login throttling and failed-login alerts were per-process memory (ineffective on serverless/multi-instance). New atomic DB limiter (migration 0009, `cc.rate_hit`), wired into login, signup, reset, resend, inquiries, ingest. Falls back to in-memory if DB is unreachable.
- **M2** Client IP taken from the left-most X-Forwarded-For (spoofable) -> `lib/client-ip.ts` (trusted-hop aware, tested).
- **M3** Ingest endpoint rate-limited by product slug **before** authentication, so anyone could exhaust a product's quota. Now per-IP pre-auth, per-product post-auth. Verified live.
- **M4** CI `npm audit` step failed (3 advisories in Sentry build plugin / vite) while README claimed 0. Lockfile updated: 0 vulnerabilities.
- **M5** No self-service data access/portability. Added `/api/account/export` (RLS-scoped, rate-limited, audited) and a button in Profile.
- **M6** Deletion request gave no feedback and ignored insert failure. Now confirms, dedupes, fails loudly.
## 6. Low fixed
- `javascript:`/`data:` URLs accepted for product website/app URLs (Zod `.url()`); now http(s) only.
- CSV export prefixed genuine negative numbers with `'`.
- Error helper echoed raw driver/PostgREST messages; now only curated messages (plain errors and DB `raise exception`).
- CSP: added `object-src 'none'`, `upgrade-insecure-requests` (prod). Added COOP, tighter Permissions-Policy.
- GitHub workflows: added least-privilege `permissions: contents: read`.
- Trigger functions in `cc` were EXECUTE-able by anon/authenticated (not exploitable as RPC); revoked.

## 7-12. Improvements by area
Security: above. Database: 0009 (additive, idempotent, verified on a populated DB; no data touched), new `ratelimit.sql` suite in `scripts/db-test.sh`. Frontend: privacy actions in Profile. Backend: shared limiter, client-ip, export route. Performance: no measurements were taken, so no performance claims are made. Mobile: not applicable (Next.js web app, no Expo/native code in the archive).

## 13. Test results (before -> after)
| Gate | Before | After |
|---|---|---|
| Typecheck | PASS | PASS |
| Unit + a11y (vitest) | 99/99 | 105/105 |
| HTTP smoke (live prod build) | 33/33 | 35/35 |
| DB suites (fresh DB, 0001-0009) | 4/4 | 5/5 |
| npm audit | 3 vulns (1 high) | 0 |
| Manual RLS attack simulation (A/B customers, anon) | n/a | 17/17 blocked |
## 14. Build: `next build` succeeded before and after.

## 15. Remaining issues
1. CSP `script-src 'unsafe-inline'` (Medium). Nonces would force every ISR page to render dynamically; decision needed. XSS sink that made this exploitable is fixed.
2. Stripe subscription events are applied last-write-wins; out-of-order delivery can briefly show stale status (Low-Medium).
3. Document version number is read-modify-write; concurrent uploads of one document are rejected by the unique constraint rather than queued (Low).
4. `x-forwarded-host` is trusted by the same-origin check; fine on Vercel, review on other hosts (Low).
5. No breached-password screening in app code (enable in Supabase Auth).

## 16. Manual actions required (BLOCKED for me)
- Playwright e2e: browser binaries could not be downloaded in the sandbox. Run `npm run e2e` in CI.
- Run migrations 0001-0009 on staging, then production, after a backup/PITR snapshot.
- Supabase dashboard: enable leaked-password protection, email confirmation, MFA, PITR backups, custom SMTP, Auth rate limits; confirm `cc` is an exposed schema and the private `documents` bucket exists.
- Set `TRUSTED_PROXY_HOPS` if not on Vercel. Set all secrets in the host; rotate any that ever appeared in chat or commits.
- Real-device testing, Lighthouse, load test (no capacity claim is possible without it), uptime and Sentry alert routing, rollback drill.
- Verify Stripe webhook end-to-end with the Stripe CLI against staging.
### Legal and regulatory (software cannot certify this; needs counsel)
- Privacy Policy and Terms finished by an attorney, then `NEXT_PUBLIC_LEGAL_REVIEWED=true`.
- EU/UK: lawful basis and records of processing, DPAs with Supabase/Vercel/Stripe/Sentry/Resend, international-transfer mechanism (SCCs / Data Privacy Framework) for US hosting, Art. 27 representative if you target EU/UK without an establishment, breach-notification procedure (72h), ePrivacy cookie consent before adding any analytics, EU 14-day withdrawal wording and VAT handling, European Accessibility Act for e-commerce.
- US: CCPA/CPRA notices (and opt-out signals if you share/sell data), state auto-renewal and cancellation rules, sales-tax collection, COPPA (set an age gate: 13+/16+).
- Deletion requests are handled by staff; define the SLA (30 days GDPR, 45 days CCPA) and the retention exception for tax records.

## 17. Verdict: CONDITIONALLY READY
Code-level release gates verified here pass. It is not PRODUCTION READY because e2e, staging integration with real Supabase/Stripe, performance measurement and legal review have not been done.
