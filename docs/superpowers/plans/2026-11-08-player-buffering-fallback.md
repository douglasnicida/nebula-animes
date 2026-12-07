# Player Buffering Fallback Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show seek buffering feedback and offer a second-server retry from the last saved position.

**Architecture:** Consume AnimeEmbed's `buffering` and `progress` PostMessage events from the existing validated iframe listener. After eight seconds without playback progress, expose a manual alternate-server action that rebuilds the iframe URL with the latest locally saved `start` time.

**Tech Stack:** React, TypeScript, AnimeEmbed iframe API, localStorage progress.

**Spec:** `docs/plans/2026-11-08-player-buffering-fallback-design.md`

## Global Constraints

- Trust only messages from the current `https://animeembed.com` iframe and versioned `animeembed` channel.
- Do not claim to accelerate provider-side stream downloads; alternate-server retry is best effort.
- Preserve normal episode resume, retry, and progress persistence.

---

### Task 1: Add buffering states and alternate-server retry

**Files:**
- Modify: `src/App.tsx`

**Interfaces:**
- Extend player status with `buffering` and `stalled`.
- Extend `animeEmbedUrl(animeId, episode, start, server)` with server `1 | 2`.
- `switchPlayerServer()` toggles servers and reloads at the latest saved episode time.

- [x] Listen for `buffering` and progress advancement to manage status.
- [x] Escalate continuous buffering to `stalled` after eight seconds.
- [x] Offer a manual alternate-server action that uses the stored playback time.
- [x] Reset normal episode starts to server 1 and preserve retry behavior.

### Task 2: Review player behavior

- [x] Confirm the listener retains origin, source-window, channel, and version checks.
- [x] Confirm fallback toggles server and uses `start` from episode progress storage.
- [x] Confirm buffering feedback and stalled action are rendered only for an active episode.
