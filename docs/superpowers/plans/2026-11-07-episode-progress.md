# Episode Progress Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Persist opened episodes and their playback position locally, offer a resume prompt, and mark previously accessed episodes.

**Architecture:** Keep progress records in `localStorage` keyed by AniList anime ID and episode number. Extend the existing trusted AnimeEmbed `postMessage` listener to store progress events, use the saved seconds in the iframe `start` URL after a user decision, and render resume and accessed states from the same storage model.

**Tech Stack:** React 18, TypeScript, Vite, browser `localStorage`, AnimeEmbed iframe API.

**Spec:** `docs/plans/2026-11-07-episode-progress-design.md`

## Global Constraints

- Storage is local to the current browser profile; no backend or SQLite dependency.
- Trust progress events only from `https://animeembed.com`, the current iframe window, channel `animeembed`, and version `1`.
- Playback must remain usable if local storage reads or writes fail.
- Keep the existing player source options, filler marker, and selected episode behavior.
- Do not add or run tests unless the user asks.

---

### Task 1: Add a safe local episode-progress model

**Files:**
- Modify: `src/App.tsx`

**Interfaces:**
- Add `type EpisodeProgress = { accessed: boolean; currentTime: number; updatedAt: number }`.
- Add storage key `nebula-episode-progress` and functions `readEpisodeProgress()`, `getEpisodeProgress(animeId, episode)`, `markEpisodeAccessed(animeId, episode)`, `saveEpisodeTime(animeId, episode, seconds)`, and `clearEpisodeTime(animeId, episode)`.
- Store records as a JSON object indexed by `${animeId}:${episode}`.
- Parse defensively: invalid JSON, non-object roots, invalid keys, non-boolean `accessed`, or non-finite/negative seconds produce an empty/ignored record. Catch storage exceptions and return empty/no-op results.

- [x] **Step 1: Define the persisted record type and key**

Add the `EpisodeProgress` type beside the other top-level types and define the `episodeProgressStorageKey` beside `startedAnimeStorageKey`.

- [x] **Step 2: Add read and lookup helpers**

Implement `readEpisodeProgress()` to return `Record<string, EpisodeProgress>` parsed from `localStorage`. Validate each entry and sanitize `currentTime` to a finite non-negative number. Add `getEpisodeProgress(animeId, episode)` to read `${animeId}:${episode}` or return `null`.

- [x] **Step 3: Add mutation helpers**

Implement `markEpisodeAccessed` to preserve existing `currentTime` while setting `accessed: true` and updating `updatedAt`. Implement `saveEpisodeTime` to ignore invalid inputs, set `accessed: true`, and save the newest seconds. Implement `clearEpisodeTime` to set seconds to zero while retaining `accessed: true`. Every writer catches storage exceptions.

### Task 2: Connect resume decisions and progress events to the iframe

**Files:**
- Modify: `src/App.tsx`

**Interfaces:**
- Add state for the pending resume record, with anime ID, episode, and saved seconds.
- Add `formatPlaybackTime(seconds)` returning `MM:SS` or `H:MM:SS`.
- Keep the existing `playEpisode(episode)` entry point, but let it mark access and present resume state before setting the player URL.
- Add a helper that creates the AnimeEmbed URL with `start=<seconds>` and the existing query options.

- [x] **Step 1: Add URL and time formatting helpers**

Create the source URL using `new URL('https://animeembed.com/embed/ani/{animeId}/{episode}')`, preserve `track=sub`, `accent=b791f3`, and `captionSize=s`, and set `start` to a whole non-negative second count. Format the prompt and episode-list progress with zero-padded minute/second fields; include hours for times of at least one hour.

- [x] **Step 2: Centralize episode selection**

When an episode is opened, call `markEpisodeAccessed`, refresh the React progress state, and look up its saved time. If saved time is at least one second, set pending resume state and wait for the user choice before assigning `playerSrc`. If no usable time exists, load with `start=0`. Route changes to an episode should use the same flow and avoid showing stale prompts for the previous route.

- [x] **Step 3: Add resume and start-over actions**

The continue action loads the pending anime/episode using saved seconds, clears pending state, and sets loading status. The start-over action clears the stored seconds, refreshes progress state, loads at zero seconds, clears pending state, and sets loading status.

- [x] **Step 4: Persist trusted progress messages**

Extend the existing message listener. Retain checks for exact origin, current `contentWindow`, channel, and version. On `progress`, read the message's numeric current-time field from its `data` object, save it against the iframe's `data-anime-id` and the current episode, then refresh progress state. Ignore malformed, negative, or non-finite values. Preserve existing `ready`, `play`, and `error` behavior.

### Task 3: Render accessed state and the resume prompt

**Files:**
- Modify: `src/App.tsx`
- Modify: `src/style.css`

**Interfaces:**
- The episode list reads the current `episodeProgress` state by anime ID and episode number.
- The resume prompt is an accessible `role="dialog"` with an `aria-modal="true"` label and explicit action buttons.

- [x] **Step 1: Add accessed/progress UI to episode buttons**

Apply an `accessed` class to previously opened episodes, render a compact “Visto” indicator with a check icon, and render formatted time only when `currentTime > 0`. Keep `selected`, `filler`, and filler badge classes intact. Add `aria-label` text that includes episode number, accessed state, and saved time.

- [x] **Step 2: Add the centered resume prompt**

Render the overlay only while pending resume state exists. Include anime title, episode number, saved formatted position, “Continuar” and “Começar do início” buttons, and wire them to the actions from Task 2. Keep focusable buttons and readable contrast on mobile and desktop.

- [x] **Step 3: Style accessed episodes and prompt**

Add compact styles for the check/progress marker on episode buttons and a fixed, viewport-centered backdrop/dialog with responsive width, clear button hierarchy, and a stacking layer above the player. Preserve selected and filler styling.

### Task 4: Review against the approved behavior

**Files:**
- Review: `src/App.tsx`
- Review: `src/style.css`
- Review: `docs/plans/2026-11-07-episode-progress-design.md`

- [x] **Step 1: Inspect storage and event paths**

Confirm every storage access is caught, every progress message is bound to the current verified iframe, and every key includes both anime ID and episode number.

- [x] **Step 2: Inspect all player entry paths**

Confirm direct episode hashes and episode-list clicks both offer resume when stored time exists, while choosing start-over loads at zero and choosing continue passes the stored seconds.

- [x] **Step 3: Inspect rendered states**

Confirm accessed indicators remain visible alongside selected and filler styling and the prompt exposes both actions on narrow viewports.
