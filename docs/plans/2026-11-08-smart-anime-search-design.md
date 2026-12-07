# Busca inteligente de anime

## Objetivo

Encontrar animes com nomes digitados em inglês, português ou japonês e tolerar erros comuns sem substituir resultados exatos por correspondências fracas.

## Desenho aprovado

- Consultar AniList com os títulos em inglês, romaji, nativo e `synonyms`.
- Normalizar caixa, acentos e pontuação para comparar a consulta com os nomes disponíveis.
- Manter a consulta original como principal. Se os resultados não contiverem uma correspondência exata, prefixada ou contida, consultar até seis variações de transposição de letras adjacentes.
- Unificar por AniList ID e reordenar por correspondência exata, prefixo, inclusão e distância Damerau-Levenshtein, preservando a ordem original em empates.
- A disponibilidade de nomes em português depende de eles estarem presentes como sinônimos no AniList.

## Critérios de aceite

1. `naruto` mantém resultados exatos em primeiro lugar.
2. `naurto` pode tentar a variante `naruto` e ordenar essa correspondência acima de nomes distantes.
3. `narut` prioriza títulos que começam com a consulta.
4. Nomes nativos japoneses e sinônimos retornados pelo AniList participam da comparação.
5. Consultas originais e de variantes não duplicam o mesmo anime nos resultados.
