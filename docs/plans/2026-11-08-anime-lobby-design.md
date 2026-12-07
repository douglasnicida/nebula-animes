# Lobby para páginas genéricas de anime

## Objetivo

Abrir um lobby de escolha de episódio ao acessar um anime sem episódio específico e manter a reprodução direta para links que indiquem um episódio.

## Desenho aprovado

- `#anime/{animeId}` abre um lobby sem iniciar reprodução, tanto para anime nunca iniciado quanto para anime com histórico.
- O lobby mostra a identidade do anime, informa que é possível escolher um episódio na lista e oferece um botão para continuar o episódio com progresso salvo mais recente, quando existir.
- A lista de episódios continua disponível no lobby. Os marcadores de acesso e progresso permanecem visíveis.
- `#anime/{animeId}/episode/{episode}` continua carregando diretamente o episódio indicado e preserva o diálogo de retomada quando há posição salva.
- Cards de episódio da tela inicial mantêm seus links específicos. Links genéricos de anime levam ao lobby.

## Fluxo

A rota sem `episode` deixa `selectedEpisode` em zero, limpa o iframe e mantém o painel de escolha. Uma rota com `episode` seleciona a página que contém esse número e inicia o fluxo de reprodução já existente. O lobby encontra o registro com maior `updatedAt` para o anime entre os episódios acessados que ainda tenham `currentTime > 0`; seu botão navega para a rota explícita desse episódio.

## Critérios de aceite

1. Abrir `#anime/{id}` não inicia o episódio mais recente nem o episódio 1; mostra o lobby e a lista.
2. Se houver progresso salvo, “Continuar” abre o episódio salvo com retomada.
3. Abrir `#anime/{id}/episode/{n}` reproduz o episódio `n` diretamente.
4. Links de episódios específicos da tela inicial continuam abrindo o episódio do card.
