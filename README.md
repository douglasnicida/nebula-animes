# Nébula — catálogo de anime

PoC em React + TypeScript + Tailwind + Vite, usando metadados da AniList e a programação semanal Tenrai, compatível com o formato Jikan v4. A faixa “Adicionados recentemente” continua usando AniList/LiveChart.

## Rodar localmente

```bash
npm install
npm run dev
```

Abra `http://127.0.0.1:5173/`. Para validar a versão de produção: `npm run build`.

A análise e as evidências de inspeção estão em [outputs/analise-rea.md](outputs/analise-rea.md).

O endpoint local `/api/jikan/schedules` consulta a API pública Tenrai e mantém a resposta em cache por cinco minutos. A Tenrai fornece o dia e o horário recorrente de transmissão, mas não o número do próximo episódio; por isso, a agenda informa quando esse dado não está disponível. Para publicar o site, configure a mesma consulta em uma função serverless/backend da hospedagem.

## Supabase

Configure `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` no `.env.local`.
O Vite prioriza `.env.local` sobre `.env`; se usar os dois arquivos, mantenha
essas configurações alinhadas para não carregar credenciais antigas.
Para criar ou atualizar as tabelas, faça login e vincule o projeto com o Supabase
CLI e aplique as migrations versionadas:

```bash
npx supabase login
npx supabase link --project-ref <project-ref>
npx supabase db push
```

O projeto cria um perfil padrão quando ainda não existem perfis. Na primeira
inicialização, o progresso legado em `localStorage` é enviado para esse perfil
e só é marcado como migrado depois que o Supabase confirma a gravação.
