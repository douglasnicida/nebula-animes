import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

function jikanScheduleProxy(): Plugin {
  let cachedAt = 0
  let cachedBody = ''

  return {
    name: 'nebula-jikan-schedule-proxy',
    configureServer(server) {
      server.middlewares.use('/api/jikan/schedules', async (_request, response) => {
        response.setHeader('Content-Type', 'application/json; charset=utf-8')
        response.setHeader('Cache-Control', 'no-store')

        if (cachedBody && Date.now() - cachedAt < 5 * 60 * 1000) {
          response.statusCode = 200
          response.end(cachedBody)
          return
        }

        try {
          const allData: unknown[] = []
          let page = 1
          let hasNextPage = true
          while (hasNextPage && page <= 10) {
            const upstream = await fetch(`https://api.tenrai.org/v1/schedules?page=${page}&sfw=true`, {
              headers: { Accept: 'application/json' },
            })
            if (!upstream.ok) {
              response.statusCode = upstream.status === 429 ? 503 : 502
              response.end(JSON.stringify({ error: upstream.status === 429 ? 'A programação atingiu o limite temporário da API. Tente novamente em instantes.' : 'Tenrai não conseguiu fornecer a programação agora.' }))
              return
            }
            const result = await upstream.json() as { data?: unknown[]; pagination?: { has_next_page?: boolean } }
            if (!Array.isArray(result.data)) throw new Error('Resposta inválida da Tenrai')
            allData.push(...result.data)
            hasNextPage = Boolean(result.pagination?.has_next_page)
            page += 1
          }
          const body = JSON.stringify(allData)
          cachedAt = Date.now()
          cachedBody = body
          response.statusCode = 200
          response.end(body)
        } catch {
          response.statusCode = 502
          response.end(JSON.stringify({ error: 'Não foi possível consultar a programação Tenrai.' }))
        }
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), jikanScheduleProxy()],
  server: {
    host: 'local.animes',
    port: 5173,
    allowedHosts: ['local.animes', 'localhost', '127.0.0.1'],
  },
})
