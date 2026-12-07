# Player and recent releases design

## Approved behavior

- The anime page puts the AnimeEmbed player first and the episode catalog below it.
- The player starts at 80% of the available viewport dimensions, preserves video aspect ratio, and offers 50%, 65%, 80%, and 100% presets plus independent custom width and height controls.
- Opening an anime selects and loads its newest released episode. Explicit episode links keep their episode selection.
- The home page becomes a minimal grid of recently aired episode cards, without the carousel, hero, or other catalog sections.

## Data flow

- A build/start sync reads the current television season from LiveChart and extracts the AniList IDs linked on its entries. Those IDs are exact identifiers, so matching does not depend on title similarity.
- The app queries AniList airing schedules for those IDs over the most recent seven days, sorts by airing time, and uses the schedule's episode number and date for each card.
- The card's AniList ID is passed to AnimeEmbed's documented `/embed/ani/{ANILIST_ID}/{EPISODE}` route.

## Performance and failure behavior

- Only one iframe is mounted, after a title or episode is selected; it is eagerly loaded once selected and retains the documented playback permissions.
- A fixed aspect-ratio stage prevents layout shifts. Custom dimensions constrain the stage to the viewport and keep the video proportional.
- AniList/LiveChart fetch failures use the last generated catalog snapshot when available and show the existing catalog error state.

## Verification

- Run the production TypeScript/Vite build.
- Use the local browser to check the minimal home grid, the anime detail layout, size controls, default newest episode, and iframe URL/episode selection.
