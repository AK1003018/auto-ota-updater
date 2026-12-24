# Antigravity Marketplace Submission Checklist

Use this checklist before submitting **`live-ota-updater`** to the Google Antigravity Plugin Marketplace.

## 1. Repository & Metadata Verification
- [x] `plugin.json` includes `$schema` (`https://antigravity.google/schemas/v1/plugin.json`).
- [x] Only official top-level fields are used (`$schema`, `name`, `displayName`, `version`, `description`, `logo`, `author`, `homepage`, `repository`, `suggestedPrompts`).
- [x] `name` is lowercase kebab-case (`live-ota-updater`) with no reserved prefixes (`antigravity`, `gemini`, `claude`, `cursor`).
- [x] Exactly 3 crisp `suggestedPrompts` are provided.
- [x] `logo` points to a relative square SVG (`assets/logo.svg`) with ~10% margin and transparent background.
- [x] `author`, `homepage`, `repository`, `LICENSE` (**Apache-2.0**), and **`NOTICE`** attribution file are populated (`Anish Ashish Kolhe`, `https://github.com/AK1003018/auto-ota-updater`).
- [ ] Optional: Update `author.url` if you prefer a personal portfolio domain (`https://anishkolhe.space`) instead of `https://github.com/AK1003018`.

## 2. Automated Checks
- [x] Run the built-in zero-dependency test suite (`8 passed, 0 failed`):
  ```bash
  node tests/plugin-check.mjs
  ```
- [x] Run strict official Antigravity CLI validation (**0 errors, 0 warnings** — `Validation passed`):
  ```bash
  agy plugin validate --strict .
  ```
- [x] Test local installation and discovery:
  ```bash
  agy plugin install .
  agy plugin list
  ```

## 3. Visual & UX QA
- [x] Confirm all 3 skills (`live-ota-updater`, `ota-audit`, `ota-hosting-config`) load cleanly *(verified via live `GetAllPlugins` RPC & `agy plugin list`)*.
- [ ] Inspect `assets/logo.svg` in both **Light** and **Dark** Antigravity themes.
- [ ] Smoke-test each of the 3 `suggestedPrompts` against a sample Vite/React or Capacitor project.

## 4. Publish & Submit
- [x] Initialize git, commit cleanly, and tag `v1.0.0` (and `v1.0.1` for the Apache-2.0 + `NOTICE` release).
- [x] Push to public GitHub repository: `https://github.com/AK1003018/auto-ota-updater` (with GitHub Release).
- [ ] Submit the repository URL and validated package details through the official **Antigravity Marketplace partner intake form**: https://forms.gle/2EX5RFYPoJe1UgxR9
