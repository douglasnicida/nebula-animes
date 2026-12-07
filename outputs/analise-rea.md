# Catálogos de anime: leitura didática por REA

**Coleta:** 3 de novembro de 2026, no Chrome remoto (`127.0.0.1:9222`). Foram inspecionados o alvo de página de cada domínio, os documentos carregados, os bundles, a árvore DOM após hidratação, e requisições XHR/Fetch no caminho home → anime → episódio. Endpoints abaixo são os observados na sessão; anúncios, analytics, telemetria e comentários foram separados do fluxo editorial.

## Em uma frase

Os dois catálogos chegam ao mesmo resultado visual por arquiteturas diferentes: kaa.lt entrega HTML já montado via Nuxt e completa módulos com APIs JSON; animefire.one entrega uma aplicação Angular que busca dados JSON depois de carregar. Em ambos, a página de anime organiza metadados e episódios; tocar em um episódio é outra ação, que abre/carrega uma interface de player separada.

## kaa.lt

### Home e ordem visual

1. Barra com marca, busca e idioma.
2. Navegação: Início, Trending, Schedule, Anime, Popular Shows e Random.
3. Avisos e canais sociais.
4. **Latest Update**: carrossel de episódios recentes, filtro All/Sub/Dub/Chinese e controles Prev/Next.
5. **Today Releases**: agenda datada com horários e link More.
6. **A-Z List**: letras e números para navegar no diretório.
7. Rodapé com redes, disclaimer e links; inclui acesso a Most Popular.

A home e o menu são exibidos em `https://kaa.lt/`. O HTML inicial tem `<title>KickAssAnime…`, recursos `/_nuxt/*.js` e marcadores Nuxt; a lista aparece sem depender de uma busca manual. Isso é evidência de renderização no servidor/hidratação Nuxt (SSR), com módulos de dados adicionais carregados no navegador. O bundle principal é dividido em vários chunks Nuxt, com arquivos CSS correspondentes.

### Origem e formato dos dados

- Home: `GET https://kaa.lt/api/top_airing` e `GET https://kaa.lt/api/today_releases`, ambos observados como XHR `200 application/json`. O catálogo recente também está presente no HTML Nuxt inicial.
- Busca: digitar no campo global dispara `POST https://kaa.lt/api/search`, corpo JSON observado com a chave `query` (no segundo teste, a entrada já existente ficou concatenada e o corpo capturado foi `{"query":"FrierenFrieren"}`); resposta `200 application/json`. A busca mostra sugestões e “More results”.
- Diretório: `/anime?alphabet=C` e equivalentes por letra são URLs navegáveis. A página mostra os títulos e seus estados; isso é navegação por query string, não paginação infinita observada.
- Anime: rota `/dark-machine-the-animation-9580`. O conteúdo principal (título, tipo, status, ano e sinopse) veio no documento SSR. Foi observada chamada JSON `GET /api/show/dark-machine-the-animation-9580/related` (`200`).
- Episódio: rota `/dark-machine-the-animation-9580/ep-4-cb146a`. O navegador pediu `GET /api/show/dark-machine-the-animation-9580/language` e `GET /api/show/dark-machine-the-animation-9580/episodes?ep=4&lang=ja-JP`, ambas JSON `200`. A interface exibe seletor de idioma, páginas/listas de episódios e servidor selecionado “VIDSTREAMING”.

### Como ler o player

A rota do episódio apresenta controles de servidor e estado “PLAYING”. A captura não encontrou elemento `<video>` na página kaa.lt no instante observado. Portanto, a evidência permite afirmar que a interface prepara seleção de servidor/episódio, mas não permite concluir qual tecnologia concreta transportou o vídeo nessa visita. Os iframes promocionais e pedidos de anúncios estavam presentes em alvos separados e não são parte do catálogo.

## animefire.one

### Home e ordem visual

1. Barra de navegação: Início, Animes, Filmes, Lançamentos e Entrar.
2. **Mais curtido**: destaques em faixa, com título, sinopse e botão Assistir T1 EP.1.
3. **Novos episódios**: lista vertical, episódio/temporada, idioma e recência.
4. Carrosséis de recomendações e “Mais curtidos”, com seções alternadas de novidades/populares.
5. Rodapé com links legais e aviso sobre hospedagem de vídeo terceirizada.

