# Design: daily schedule and grouped recent releases

## Approved behavior

- Increase small interface text sizes slightly (roughly 2 px) while preserving the existing visual style and responsive card grid.
- Group recently released episode cards by calendar day in the `America/Sao_Paulo` timezone, with relative labels for today and yesterday and formatted dates for earlier days.
- Add a distinct schedule panel on the right side of the home page. It has selectable tabs for today and the following six days, listing scheduled episodes with anime title, episode number, and Brasília time.
- At narrower widths, stack the schedule panel above the grouped release list so it remains easy to scan.
- Keep player width presets measured against viewport width (`vw`) and height presets against viewport height (`vh`), with explicit viewport caps to prevent overflow.

## Data and presentation

- Fetch the Jikan-compatible weekly schedule from Tenrai's `/schedules` endpoint and convert the recurring broadcast day/time to the next Brasília occurrence.
- Keep scheduled entries for the current Brasília day visible after their listed time has passed, so today's full schedule remains available at night.
- Keep the schedule visually prominent in a wider right column, with a control to collapse it; enlarge recent-release cards slightly.
- Use the API's broadcast day/time, airing flag, titles, MAL ID, and MAL URL for the seven day tabs.
- The schedule API does not provide a next episode number; label that field as unavailable instead of inferring it from the season's total episode count.
- Link to the Nébula anime page when an exact LiveChart title match is available; otherwise link to its MyAnimeList page.
- Keep the existing last-seven-days query for recent episodes; group its results by Brasília calendar date.
- In local development, proxy the API through Vite and cache the paginated response for five minutes. Production needs the same behavior in a serverless/backend function.
- If the schedule request fails, leave recent episodes usable and show a compact schedule-specific error state.

## Verification

- Run the production build.
- Check the home page at desktop and mobile widths for a right-side schedule, date headings, legible text, and graceful empty/loading states.
