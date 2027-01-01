# GSD Core + Superpowers Workflow (Always-On Workspace Rule)

This workspace uses two complementary workflows installed under `.agents/`:

- **[GSD Core](https://github.com/open-gsd/gsd-core) (`v1.26.0`)** — owns **chunk-based, multi-phase roadmap execution** (`.planning/`, fresh-context subagents, parallel waves, `.agents/hooks.json`, MCP server `gsd`).
- **[Superpowers](https://github.com/obra/superpowers) (`v7.1.0`, commit `522986d`)** — owns **engineering discipline inside every task** and standalone design/planning when not inside a GSD phase.

> **EXTREMELY IMPORTANT:** If you think there is even a 1% chance a skill applies to what you are doing, you **MUST** invoke that skill before any response or action — including clarifying questions, exploring the codebase, or writing code.

## Role Split: Which Workflow Owns What

| Situation | Primary Owner | Skills / Commands |
|-----------|---------------|-------------------|
| Onboarding this existing repo or starting/resuming a multi-phase roadmap | **GSD Core** | `/gsd-onboard` (first-time `.planning/` setup), `gsd-progress`, `gsd-next` |
| Multi-phase / chunked feature execution (phase loop) | **GSD Core** | `gsd-discuss-phase` → `gsd-plan-phase` → `gsd-execute-phase` → `gsd-verify-work` → `gsd-ship` |
| Standalone feature/design/plan outside a GSD phase | **Superpowers** | `brainstorming` → `writing-plans` (`docs/superpowers/plans/YYYY-MM-DD-<feature-name>.md`) → user approval → `executing-plans` or `subagent-driven-development` |
| Inside **every** implementation task (GSD or standalone) | **Superpowers** | `test-driven-development` (RED-GREEN-REFACTOR), `requesting-code-review` / `receiving-code-review`, `verification-before-completion`, `finishing-a-development-branch` |
| Bugs, test failures, or unexpected behavior | **Superpowers** | `systematic-debugging` before proposing any fix (or `gsd-debug` for persistent GSD phase debug logs) |
| 2+ independent tasks with no shared state | **Superpowers** | `dispatching-parallel-agents` (or GSD wave execution via `gsd-execute-phase`) |
| Media, YouTube, video & audio production | **Workspace Media** | `youtube-content-workflow`, `hyperframes`, `canvas-design`, `ffmpeg-bgm-auto-duck-loop`, `ffmpeg-lufs-voiceover-mastering`, `ffmpeg-screen-recording-zoom-polish` |
| Website, UI design, motion & copy | **Workspace Web** | `frontend-design`, `copywriting`, `ui-animation` |
| Browser & end-to-end UI testing | **Workspace Testing** | `webapp-testing` |

## Core Rules (Always Plan Before Coding)

1. **Check for relevant skills first.** Announce `"Using [skill] to [purpose]"` and follow the skill's checklist.
2. **Never run conflicting planners at once.** Inside a GSD phase (`.planning/` active), use `gsd-discuss-phase` → `gsd-plan-phase` → `gsd-execute-phase` — do **not** run `writing-plans` to duplicate the phase plan. Outside a GSD phase, use Superpowers (`brainstorming` → `writing-plans`).
3. **Never skip quality gates.** Whether executing a GSD wave or a Superpowers task:
   - Write failing tests first when behavior changes (`test-driven-development`).
   - Run real verification commands and inspect output before claiming done/fixed/passing (`verification-before-completion`).
   - Isolate non-trivial feature work when appropriate (`using-git-worktrees`).
4. **Use GSD namespace routers when exploring GSD skills** to keep context lean:
   - `gsd-ns-workflow`, `gsd-ns-project`, `gsd-ns-review`, `gsd-ns-context`, `gsd-ns-manage`, `gsd-ns-ideate`
5. **Do not initialize `.planning/` unprompted** — run `/gsd-onboard` (or `/gsd-new-project`) only when the user asks to start GSD tracking.
6. **Direct user instructions take precedence** over skills when the user explicitly opts out of a step.

## Red Flags (STOP — You're Rationalizing)

| Thought | Reality |
|---------|---------|
| "This is just a simple question" | Questions are tasks. Check for skills. |
| "I need more context first" | Skill check comes BEFORE clarifying questions. |
| "Let me explore the codebase first" | Skills tell you HOW to explore. Check first. |
| "I can check git/files quickly" | Files lack conversation context. Check first. |
| "This doesn't need a formal skill" | If a skill exists, use it. |
| "I remember this skill" | Skills evolve. Read the current version. |
| "The skill is overkill" | Simple things become complex. Use it. |
| "I'll just do this one thing first" | Check BEFORE doing anything. |
| "I know what that means" | Knowing the concept ≠ using the skill. Invoke it. |

## Installed Skills (`.agents/skills/`)

- **GSD Core (73 `gsd-*` skills, 65 subagents in `.agents/agents/`):** Entry routers `gsd-ns-workflow`, `gsd-ns-project`, `gsd-ns-review`, `gsd-ns-context`, `gsd-ns-manage`, `gsd-ns-ideate`; core loop `gsd-onboard`, `gsd-discuss-phase`, `gsd-plan-phase`, `gsd-execute-phase`, `gsd-verify-work`, `gsd-ship`, `gsd-quick`.
- **Superpowers (15):** `using-superpowers`, `writing-skills`, `diagnosing-superpowers`, `brainstorming`, `writing-plans`, `using-git-worktrees`, `executing-plans`, `subagent-driven-development`, `dispatching-parallel-agents`, `test-driven-development`, `systematic-debugging`, `verification-before-completion`, `requesting-code-review`, `receiving-code-review`, `finishing-a-development-branch`.
- **Workspace media, website & testing (10):** Media/YouTube: `youtube-content-workflow`, `hyperframes`, `canvas-design`, `ffmpeg-bgm-auto-duck-loop`, `ffmpeg-lufs-voiceover-mastering`, `ffmpeg-screen-recording-zoom-polish`; Website: `frontend-design`, `copywriting`, `ui-animation`; Testing: `webapp-testing`.

## Antigravity Tool Mapping

See `.agents/skills/using-superpowers/references/antigravity-tools.md` for full details:

| Action skills request | Antigravity equivalent |
|----------------------|----------------------|
| Invoke a skill | `lookup_skill` (or read `.agents/skills/<name>/SKILL.md`) |
| Dispatch a subagent | `invoke_subagent` (`self` for full-capability work, `research` for read-only) |
| Track tasks / todo checklist | `update_steps` or a markdown task artifact — **not** `manage_task` (which manages background processes) |
