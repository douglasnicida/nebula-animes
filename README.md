# Nébula — catálogo de anime

PoC em React + TypeScript + Tailwind + Vite, usando metadados da AniList e a programação semanal Tenrai, compatível com o formato Jikan v4. A faixa “Adicionados recentemente” continua usando AniList/LiveChart.

## Rodar localmente

```bash
npm install
npm run dev
```

Abra `http://127.0.0.1:5173/`. Para validar a versão de produção: `npm run build`.

A análise e as evidências de inspeção estão em [outputs/analise-rea.md](outputs/analise-rea.md).

## Perfis, progresso e sessões compartilhadas

Configure o Firebase conforme [`docs/firebase-setup.md`](docs/firebase-setup.md). Perfis, progresso dos episódios e salas compartilhadas são armazenados no Firebase Realtime Database; o navegador mantém um cache local para acelerar a abertura e permitir leitura do progresso salvo neste dispositivo.

O endpoint local `/api/jikan/schedules` consulta a API pública Tenrai e mantém a resposta em cache por cinco minutos. A Tenrai fornece o dia e o horário recorrente de transmissão, mas não o número do próximo episódio; por isso, a agenda informa quando esse dado não está disponível. Para publicar o site, configure a mesma consulta em uma função serverless/backend da hospedagem.
