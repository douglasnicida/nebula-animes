# Smart Anime Search Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make anime title search multilingual and tolerant of common adjacent-letter transpositions.

**Architecture:** Request AniList native titles and synonyms for search results, normalize aliases locally, and use bounded transposition queries only when primary results do not strongly match. Deduplicate by media ID and rank all candidates by title similarity while preserving source order for ties.

**Tech Stack:** React, TypeScript, AniList GraphQL API.

**Spec:** `docs/plans/2026-11-08-smart-anime-search-design.md`

## Global Constraints

- Preserve AniList's adult and anime filters and existing result navigation.
- Preserve exact and prefix matches above fuzzy matches.
- Keep variant fan-out bounded to six concurrent queries.
- Portuguese matching depends on AniList title/synonym coverage.

---

### Task 1: Expand and rank anime title matches

**Files:**
- Modify: `src/App.tsx`

**Interfaces:**
- `Anime.title.native?: string | null` and `Anime.synonyms?: string[]` represent optional search aliases.
- `normalizeAnimeSearchTerm(value)`, `animeSearchAliases(anime)`, `damerauLevenshtein(left, right)`, `animeSearchScore(anime, term)`, and `transposeSearchVariants(term)` provide normalization, scoring, and bounded typo candidates.

- [x] Request native title and synonyms only in the anime name search query.
- [x] Normalize aliases, rank exact/prefix/contains before edit-distance matches, and preserve source order for ties.
- [x] If best primary score is below 1.05, query up to six adjacent transposition variants; ignore failed fallback calls.
- [x] Deduplicate merged results by AniList ID before rendering.

### Task 2: Review search coverage

- [x] Confirm English, romaji, native title, and synonyms are all included in local ranking.
- [x] Confirm exact queries skip typo fan-out and close transpositions can be searched as variants.
- [x] Confirm primary results remain available if fallback queries fail.
