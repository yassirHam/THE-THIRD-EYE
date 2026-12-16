# Security & Privacy Policy

## Reporting a Vulnerability
Report security or data-integrity issues by opening a private security advisory on [github.com/yassirHam/THE-THIRD-EYE](https://github.com/yassirHam/THE-THIRD-EYE/security/advisories) or contacting the Parallax Zero maintainers via GitHub issues for non-sensitive bugs.

## Privacy & Data Handling
- **Zero tracking:** The web application uses no third-party analytics, advertising scripts, or cross-site tracking cookies.
- **Browser-local CSV analysis (`/lab` → Analyze CSV):** Uploaded CSV files are parsed, validated, hashed (SHA-256 via Web Crypto API), and exported to printable HTML reports strictly inside the user's browser tab. Uploaded files are never transmitted to any server.
- **Anonymous Blind Pilot (`/pilot`):**
  - Requires explicit opt-in consent and `prior_exposure = no` before starting.
  - Generates a random anonymous participant code (`P-XXXXXX`); collects no names, email addresses, or IP-linked profiles in the study payload.
  - Server-side validation (`frontend/server/pilotSubmission.mjs`) strictly validates schemas, drops unknown fields, caps request payload size (`64 KB`), and sanitizes spreadsheet formula prefixes (`=`, `+`, `-`, `@`) in `docs/pilot-collector/Code.gs` before writing.
- **Static artifacts & credentials:** All public benchmark artifacts are read-only static JSON files verified by SHA-256 checksums. No NASA Earthdata tokens, webhook URLs, or signing secrets are committed to this repository (enforced by automated secret scans in `docs/submission/check_submission_readiness.py`).
- **HTTP security headers:** Production deployments on Vercel serve `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, and `Permissions-Policy: camera=(), microphone=(), geolocation=()` across all routes (`frontend/vercel.json`).
