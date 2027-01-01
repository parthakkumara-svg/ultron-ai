# Channel Brief — Chiku & Friends Rhymes

*Approved baseline locked on 2026-12-31 for reuse across future episodes.*

## Identity
- **Channel name:** Chiku & Friends Rhymes
- **Primary region & language:** US / English
- **Target audience:** Toddlers & preschoolers (ages 1–4) and parents replaying daily-routine/sing-along videos
- **Compliance flags:** **Made for Kids (COPPA): Yes** (disables personalized ads and comments)

## Creative Direction
- **Visual style lock:** `3D Pixar/CoComelon-inspired soft rounded storybook animation, plush subsurface scattering, bright cozy colorful kid-friendly toddler-paced visuals, uncluttered backgrounds, expressive glossy eyes, zero text/watermarks inside footage`
- **Cast lock (approved defaults):**
  - **Chiku** *(lead)*: Chubby baby peach-cream bunny, big glossy dark eyes, tiny front teeth grin; sky-blue star-print pajamas; chunky **mint-teal toothbrush** (`#94F0DE` / `#7DBCE8`)
  - **Mishu**: Fluffy lavender-white baby kitten, rosy cheeks, expressive happy smile; sunny-yellow hooded ducky bath robe; iridescent **soap bubbles** (`#FFE076` / `#C9BBE6`)
  - **Toby**: Sweet caramel-cream baby puppy, floppy ears, gentle open grin; mint-teal cloud pajamas; classic **yellow rubber ducky** (`#7CD4BE` / `#D6A16B`)
- **Color palette (Lullaby Prism / Cozy Bedtime baseline):**
  - Deep Twilight Indigo: `#181C48`
  - Periwinkle Sky Field: `#4F6296`
  - Mint Accent: `#94F0DE`
  - Bubble Cream-White: `#FFFAF0`
  - Starlight Warm Gold: `#FFDC66` / `#FFE076`
- **Typography style:** Plump, rounded friendly sans-serif, max `2–3` bold words on thumbnail (`1280×720`), bottom-right clear of YouTube duration badge
- **Design philosophy name:** `Lullaby Prism` (swap or derive a fresh variant for daytime episodes)

## Format & Audio Targets
- **Main video length:** `2:00–2:30` (`16:9`, `1920×1080`, `30 fps`)
- **Shorts cutdown length:** `0:30–1:00` (`9:16`, `1080×1920`, `30 fps`, loopable back to opening hook)
- **Tempo / pacing:** `~100 BPM` bouncy nursery groove settling to `~86 BPM` for lullaby bridges/outros
- **Loudness target:** `-14.0 ± 0.5 LUFS`, `<= -1.0 dBTP` (48 kHz stereo)
- **Preferred BGM ducking:** Two-pass linear `loudnorm` (`ffmpeg-lufs-voiceover-mastering`) + `-stream_loop -1` bed (`0.6s` fade-in, `2.0s` fade-out, `sidechaincompress` — audition `ratio=3–4` for sung melodies vs. `ratio=6` for spoken intros)

## Default Deliverables & Rules
- **Step 1 count:** 5 trending US kids/nursery rhyme ideas, grounded in live search (no fabricated view counts/CTR)
- **Step 2 tools:** `canvas-design`, `hyperframes`, `ffmpeg-lufs-voiceover-mastering`, `ffmpeg-bgm-auto-duck-loop`
- **Step 3 gate:** Always stop for manual approval before installing `ffmpeg`/`hyperframes`, rendering, uploading, or committing.

## Episode Log
| # | Title | Status | Notes |
|---|-------|--------|-------|
| 1 | `Brush, Splash & Goodnight! \| Bedtime Routine Song for Toddlers \| Chiku & Friends` | **Approved (Step 3 passed)** | Cast, title, ~`2:24` lyrics, `0:48` Shorts cutdown, and `BRUSH, / SPLASH / SLEEP!` thumbnail approved as-is. Awaiting vocal/music stems before installing `ffmpeg`/`hyperframes` and rendering. |
