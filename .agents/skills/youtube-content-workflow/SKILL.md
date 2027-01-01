---
name: youtube-content-workflow
description: Use when creating, planning, or scripting YouTube videos, Shorts, or kids nursery rhyme episodes for a channel using a gated 3-step research, production, and manual approval process.
---

# YouTube Content Workflow (3-Step Gated Pipeline)

## Overview

A reusable, channel-agnostic workflow that turns a channel brief into an approval-ready YouTube video package using three gated steps.

**Core principle:** Separate ideation, production prep, and rendering with explicit user approval gates — never jump straight to scripting, installing media CLIs, rendering, or publishing.

## Quick Reference

| Step | Owner / Companion Skills | Output | Gate |
|------|--------------------------|--------|------|
| **Channel Brief** | `references/channel-brief-template.md` (or saved `references/<channel>.md`) | Audience, cast/style lock, runtimes, tone, compliance | Confirm missing brand defaults explicitly |
| **Step 1 — Researcher** | `google_search` + `copywriting` (no-fabrication rule) | 5 original ideas with real trend signal, title, 0–3s hook | **HARD STOP:** wait for user's pick |
| **Step 2 — Script & Production** | `canvas-design`, `hyperframes`, `ffmpeg-lufs-voiceover-mastering`, `ffmpeg-bgm-auto-duck-loop` | Metadata, original script/lyrics, scene prompts, Shorts cutdown, thumbnail `.md` + `.png`, edit/audio plan, toolchain audit | **HARD STOP at Step 3** |
| **Step 3 — Manual Approval** | User review checklist | Approved package ready for asset generation/rendering | Wait for explicit approval before installs, renders, uploads, or commits |

## Step 1 — Researcher

1. **Load or confirm the channel brief.** Check `references/` for an existing brief (for example, [chiku-and-friends-rhymes.md](references/chiku-and-friends-rhymes.md)). For a new channel, copy [channel-brief-template.md](references/channel-brief-template.md).
2. **Research real, current trends.** Run live web searches for the channel's niche, country/region, and format. Record only facts returned by search.
3. **Propose exactly 5 original ideas.** For each idea include:
   - **Trend signal** (grounded in search results — zero fabricated view counts, CTRs, or RPMs)
   - **Primary title** (clear, searchable, outcome/hook-forward)
   - **0–3s opening hook** (specific visual beat + spoken/sung line)
   - **Why it fits the channel** (replayability, Shorts potential, series angle)
4. **Recommend #1 with one line of rationale.**
5. **STOP.** Ask the user to pick an idea (1–5 or mix) and confirm any missing channel brief fields (target length, cast/visual style, audience age). Do not start Step 2 until they reply.

## Step 2 — Script & Production

Once the user selects an idea, invoke the companion workspace skills (`canvas-design`, `hyperframes`, `ffmpeg-lufs-voiceover-mastering`, `ffmpeg-bgm-auto-duck-loop`) and check which local media binaries are actually installed (`ffmpeg`, `ffprobe`, `hyperframes`, `python3` + Pillow, `node`). Do **not** auto-install missing CLIs or download dependencies without explicit approval.

Produce one reviewable package containing these required sections in order:

1. **Cast & Style Lock** — Fixed character/host descriptors, outfits, props, and hex color anchors reused identically across thumbnail and every scene prompt. Mark any newly invented defaults explicitly as proposed.
2. **Title, Description & Compliance Metadata** — Primary title + 2 A/B alternatives, Shorts title, description skeleton with timestamps, tags, and audience compliance check (e.g., **Made for Kids / COPPA** when targeting children).
3. **Original Script / Lyrics** — 100% original wording paced to target runtime (`~2.3 wps` for spoken video; tempo/BPM beats with repeatable chorus/actions for songs), including hook (`0:00–0:08`), body beats, and soft/loopable outro.
4. **Scene-by-Scene Visual Prompts** — Numbered table (`S01..SN`) with timestamp, section, global style-lock prefix/suffix, camera/motion cue, action cue, and `2–5` word on-screen captions.
5. **30–60s Shorts Cutdown Plan (`9:16`)** — Vertical `1080×1920` beat map keeping subjects in the `90%` action-safe zone and captions in the `80%` title-safe zone, looping cleanly back to the hook when appropriate.
6. **Thumbnail Concept (`canvas-design`)** — Two outputs:
   - Aesthetic design philosophy `.md` (4–6 paragraphs, palette, spatial rhythm, minimal typography)
   - Final `1280×720` `.png` visual mockup with `2–3` words max, generous safe margins, bottom-right clear of YouTube's duration badge, visually inspected for zero overlap.
