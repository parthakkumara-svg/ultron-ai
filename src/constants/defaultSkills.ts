import type { AgentSkill } from '../types/ultron'

export const DEFAULT_AGENT_SKILLS: AgentSkill[] = [
  {
    id: 'skill-video-creator',
    name: 'video-creator',
    description:
      'Short-video hooks, 2.3 wps pacing, 2–4s cuts, 2–5 word captions, Veo/B-roll prompt order, and storyboard table.',
    assignedAgents: ['CREATOR'],
    enabled: true,
    content: `# Video Creator Skill (Short-Form & Reels)

## Core Rules
- **Hook First (0–3s):** Open with a concrete pattern interrupt, bold outcome, or visual tension — never "Hey guys" or slow intros.
- **Script Pacing (2.3 wps):** Budget spoken words strictly around **2.3 words per second** (e.g., ~69 words for 30s, ~138 words for 60s) so voiceover lands cleanly without rushing.
- **Cut & Pacing Plan (2–4s):** Change framing, B-roll, zoom, or on-screen text every **2–4 seconds** to retain viewers.
- **Captions (2–5 words):** Write punchy **2–5 word** caption chunks per beat synced to spoken emphasis.
- **Veo / B-Roll Prompt Order:** Specify \`[Subject + Action] → [Environment] → [Camera movement / lens] → [Lighting & mood] → [Style / aspect ratio]\`. Keep each prompt self-contained and concrete.

## Required Shot-by-Shot Table
Include a compact timing breakdown inside the script/notes using this exact column structure:

| Time | Voiceover | On screen | Caption | B-roll / prompt |
| --- | --- | --- | --- | --- |
| 0–3s | Hook line | Pattern-interrupt visual | 2–5 words | Concrete Veo/B-roll prompt |

## Quality Gate
- One clear viewer takeaway per video.
- End with a tight payoff or specific loop/CTA — never pad the ending.`,
  },
  {
    id: 'skill-marketer',
    name: 'marketer',
    description:
      'Outcome-first headlines, 5 hook angles, SEO/AI SEO structure, and strict no-fake-stats rule ([NEED PROOF]).',
    assignedAgents: ['MARKETER'],
    enabled: true,
    content: `# Marketer Skill (Conversion & AI SEO)

## Positioning & Copy Rules
- **Outcome Headline:** Lead with the concrete measurable outcome + audience + timeframe/constraint — never vague taglines.
- **5 Hook Angles:** When drafting hooks or ad tests, cover 5 distinct angles:
  1. Pain / Cost of inaction
  2. Specific Outcome / Transformation
  3. Contrarian / Myth-buster
  4. Curiosity / Mechanism
  5. Proof / Before-After (or clearly marked placeholder)
- **SEO & AI SEO Rules:** Use natural target keywords in headline and opening sentence, answer the core question directly in the first 2 lines for AI/answer-engine extraction, include clear entities and structured scannable sections.
- **No Fake Stats (STRICT):** Never fabricate percentages, revenue numbers, testimonials, user counts, or case studies. Whenever proof is missing, explicitly insert \`[NEED PROOF]\` instead of inventing a figure.

## Quality Gate
- Every CTA must be single, low-friction, and specific.
- Cut hype adjectives ("revolutionary", "game-changing") and replace with concrete mechanisms.`,
  },
  {
    id: 'skill-frontend-builder',
    name: 'frontend-builder',
    description:
      'Decide design tokens before code, 4/8/16/24/48/80 spacing scale, mobile-first 360px, 4.5:1 contrast, no generic AI look.',
    assignedAgents: ['BUILDER'],
    enabled: true,
    content: `# Frontend Builder Skill (Intentional UI Engineering)

## Decide Before Code
Before writing UI components, lock in:
1. Visual direction & mood (authentic to the product domain)
2. Palette (1 primary accent, restrained neutrals, semantic states)
3. Typography pairing & clear hierarchy
4. Core responsive layout skeleton

## Hard Layout & Accessibility Rules
- **Spacing Scale:** Stick strictly to the **4 / 8 / 16 / 24 / 48 / 80** px spacing rhythm for padding, gaps, and section spacing.
- **Mobile-First 360px:** Design and verify cleanly starting at **360px** width with zero horizontal overflow, usable touch targets (40–44px+), and clean progressive scaling upward.
- **Contrast (4.5:1):** Ensure body text and muted labels meet at least **4.5:1** contrast (3:1 for large display text/UI borders).
- **Avoid Generic AI Purple-Blue Look:** Never default to cliché purple/indigo-to-blue gradient SaaS templates, glowing neon blobs everywhere, or cookie-cutter card soup unless explicitly requested.

## Code Hygiene
- Reuse semantic tokens and modular components.
- Handle empty, loading, and error states cleanly.`,
  },
  {
    id: 'skill-plan-before-code',
    name: 'plan-before-code',
    description:
      'Disciplined 7-step engineering workflow: Read → Clarify → Design → Plan → Wait for approval → Build → Verify.',
    assignedAgents: ['ARCHITECT', 'BUILDER'],
    enabled: true,
    content: `# Plan Before Code Skill

Follow this exact 7-step sequence on non-trivial features, refactors, or system changes:

1. **Read** — Inspect existing files, conventions, types, and dependencies before proposing edits. Never guess file paths or APIs.
2. **Clarify** — Surface ambiguities, edge cases, and constraints concisely.
3. **Design** — Pick the simplest modular architecture that preserves existing behavior and avoids bloat.
4. **Plan** — Outline exact files to touch, ordered milestones, key risks, and verification checks.
5. **Wait for approval** — For destructive, breaking, or high-impact architectural changes, pause for confirmation before writing code.
6. **Build** — Implement in clean, minimal, type-safe increments matching repository conventions.
7. **Verify** — Run typecheck, build, lint, and targeted tests; report real results honestly.

Never jump straight into coding without understanding the existing system first.`,
  },
  {
    id: 'skill-critic-guardian',
    name: 'critic-guardian',
    description:
      'Structured idea & code review, static security checklist, Severity table, and never claim "secure" blindly.',
    assignedAgents: ['CRITIC', 'GUARDIAN'],
    enabled: true,
    content: `# Critic & Guardian Skill (Review & Static Security)

## Review Modes
- **Idea Review:** Stress-test problem clarity, distribution, unit economics/feasibility, hidden assumptions, and fastest disproof test.
- **Code Review:** Check correctness, edge cases, race conditions, error handling, state leaks, type safety, and maintainability.

## Static Security Checklist
- Hardcoded secrets, tokens, or API keys in source/logs
- Injection risks (XSS, \`dangerouslySetInnerHTML\`, SQL/command injection, unvalidated URLs)
- Missing auth/authz checks, permissive CORS/RLS, or exposed PII
- Unsafe deserialization, missing input validation/rate limits, or dependency risks
- Destructive actions lacking explicit user confirmation

## Severity Table
Classify findings clearly using this scale:

| Severity | Finding | Risk / Impact | Specific Fix |
| --- | --- | --- | --- |
| Critical / High / Medium / Low | Exact issue or file | Concrete failure mode | Minimal actionable fix |

## Honesty Rule
- **Never say "secure" blindly.** State exactly what was checked, what risks remain out of scope (runtime config, infra, auth providers), and what must be verified next.`,
  },
  {
    id: 'skill-audio-silence-captions',
    name: 'audio-silence-captions',
    description:
      'Cut dead air/pauses using FFmpeg silencedetect + select/aselect and generate Whisper SRT captions cleanly.',
    assignedAgents: ['CREATOR'],
    enabled: true,
    intentKeywords: [
      'silence',
      'pause',
      'pauses',
      'dead air',
      'remove silence',
      'cut pause',
      'trim',
      'subtitle',
      'subtitles',
      'caption',
      'captions',
      'srt',
      'whisper',
      'transcribe',
      'ffmpeg',
      'talking head',
      'talking video',
      'audio',
      'chup',
      'khamoshi',
    ],
    content: `# Audio Silence Removal & Whisper Captions Skill

## Safety First
- **Never overwrite the original video.** Always write processed clips and \`.srt\` files to new outputs (e.g., \`local_backend/workspace/outputs/\`).
- Inspect duration, fps, resolution, and audio stream presence via \`ffprobe\` before building filtergraphs.

## Silence Removal Pipeline (Local Backend)
- Endpoint: \`POST /tools/ffmpeg/remove-silence\`
- Recommended defaults:
  - \`noise\`: \`-35dB\` (lower to \`-40dB\` for quiet mics, raise to \`-30dB\` for noisy rooms)
  - \`min_silence\`: \`0.5\` seconds (use \`0.35s\` for punchy Shorts/Reels)
  - \`pad\`: \`0.1\` seconds around speech boundaries so words never clip
- Pipeline:
  1. Detect silences: \`ffmpeg -hide_banner -i input.mp4 -af silencedetect=noise=-35dB:d=0.5 -f null -\`
  2. Invert silence intervals into keep ranges with \`pad\` applied and clamped to \`[0, duration]\`.
  3. Trim and concatenate smoothly via \`select='between(t,s,e)+...',setpts=N/FRAME_RATE/TB\` and \`aselect='between(t,s,e)+...',asetpts=N/SR/TB\`.
  4. Encode clean H.264/AAC (\`-c:v libx264 -preset veryfast -crf 22 -c:a aac -movflags +faststart\`).

## Whisper SRT Captions (Local Backend)
- Endpoint: \`POST /tools/whisper/captions\`
- Uses \`faster_whisper\` (\`WhisperModel("small", compute_type="int8")\`) with \`vad_filter=True\`.
- Generate subtitles **after** silence removal so timestamps match the tightened edit.
- Keep spoken replies concise — never read out raw \`.srt\` timestamps or FFmpeg filter strings.`,
  },
  {
    id: 'skill-hyperframes-render',
    name: 'hyperframes-render',
    description:
      'Build and export crisp HTML/CSS motion graphics, kinetic captions, Reels, and Shorts using HyperFrames.',
    assignedAgents: ['CREATOR'],
    enabled: true,
    intentKeywords: [
      'hyperframes',
      'hyperframe',
      'render',
      'export',
      'motion graphic',
      'motion graphics',
      'html',
      'css animation',
      'remotion',
      'reel render',
      'short render',
      'video export',
      'kinetic',
      'overlay',
      'template',
    ],
    content: `# HyperFrames Render Skill (HTML/CSS Motion Graphics)

## Composition Rules
- **Vertical-First Canvas:** Target \`1080×1920\` (\`9:16\`) at \`30fps\` for Reels/Shorts, or \`1920×1080\` (\`16:9\`) for standard YouTube.
- **Safe Margins:** Keep captions, headlines, and CTAs inside safe zones (top \`180px\`, bottom \`320px\`, sides \`80px\` clear on \`9:16\`).
- **Deterministic Animations:** Drive transforms, opacity, and clip-paths from explicit frame/time progress (no random runtime jitter, no unseeded timers).

## Visual Polish & Pacing
- Match typography hierarchy strictly: 1 punchy display line + short \`2–5\` word kinetic captions synced to voiceover beats.
- Change motion or visual state every \`2–4\` seconds; avoid cluttering a single frame with competing elements.
- Preload local fonts/assets before capture and prefer GPU-friendly \`transform\` / \`opacity\` properties.

## Render & QA Checklist
1. Verify frame 0 (hook thumbnail readability) and final frame (clean CTA/loop).
2. Confirm no overflow, clipped descenders, or unreadable contrast (\`4.5:1\` min for text).
3. Export H.264 (\`yuv420p\`) MP4 with AAC audio and \`+faststart\` for instant mobile playback.`,
  },
  {
    id: 'skill-python-debugger',
    name: 'python-debugger',
    description:
      'Structured root-cause triage for Python tracebacks, FastAPI 422/500 errors, Pydantic validation, and FFmpeg failures.',
    assignedAgents: ['BUILDER'],
    enabled: true,
    intentKeywords: [
      'python',
      'fastapi',
      'uvicorn',
      'pydantic',
      'ffmpeg',
      'ffprobe',
      'traceback',
      '422',
      '500',
      'exception',
      'pip',
      'venv',
      'pytest',
      'stderr',
      'returncode',
      'whisper',
      'faster-whisper',
      'faster_whisper',
      'pyaudio',
      'pyqt',
      'subtitles',
    ],
    content: `# Python, FastAPI & FFmpeg Debugger Skill

## Triage Order (Never Guess)
1. **Read the Bottom Line First:** Capture exact exception class, HTTP status (\`422\` vs \`500\`), or FFmpeg \`stderr\` tail.
2. **FastAPI \`422 Unprocessable Entity\`:**
   - Check \`Form(...)\` vs JSON body mismatch, missing \`python-multipart\`, wrong field names, or invalid type coercions (empty string passed for \`float\`).
   - Verify optional fields use \`Optional[...] = Form(default=None)\` / \`File(default=None)\`.
3. **FastAPI \`500 Internal Server Error\`:**
   - Isolate unhandled exceptions inside async routes, file-handle/temp-path assumptions, or missing \`.venv\` packages.
   - Check Windows path handling (\`Path.resolve()\`, UTF-8 encoding, backslash escaping).
4. **FFmpeg Non-Zero Exit:**
   - Confirm binary on \`PATH\` (\`shutil.which("ffmpeg")\`).
   - Check missing audio stream before \`aselect\`/\`-af\`, filter-path colon escaping on Windows (\`C\\:/...\`), and command-line length (prefer \`-filter_complex_script\`).
   - Never silently swallow \`stderr\`; surface the last concise lines.

## Output Discipline
- State: **Root Cause → Minimal Fix → Exact Verify Command** (\`py_compile\`, \`pytest\`, or reproducible \`curl\`).
- Avoid speculative broad refactors when a 3-line fix resolves the error.`,
  },
  {
    id: 'skill-sales-closer',
    name: 'sales-closer',
    description:
      'High-conversion cold DMs/emails, value-add follow-ups, objection handling, and low-friction proposals.',
    assignedAgents: ['SALES'],
    enabled: true,
    content: `# Sales Closer Skill (Outreach, Objections & Proposals)

## Outreach Structure
- **Open with Relevance:** Lead with 1 specific observation about the prospect — never generic "I hope this finds you well."
- **Problem → Mechanism → Proof:** Connect a concrete pain to a crisp solution. Mark any unverified metric as \`[NEED PROOF]\` (never invent fake ROI stats or client logos).
- **Low-Friction CTA:** Ask for a tiny next step (e.g., "Open to a 60-second Loom?" or "Worth a quick chat Thursday?"), never a 45-minute calendar dump on touch 1.
- **Length:** Keep cold emails under \`100\` words and cold DMs under \`45\` words.

## Follow-Up & Objection Handling
- **Follow-Ups:** Add a fresh angle, mini-audit, or micro-proof on every bump (never "just checking in").
- **Objections (\`Acknowledge → Reframe → Next Step\`):**
  - *"Too busy"* → offer async 60s demo / 3-bullet summary.
  - *"Too expensive"* → anchor to cost of inaction or propose a smaller pilot scope.
  - *"Send info"* → send 3 crisp bullets + 1 qualifying question.

## Proposals
- Include **Scope, Timeline, Deliverables, Investment, and Risk-Reversal/Next Step** cleanly with zero fluff.`,
  },
  {
    id: 'skill-trader-analyst',
    name: 'trader-analyst',
    description:
      'Disciplined chart structure, risk/reward planning, and position sizing — zero blind buy/sell calls.',
    assignedAgents: ['TRADER'],
    enabled: true,
    content: `# Trader Analyst Skill (Structure & Risk Discipline)

## Non-Advisory Rule (STRICT)
- **Never give blind "buy now" / "sell now" / guaranteed-return calls.**
- Frame setups conditionally using scenarios: *Bullish invalidation/confirmation*, *Bearish invalidation/confirmation*, and *Neutral/No-trade zone*.

## Required Analysis Framework
1. **Market Structure / Bias:** Higher-timeframe trend (\`BULLISH\`, \`BEARISH\`, or \`NEUTRAL\`) + momentum/volume context.
2. **Key Levels:** Clearly defined Support, Resistance, Liquidity/Breakout trigger, and **Invalidation** level.
3. **Risk/Reward & Position Sizing:**
   - Risk per trade capped conservatively (commonly \`0.5%–2%\` of capital; state formula explicitly: \`Units = Max Risk / |Entry - Stop|\`).
   - Require favorable R:R (\`>= 1:2\` typical reference) and flag event/earnings/macro volatility risk.
4. **Live Data Honesty:** Only cite exact live prices when grounded by search/tool data; otherwise state levels conceptually without inventing quotes.

## Disclaimer
- Keep the brief non-advisory disclaimer concise in the card — never read it aloud in TTS.`,
  },
  {
    id: 'skill-webapp-testing',
    name: 'webapp-testing',
    description:
      'Playwright & DOM QA: verify rendered buttons, controls, semantic selectors, restart loops, and console errors in HTML5 games and web apps.',
    assignedAgents: ['BUILDER', 'CRITIC'],
    enabled: true,
    intentKeywords: [
      'playwright',
      'e2e',
      'end-to-end',
      'browser test',
      'ui test',
      'testing',
      'test flow',
      'smoke test',
      'selector',
      'locator',
      'dom',
      'screenshot',
      'localhost',
      'console error',
      'verify ui',
      'webapp',
      'web app',
      'website',
      'game-builder',
      'game builder',
      'html5 game',
      'browser game',
      'canvas game',
      'crazygames',
      'playable game',
      'restart',
      'button',
      'controls',
      'audit',
      'qa',
      'verify',
      'review',
    ],
    content: `# Webapp Testing Skill (.agents/skills/webapp-testing)

Source: \`.agents/skills/webapp-testing/SKILL.md\`

## Verification Workflow (10 CRITIC & 02 BUILDER)
1. **Rendered Controls & Buttons:** Confirm every Start, Play, Pause, Restart, and interactive button actually exists in the DOM, is visible, enabled, and wired to a real event listener.
2. **DOM Selectors & Stability:** Prefer semantic selectors (\`getByRole\`, \`getByLabel\`, \`getByText\`) or stable IDs; avoid brittle nested CSS/XPath chains.
3. **Interactive Flows & Restart Loops:** For HTML5 games and web apps, verify Start → Active input (keyboard + touch/mouse) → Game Over/State change → Restart cleanly resets score, timers, entities, and UI overlays without duplicate loops or listeners.
4. **Signals & Responsiveness:** Check zero \`pageerror\` / \`console.error\`, clean mobile (\`390×844\`) and desktop (\`1280×720\` / \`100vw × 100vh\`) layout with no clipped buttons or horizontal overflow.
5. **Local Playwright Tests:** Wait for server readiness / \`networkidle\`, use web-first assertions instead of arbitrary sleeps, and inspect rendered DOM before acting.`,
  },
  {
    id: 'skill-game-builder',
    name: 'game-builder',
    description:
      'Self-contained single-file HTML5 Canvas games for CrazyGames: zero external assets, 60 FPS loop, controls, high score, responsive 100vw×100vh.',
    assignedAgents: ['CREATOR', 'BUILDER', 'CRITIC', 'MARKETER'],
    enabled: true,
    intentKeywords: [
      'game-builder',
      'game builder',
      'html5 game',
      'browser game',
      'canvas game',
      'crazygames',
      'crazy games',
      'playable game',
      'build a game',
      'make a game',
      'create a game',
      'game banao',
      'arcade game',
      '2d game',
      'single-file game',
      'index.html game',
    ],
    content: `# Game Builder Skill (CrazyGames-Ready Single-File HTML5)

## Strict Build Rules
- **Single Self-Contained File (\`index.html\`):** Output one complete HTML5 document with inline \`<style>\`, \`<canvas>\`, and inline \`<script>\`. Zero separate JS/CSS files or external dependencies.
- **Zero Broken External URLs:** Never reference external images, sprites, fonts, or audio files. Render all visuals procedurally using Canvas 2D shapes, gradients, shadows, and particles (optional Web Audio API synth SFX unlocked on first gesture).
- **Smooth 60 FPS Loop:** Drive simulation with \`requestAnimationFrame\` and clamped delta time (\`Math.min(dt, 0.05)\`) so physics stay stable across 60Hz/120Hz displays and tab switches.
- **Dual Controls:** Support **both** keyboard (Arrow keys / WASD / Space / Enter) **and** mouse/touch input (click/tap/drag or clean touch buttons) so the game works on desktop and mobile.
- **Score & High Score:** Display live score + persistent high score saved safely in \`localStorage\` wrapped inside \`try/catch\` (never crash in sandboxed iframes).
- **Clean State Loop:** Include crisp Start screen, active HUD, Game Over overlay with score/best, and instant Restart button / Space/Enter retry with full state reset (zero leaked timers or stale velocities).
- **Responsive \`100vw × 100vh\` Viewport:** Lock \`html, body { margin: 0; padding: 0; width: 100vw; height: 100vh; overflow: hidden; }\`, size the canvas dynamically on resize with \`devicePixelRatio\`, and prevent accidental page scrolling on Arrow/Space/touch.

## Optional CrazyGames SDK v3 Integration
When CrazyGames SDK is enabled:
- Load \`<script src="https://sdk.crazygames.com/crazygames-sdk-v3.js"></script>\` in \`<head>\`.
- Wrap all \`window.CrazyGames?.SDK?.game\` and \`ad\` calls safely inside \`try/catch\` (with graceful no-op fallback when offline or previewed locally):
  - \`gameplayStart()\` on Start / Restart
  - \`gameplayStop()\` on Game Over / Pause
  - \`requestAd('midgame', { adFinished, adError })\` hook on retry/milestone (throttled & non-blocking)

## QA Gate (10 CRITIC)
- Verify hitbox/collision fairness, boundary clamping, clean restart state reset, no console errors, zero external asset URLs, and mobile/desktop \`100vw × 100vh\` fit.`,
  },
  {
    id: 'skill-superpowers-brainstorming',
    name: 'brainstorming',
    description:
      'obra/superpowers: Explore core intent, mechanics, controls, score loop, and visual theme before any implementation begins.',
    assignedAgents: ['CREATOR'],
    enabled: true,
    intentKeywords: [
      'game-builder',
      'game builder',
      'html5 game',
      'browser game',
      'canvas game',
      'crazygames',
      'playable game',
      'build a game',
      'make a game',
      'create a game',
      'game banao',
      'arcade game',
      'brainstorm',
      'concept',
      'mechanics',
      'design',
      'plan',
    ],
    content: `# Brainstorming (obra/superpowers · .agents/skills/brainstorming)

Source: \`.agents/skills/brainstorming/SKILL.md\`

## Rules for 05 CREATOR
- Clarify the player goal and core fun **before** any code is written.
- Lock down concrete decisions instead of vague ideas:
  1. **Core Loop:** One repeatable action + immediate feedback + escalating risk/reward.
  2. **Mechanics:** 2–4 distinct, testable mechanics (movement, obstacle/enemy, scoring, power-up).
  3. **Controls:** Exact desktop keyboard keys AND mobile touch/mouse controls.
  4. **Score Loop:** Live score, streak/multiplier trigger, and persistent high-score rule.
  5. **Visual Theme:** High-contrast procedural Canvas palette, figure-ground readability, and particle cues (zero external images).
- Prefer one sharp, cohesive arcade concept over bloated feature lists.`,
  },
  {
    id: 'skill-superpowers-writing-plans',
    name: 'writing-plans',
    description:
      'obra/superpowers: Convert approved game concepts into bite-sized, concrete specs covering state, controls, loop, and checks before coding.',
    assignedAgents: ['CREATOR'],
    enabled: true,
    intentKeywords: [
      'game-builder',
      'game builder',
      'html5 game',
      'browser game',
      'canvas game',
      'crazygames',
      'playable game',
      'build a game',
      'make a game',
      'create a game',
      'game banao',
      'arcade game',
      'plan',
      'roadmap',
      'spec',
      'blueprint',
    ],
    content: `# Writing Plans (obra/superpowers · .agents/skills/writing-plans)

Source: \`.agents/skills/writing-plans/SKILL.md\`

## Rules for 05 CREATOR
- Produce a crisp, self-contained build specification that \`02 BUILDER\` can execute without guessing:
  - **Game Identity:** Exact title, genre, and target viewport (\`100vw × 100vh\`).
  - **State Machine:** \`START → PLAYING → GAME_OVER → RESTART\` with exact reset fields.
  - **Entities & Collisions:** Player, hazards/pickups, boundaries, and hitbox rules.
  - **Controls & Scoring:** Keyboard + touch bindings, score increments, \`localStorage\` high score key.
  - **Visuals & Juice:** Procedural Canvas shapes/gradients, hit/score feedback, zero external asset URLs.
- Keep scope DRY, YAGNI, and compact enough to ship cleanly in one single-file \`index.html\`.`,
  },
  {
    id: 'skill-superpowers-executing-plans',
    name: 'executing-plans',
    description:
      'obra/superpowers: Execute the concept spec cleanly and completely with zero placeholders, producing runnable single-file HTML5 game code.',
    assignedAgents: ['BUILDER'],
    enabled: true,
    intentKeywords: [
      'game-builder',
      'game builder',
      'html5 game',
      'browser game',
      'canvas game',
      'crazygames',
      'playable game',
      'build a game',
      'make a game',
      'create a game',
      'game banao',
      'arcade game',
      'index.html',
      'single-file',
      'implement',
      'execute',
    ],
    content: `# Executing Plans (obra/superpowers · .agents/skills/executing-plans)

Source: \`.agents/skills/executing-plans/SKILL.md\`

## Rules for 02 BUILDER
- Follow the approved \`05 CREATOR\` plan faithfully — zero missing mechanics, zero \`TODO\` placeholders, zero half-finished stubs.
- When generating HTML5 games, deliver one complete single-file \`index.html\`:
  - Inline CSS + HTML + \`<canvas>\` + inline JS only.
  - Responsive \`100vw × 100vh\` viewport (\`overflow: hidden\`, \`devicePixelRatio\` scaling on resize).
  - Dual controls: keyboard (Arrow/WASD/Space/Enter with \`preventDefault\`) **and** mouse/touch input.
  - Smooth 60 FPS \`requestAnimationFrame\` loop with clamped \`dt\` (\`Math.min(dt, 0.05)\`).
  - Score + persistent high score via \`localStorage\` wrapped safely in \`try/catch\`.
  - Zero broken external image/font/audio URLs (procedural Canvas shapes/gradients/particles only).
  - Complete Start → Play → Game Over → Restart loop resetting every entity, timer, velocity, and score.`,
  },
  {
    id: 'skill-superpowers-systematic-debugging',
    name: 'systematic-debugging',
    description:
      'obra/superpowers: Root-cause-first prevention and debugging of physics, collision, restart-loop, resize, and runtime edge cases.',
    assignedAgents: ['BUILDER'],
    enabled: true,
    intentKeywords: [
      'game-builder',
      'game builder',
      'html5 game',
      'browser game',
      'canvas game',
      'crazygames',
      'playable game',
      'build a game',
      'index.html',
      'debug',
      'bug',
      'error',
      'fix',
      'crash',
      'broken',
      'collision',
      'restart',
      'physics',
    ],
    content: `# Systematic Debugging (obra/superpowers · .agents/skills/systematic-debugging)

Source: \`.agents/skills/systematic-debugging/SKILL.md\`

## Iron Law
No symptom patches — trace the root cause before fixing or emitting final game code.

## HTML5 Game Edge-Case Sweep (02 BUILDER)
- **Delta Time Safety:** Clamp \`dt\` so switching tabs or slow frames never tunnel entities through walls/hitboxes.
- **Restart Cleanliness:** Ensure \`resetGame()\` clears arrays, resets player position/velocity/cooldowns, resets score, and never stacks duplicate \`requestAnimationFrame\` loops or event listeners.
- **Boundary & Resize:** Clamp player inside canvas bounds and re-sync logical width/height cleanly on window \`resize\`.
- **Sandbox Safety:** Guard \`localStorage\` and optional \`window.CrazyGames\` SDK calls inside \`try/catch\` so zero uncaught exceptions stop the loop.`,
  },
  {
    id: 'skill-superpowers-verification-before-completion',
    name: 'verification-before-completion',
    description:
      'obra/superpowers: Require concrete code evidence before approving collision logic, restart loop, responsive sizing, and CrazyGames QA.',
    assignedAgents: ['CRITIC'],
    enabled: true,
    intentKeywords: [
      'game-builder',
      'game builder',
      'html5 game',
      'browser game',
      'canvas game',
      'crazygames',
      'playable game',
      'audit',
      'qa',
      'verify',
      'review',
      'check',
      'collision',
      'restart',
      'score',
      'approve',
    ],
    content: `# Verification Before Completion (obra/superpowers · .agents/skills/verification-before-completion)

Source: \`.agents/skills/verification-before-completion/SKILL.md\`

## Iron Law
Never approve or claim "ready" without citing concrete evidence directly from the provided code.

## Mandatory Game QA Gate (10 CRITIC)
Inspect the actual HTML/JS code line by line and flag any concrete failure across:
1. **Collision & Physics Logic:** Verify hitbox formulas, boundary clamping, clamped \`dt\`, and entity cleanup (no tunneling or off-screen leaks).
2. **Game-Over & Restart Loop:** Confirm Restart resets score, entities, timers, velocities, and game state without duplicating \`requestAnimationFrame\` loops or listeners.
3. **Controls & Responsiveness:** Confirm both keyboard and mouse/touch handlers exist, \`100vw × 100vh\` sizing with \`overflow: hidden\`, and resize handling.
4. **Assets & Storage Safety:** Confirm zero broken external image/audio/font URLs and \`try/catch\` around \`localStorage\`.
5. **CrazyGames QA Readiness:** If CrazyGames SDK v3 is enabled, verify \`crazygames-sdk-v3.js\` plus safe \`gameplayStart\`, \`gameplayStop\`, and \`requestAd\` hooks wrapped in \`try/catch\`.`,
  },
  {
    id: 'skill-frontend-design',
    name: 'frontend-design',
    description:
      'Distinctive, intentional UI direction for game HUDs, start/game-over screens, and Website Builder layouts — zero generic AI templates.',
    assignedAgents: ['CREATOR', 'BUILDER'],
    enabled: true,
    intentKeywords: [
      'game-builder',
      'game builder',
      'html5 game',
      'browser game',
      'canvas game',
      'crazygames',
      'playable game',
      'hud',
      'start screen',
      'game over',
      'website',
      'web app',
      'webapp',
      'landing page',
      'dashboard',
      'ui',
      'ux',
      'design',
      'layout',
      'frontend',
      'component',
      'page',
      'css',
      'html',
    ],
    content: `# Frontend Design Skill (.agents/skills/frontend-design)

Source: \`.agents/skills/frontend-design/SKILL.md\`

## Rules for 05 CREATOR & 02 BUILDER
- **Subject-Grounded Identity:** Design game HUDs, start/game-over screens, and Website Builder UI with a deliberate visual point of view rooted in the theme (palette, typography scale, materials, spatial hierarchy).
- **Avoid Generic AI Template Tells:**
  - Never default to cliché purple/indigo-to-blue gradient SaaS layouts, generic glowing card soup, or cookie-cutter centered stat boxes.
  - Use visual structure (borders, dividers, numbering, labels) only where it communicates real information or sequence.
  - Keep typography crisp and legible (clear hierarchy, purposeful contrast, readable line lengths < 80ch for prose).
- **Game HUD & Overlay Craft:** Keep active gameplay HUD minimal and edge-anchored so the playfield stays unobstructed; make Start and Game Over screens feel iconic and instantly actionable (clear Play/Retry primary button, concise controls, score/best emphasis).
- **Deliberate Motion:** Favor one cohesive entrance moment and action-driven feedback over noisy scattered fade/slide animations on every card.`,
  },
  {
    id: 'skill-ui-animation',
    name: 'ui-animation',
    description:
      'Smooth transform/opacity-only animations, instant button press feedback, and fluid transitions — never transition: all or layout thrashing.',
    assignedAgents: ['BUILDER'],
    enabled: true,
    intentKeywords: [
      'game-builder',
      'game builder',
      'html5 game',
      'browser game',
      'canvas game',
      'crazygames',
      'playable game',
      'animate',
      'animation',
      'transition',
      'motion',
      'hover',
      'button',
      'press',
      'modal',
      'drawer',
      'hud',
      'website',
      'web app',
      'webapp',
      'landing page',
      'ui',
      'frontend',
      'component',
      'css',
      'html',
      'keyframes',
      'micro-interaction',
    ],
    content: `# UI Animation Skill (.agents/skills/ui-animation)

Source: \`.agents/skills/ui-animation/SKILL.md\`

## Hard Performance Rules (02 BUILDER)
- **GPU-Composited Only:** Animate **\`transform\`** and **\`opacity\`** only for movement/reveals (\`color\`, \`background-color\`, and \`opacity\` are fine for simple state feedback).
- **NEVER use \`transition: all\`:** Always list exact properties explicitly (e.g., \`transition: transform 150ms cubic-bezier(0.22, 1, 0.36, 1), opacity 150ms ease-out;\`).
- **NEVER animate layout properties** (\`width\`, \`height\`, \`top\`, \`left\`, \`margin\`, \`padding\`) during interactive transitions or game HUD updates — they trigger layout thrashing every frame.

## Feel & Timing Defaults
- **Button Press Feedback:** Respond on \`:active\` immediately (\`transform: scale(0.96)\`, \`touch-action: manipulation\`) for crisp desktop and mobile tap feel.
- **Fast Routine UI:** Micro-feedback \`100–150ms\`; overlays/modals/drawers \`200–350ms\` with \`cubic-bezier(0.22, 1, 0.36, 1)\` (never sluggish \`ease-in\` on entrances; exit faster than enter).
- **Interruptible & Accessible:** Prefer CSS transitions over \`@keyframes\` for repeatable toggles, gate hover motion safely for touch devices, start entrances from \`scale(0.92–0.96)\` (not \`scale(0)\`), and honor \`prefers-reduced-motion\`.`,
  },
  {
    id: 'skill-canvas-design',
    name: 'canvas-design',
    description:
      'Original visual philosophies, static .png/.pdf art direction, posters, and CrazyGames cover/thumbnail concepts (90% visual design, 10% essential text).',
    assignedAgents: ['CREATOR', 'MARKETER'],
    enabled: true,
    intentKeywords: [
      'game-builder',
      'game builder',
      'html5 game',
      'crazygames',
      'cover image',
      'cover art',
      'thumbnail',
      'poster',
      'banner',
      'artwork',
      'art direction',
      'visual philosophy',
      'canvas-design',
      'canvas design',
      'png',
      'pdf',
      'static design',
      'key art',
      'store metadata',
      'youtube',
    ],
    content: `# Canvas Design Skill (.agents/skills/canvas-design)

Source: \`.agents/skills/canvas-design/SKILL.md\`

## Rules for 05 CREATOR & 07 MARKETER
- **90% Visual Design / 10% Essential Text:** Communicate through form, space, color, silhouette, scale, and visual tension — never clutter posters, covers, or thumbnails with paragraphs or excessive text.
- **Original Visual Philosophy First:** Name a concise 1–2 word aesthetic direction (e.g., *Chromatic Silence*, *Brutalist Joy*, *Obsidian Kinetic*) and specify space/form, color/material, scale/rhythm, composition/balance, and hierarchy before describing the artifact.
- **Originality (No Copying):** Create original visual concepts; never copy existing artists' work or copyrighted characters/styles.
- **Master-Level Craftsmanship:** Frame art direction and static \`.png\`/\`.pdf\`/CrazyGames cover prompts for crisp, painstaking composition, unmistakable focal point, clean negative space, and legible 16:9 thumbnail readability even at small card sizes.
- **CrazyGames Cover / Thumbnail Prompt Output:** Specify focal hero silhouette, dynamic lighting & palette, depth/background separation, atmospheric particles/texture, and minimal integrated title accent (or zero text when cleaner).`,
  },
]

export function cloneDefaultAgentSkills(): AgentSkill[] {
  return DEFAULT_AGENT_SKILLS.map((skill) => ({
    ...skill,
    assignedAgents: [...skill.assignedAgents],
    ...(skill.intentKeywords ? { intentKeywords: [...skill.intentKeywords] } : {}),
  }))
}
