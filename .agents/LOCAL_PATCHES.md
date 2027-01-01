# Local GSD Core Patches (`v1.26.0`)

This file tracks intentional local modifications applied on top of upstream `@opengsd/gsd-core@1.26.0` (installed via `npx --yes @opengsd/gsd-core@latest --antigravity --local`).

## 1. Machine-Specific Paths in `hooks.json` and `settings.json`

The GSD installer writes absolute paths for the machine where it ran:
- `.agents/hooks.json` references the local Node binary and `<repo-root>/.agents/hooks/gsd-antigravity-adapter.js`.
- `.agents/settings.json` references `~/<repo-path>/.agents/...`.

**On any other machine, checkout path, or user account:** Antigravity treats non-zero hook exits as fail-open, so those guards will not run until regenerated. Regenerate local paths for your checkout with:

```bash
npx --yes @opengsd/gsd-core@1.26.0 --antigravity --local
```

Then reapply the alias patches documented below (and re-pin `.agents/mcp_config.json` to `@opengsd/gsd-core@1.26.0` if overwritten).

## 2. Antigravity Tool-Alias Patches

To ensure GSD guards fire in harnesses that expose `view_file`, `write_to_file`, and `replace_file_content` alongside `read_file`, `write_file`, and `edit_file`:

- **`.agents/hooks.json`** (8 matchers expanded):
  - `gsd-prompt-guard`, `gsd-read-guard`, `gsd-worktree-path-guard`, `gsd-phase-boundary`: `^(?:write_file|write_to_file|edit_file|replace_file_content)$`
  - `gsd-workflow-guard`: `^(?:run_command|edit_file|replace_file_content|write_file|write_to_file)$`
  - `gsd-write-guard`: `^(?:write_file|write_to_file)$`
  - `gsd-read-injection-scanner`: `^(?:read_file|view_file)$`
  - `gsd-secret-read-guard`: `^(?:read_file|view_file|run_command)$`

- **`.agents/hooks/gsd-antigravity-adapter.js`** *(expected SHA-256 mismatch vs. `.agents/gsd-file-manifest.json:890`)*:
  - Added `TOOL_NAME_TO_CLAUDE` entries: `view_file -> Read`, `write_to_file -> Write`, `replace_file_content -> Edit`.
  - Added tool-scoped argument maps (`SCOPED_ARG_TO_CLAUDE`) with precedence over generic `Path`/`Content`:
    - `view_file`: `AbsolutePath -> file_path`
    - `write_to_file`: `TargetFile -> file_path`, `CodeContent -> content`
    - `replace_file_content`: `TargetFile -> file_path`, `TargetContent -> old_string`, `ReplacementContent -> new_string`
  - Extended `Append: true` (without `Overwrite: true`) → `Edit` handling to `write_to_file`.
  - **Manifest note:** `.agents/gsd-file-manifest.json` intentionally retains the upstream SHA-256 hash so future GSD upgrades detect this local patch rather than silently hiding drift.

## 3. Pinned MCP Package

- **`.agents/mcp_config.json`**: Pinned to `@opengsd/gsd-core@1.26.0` to stay aligned with the local `.agents/gsd-core/` runtime.
