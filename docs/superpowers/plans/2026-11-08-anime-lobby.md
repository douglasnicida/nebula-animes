# Anime Lobby Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Open a lobby for generic anime links and preserve direct playback for episode-specific links.

**Architecture:** Interpret `#anime/{id}` as a non-playing route that renders the anime lobby and episode selector. Interpret `#anime/{id}/episode/{n}` as a direct-play route using the existing player and resume flow. Derive the lobby continuation CTA from the most recently updated local progress record for that anime.

**Tech Stack:** React 18, TypeScript, Vite, localStorage-backed progress, AnimeEmbed iframe.

**Spec:** `docs/plans/2026-11-08-anime-lobby-design.md`

## Global Constraints

- Generic anime routes must never autoplay an episode.
- Episode-specific routes must play the episode number in the URL.
- Preserve local progress, the resume dialog, episode access markers, and episode deep links from release cards.
- Do not add or run tests unless the user asks.

---

### Task 1: Make route intent control player selection

**Files:**
- Modify: `src/App.tsx`

**Interfaces:**
- `route.episode` is the sole signal for automatic playback.
- Generic route has `selectedEpisode = 0`, no `playerSrc`, and resets episode pagination to the first page.
- Direct route uses the episode from its URL and existing `requestEpisode` behavior.

- [x] **Step 1: Remove latest-episode fallback**

In the anime route effect, handle missing `route.episode` as the lobby state: clear pending resume and player source, set player status to `idle`, set selected episode to `0`, and set episode page to `1`. Do not call `requestEpisode` for the generic route.

- [x] **Step 2: Keep explicit episode links direct**

When `route.episode` is a positive integer, set the episode page from that number and call `requestEpisode(animeDetail.id, route.episode)` once for the route key. Keep route-key deduplication from clearing the player when data dependencies change.

### Task 2: Render the anime lobby and continuation action

**Files:**
- Modify: `src/App.tsx`
- Modify: `src/style.css`

**Interfaces:**
- Compute the resumable episode from `episodeProgress` records matching the current anime, with `accessed === true` and `currentTime > 0`, choosing greatest `updatedAt`.
- Lobby continuation calls existing `playEpisode(episode)` to navigate to the explicit route and preserve normal resume behavior.

- [x] **Step 1: Replace the empty player stage for generic routes**

Render a compact lobby panel with the anime poster, title, episode-selection instructions, and a “Continuar episódio {n} · {time}” button when a resumable record exists. Do not render the iframe or the full-height empty player stage for a generic route. Keep the current player panel for episode-specific routes.

- [x] **Step 2: Keep episode selection available in the lobby**

Leave the episode grid visible below the lobby panel. Keep accessed/progress/filler indicators and pagination unchanged. Selecting an episode changes the hash to its explicit route and starts playback.

- [x] **Step 3: Style the lobby responsively**

Add a compact poster-and-copy layout with a clear continuation button. On narrow screens, stack poster and copy without introducing the 80vh player space.

### Task 3: Review route and progress paths

**Files:**
- Review: `src/App.tsx`
- Review: `src/style.css`

- [x] **Step 1: Review generic routes**

Confirm `#anime/{id}` never creates an iframe, always shows the lobby, and displays a continuation button only when an episode has saved progress.

- [x] **Step 2: Review explicit routes**

Confirm `#anime/{id}/episode/{n}` opens episode `n`, preserves resume prompts, and that release cards still generate explicit episode URLs.

- [x] **Step 3: Review the responsive layout**

Confirm the lobby is compact on mobile and the episode list remains immediately available beneath it.