7. **HyperFrames Composition Blueprint (`hyperframes`)** — Directory layout (`index.html`, `SPEC.md`, `compositions/`, `assets/`), default privacy env flags (`HYPERFRAMES_NO_TELEMETRY=1`, `HYPERFRAMES_SKIP_SKILLS=1`, `HYPERFRAMES_NO_AUTO_INSTALL=1`, `HYPERFRAMES_NO_OPTIONAL_INSTALL=1`, `HYPERFRAMES_NO_UPDATE_CHECK=1`), contract checklist (`class="clip"`, `data-start`, `data-duration`, paused `window.__timelines["<id>"]`, `<audio id="...">`, `data-var-text`/`data-var-src`), and Studio preview gate before render.
8. **FFmpeg Audio Mastering & Auto-Duck Plan** — Non-destructive (`-n`) local commands using:
   - **Full/long-form or strict broadcast target:** `ffmpeg-lufs-voiceover-mastering` two-pass linear EBU R128 `loudnorm` (`I=-14:TP=-1.0:LRA=7`, `-ar 48000`) + separate post-export measurement pass.
   - **Shorter BGM bed looping:** `ffmpeg-bgm-auto-duck-loop` (`-stream_loop -1`, `0.6s` fade-in, `2.0s` fade-out, `sidechaincompress` ducking, `-n` write, duration check `<= 0.08s`).
   - Pass target: integrated loudness **`-14.0 ± 0.5 LUFS`**, true peak **`<= -1.0 dBTP`**.
9. **Environment Status Table** — Honest status (`Ready` / `Not installed`) for every tool checked in the current run.

## Step 3 — Manual Approval Gate

End Step 2 with a concise approval checklist covering:

- Title & metadata (primary vs. A/B)
- Cast / visual style lock
- Script / lyrics & pacing
- Thumbnail PNG (`1280×720`) vs. A/B copy
- Explicit permission before: installing missing CLIs (`ffmpeg`, `hyperframes`), generating paid audio/video assets, rendering final exports, uploading, or committing files.

## Common Mistakes & Red Flags

| Rationalization / Mistake | Why It Breaks the Workflow | Fix |
|---------------------------|----------------------------|-----|
| "I'll pick #1 myself and draft Step 2 now to save a turn" | Violates Step 1 gate and wastes work on the wrong concept | Always stop after Step 1 and wait for the user's pick |
| "I'll estimate view counts / CTR for the trend ideas" | Fabricated metrics mislead channel strategy (`copywriting` rule) | Cite only observed search results; never invent numbers |
| "I'll install `ffmpeg` or `hyperframes` right away" | Unapproved installs/downloads violate operational boundaries | Report missing tools honestly; wait for explicit approval |
| "I'll overwrite `voice.wav` in place to keep the folder tidy" | Destroys source stems | Always write new files under `audio_mix/` with `-n` |
| "I'll skip COPPA / Made-for-Kids check" | Compliance risk on kids/nursery rhyme channels | Explicitly flag **Made for Kids** in every kids-channel package |
| "I'll use the same hard `ratio=6` ducking blindly on sung music" | Can sound pumping on melodic beds | Note `ratio=3–4` or `-18dB` bed audition option for sung tracks |

## Reusable Assets

- Blank channel brief template: [references/channel-brief-template.md](references/channel-brief-template.md)
- Approved channel brief (**Chiku & Friends Rhymes**): [references/chiku-and-friends-rhymes.md](references/chiku-and-friends-rhymes.md)