O navegador recebeu `https://animefire.one/` como documento HTML e depois carregou `main-BZQ5LWRC.js` e vários chunks. Após isso, `GET https://api.animefire.one/home?v=3` retornou JSON `200`; o payload contém `data.hero` e `data.carousels[]` (cada carrossel tem chave, título, subtítulo e itens). Isso caracteriza uma SPA Angular com renderização de conteúdo no cliente, embora o shell venha como HTML.

### Origem e formato dos dados

- Home: `GET https://api.animefire.one/home?v=3` (`200 application/json`), com carrosséis e itens; `GET /externals?v=3` também retornou JSON `200`.
- Catálogo: o bundle Angular monta `GET /animes` e `GET /animes/{categoria}` com parâmetros `genre`, `audio`, `q` e `page`. A resposta é estruturada em `data`, `links` e `meta`, formato de lista paginada. A interface de catálogo também oferece filtros de gênero, qualidade, ano, idioma, status e letras.
- Anime: abrir `/anime/KVGqowMEV3j` pediu `GET https://api.animefire.one/anime/KVGqowMEV3j?v=3` (`200 application/json`). O JSON contém identificador, títulos/localizações, sinopse, imagens, classificação indicativa, gêneros, nota, temporadas, episódios e recomendações.
- Episódio: o bundle do modal declara `GET /episode/{id}` para carregar detalhes do episódio. Clicar em “Assistir T1 EP.1” abriu um `cdk-dialog` Angular e importou sob demanda o chunk `chunk-BBDSYxmP.js`, que contém o componente de episódio/player. Assim, navegar até a ficha não inicia automaticamente o player: o botão dispara uma segunda carga em modal.
- A tentativa opcional `GET /user?v=3` retornou `401`; é dado de conta e não foi necessário para ler o catálogo público.

### Como ler o player

O player vive no modal do episódio e usa um componente de mídia sob demanda. A árvore DOM observada continha um player HTML e um elemento de mídia; isso confirma que a página de episódio solicita mídia separadamente dos metadados. A PoC não copia endpoints de mídia, fontes, identificadores de vídeo, embeds, nem comportamento de reprodução.

## Comparação didática

| Etapa | kaa.lt | animefire.one |
|---|---|---|
| Home | HTML Nuxt já preenchido; APIs JSON completam listas e agenda | Shell Angular; `home?v=3` fornece hero e carrosséis por JSON |
| Busca/lista | `POST /api/search` com JSON; diretório por `?alphabet=` | `GET /animes` com `q`, `genre`, `audio`, `page`; JSON com `data/links/meta` |
| Ficha | Rota HTML SSR com metadados já renderizados | Rota SPA consulta `/anime/{id}?v=3` |
| Episódios | API de idioma e lista de episódios por anime | IDs de episódio vêm na ficha; modal chama `/episode/{id}` |
| Player | Controles de servidor visíveis na rota; player não confirmado no DOM da captura | Componente Angular importado ao clicar; modal de mídia separado |

O padrão útil para um catálogo didático é separar quatro responsabilidades: **coleção de obras**, **ficha de metadados**, **índice de episódios** e **reprodução**. A PoC implementa apenas descoberta e metadados públicos. A ordenação das seções segue essa leitura editorial: destaque, temporada em andamento, guia de temporada, populares e exploração por busca/inicial.

## PoC: Nébula

A home “Nébula” tem identidade própria e reutiliza a hierarquia de descoberta observada: destaque, carrosséis de catálogo/temporada, agenda, populares e busca/A-Z. Os dados vêm ao vivo da API pública AniList GraphQL (`https://graphql.anilist.co`): temporada filtrada por `season:FALL`, `seasonYear:2026`; faixa “Adicionados recentemente” ordenada por `ID_DESC` e limitada a obras com episódios já lançados; ranking por `POPULARITY_DESC`; busca textual por variável `search`. Todas as consultas exigem `type:ANIME` e `isAdult:false`; há ainda filtro local que exclui gêneros Ecchi, Erotica e Hentai. Os cartões levam a páginas públicas de metadados do AniList; não existe player, vídeo, código de embed ou fonte de mídia.

Para executar localmente:

```bash
npm run dev
```
