import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const target = resolve(root, 'src/data/livechart-current-season.json')

function getCurrentSeason() {
  const month = Number(new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Sao_Paulo',
    month: 'numeric',
  }).format(new Date()))
  const season = month < 3 ? 'winter' : month < 6 ? 'spring' : month < 9 ? 'summer' : 'fall'
  const year = Number(new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
  }).format(new Date()))
  return { season, year }
}

function decodeHtml(value) {
  return value
    .replaceAll('&amp;', '&')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&apos;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
}

function attr(html, name) {
  const match = html.match(new RegExp(`\\b${name}="([^"]*)"`))
  return match ? decodeHtml(match[1]) : ''
}

function parseCatalog(html) {
  const records = []
  for (const match of html.matchAll(/<article\b[^>]*data-anime-id="(\d+)"[^>]*>[\s\S]*?<\/article>/g)) {
    const article = match[0]
    const anilistId = article.match(/href="https?:\/\/(?:www\.)?anilist\.co\/anime\/(\d+)/)?.[1]
    if (!anilistId) continue

    const title = attr(article, 'data-anime-item-english-title')
      || article.match(/data-anime-item-target="preferredTitle"[^>]*>([^<]+)/)?.[1]
      || ''
    const posterMatch = article.match(/<img\b[^>]*data-anime-item-target="poster"[^>]*>/)
    const posterTag = posterMatch?.[0] || ''
    const poster = attr(posterTag, 'srcset').split(',').map(item => item.trim().split(/\s+/)[0]).find(url => url.includes('/large.jpg'))
      || attr(posterTag, 'src').replace('/small.jpg', '/large.jpg')
    const schedule = article.match(/class="[^"]*release-state[^"]*"[^>]*>[\s\S]*?<strong>EP(\d+)<\/strong>[\s\S]*?<time[^>]*data-timestamp="(\d+)"/)

    records.push({
      livechartId: Number(match[1]),
      anilistId: Number(anilistId),
      title: decodeHtml(title.replace(/<[^>]*>/g, '').trim()),
      poster,
      nextEpisode: schedule ? Number(schedule[1]) : null,
      nextAiringAt: schedule ? Number(schedule[2]) : null,
    })
  }
  return records
}

const { season, year } = getCurrentSeason()
const url = `https://www.livechart.me/${season}-${year}/tv`
try {
  const response = await fetch(url, { headers: { 'user-agent': 'NebulaAnimeCatalog/1.0 (season catalog sync)' } })
  if (!response.ok) throw new Error(`LiveChart returned HTTP ${response.status}`)
  const html = await response.text()
  const records = parseCatalog(html)
  if (!records.length) throw new Error('No AniList-linked TV entries found in LiveChart response')
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, `${JSON.stringify({ source: url, syncedAt: new Date().toISOString(), records }, null, 2)}\n`)
  process.stdout.write(`Synced ${records.length} LiveChart entries from ${url}\n`)
} catch (error) {
  try {
    await readFile(target, 'utf8')
    process.stderr.write(`LiveChart sync failed; using saved season catalog. ${error.message}\n`)
  } catch {
    throw error
  }
}
