# Progresso e episódios acessados

## Objetivo

Guardar no navegador o progresso de cada episódio para oferecer retomada e indicar visualmente quais episódios já foram abertos.

## Desenho aprovado

- Persistir registros por par `animeId` + `episode` em `localStorage`. Cada registro contém se o episódio foi acessado e a posição atual em segundos.
- Marcar um episódio como acessado quando o usuário o selecionar, independentemente de iniciar a reprodução.
- Ouvir mensagens `progress` do iframe AnimeEmbed e persistir o tempo atual enviado pelo player. Validar a origem (`https://animeembed.com`), janela e envelope de mensagens antes de usar qualquer dado.
- Ao abrir episódio com posição salva, cobrir o player com um diálogo central oferecendo continuar ou começar do início. A opção de continuar configura `start` com o tempo salvo; começar do início usa `start=0` e limpa a posição salva.
- Exibir indicador e estilo diferente nos botões de episódios acessados; mostrar também o progresso aproximado em minutos quando disponível. Manter o estilo de episódio selecionado e o selo de filler.
- Armazenamento local por navegador e perfil, sem backend. Se o armazenamento estiver desabilitado ou falhar, a reprodução continua normalmente sem persistência.

## Integração do player

O player AnimeEmbed atual já usa mensagens versionadas pelo canal `animeembed`. A integração adicionará o evento `progress` ao listener existente e construirá a URL com `start` em segundos após a decisão de retomada. Os dados recebidos serão validados como objeto numérico finito e não negativo. Mensagens de outra origem, outro iframe ou canal/versão serão ignoradas.

## Interface

O diálogo ficará sobre o player e centralizado na viewport, com título do anime, número do episódio, posição formatada como `MM:SS` (ou `H:MM:SS` quando necessário) e botões “Continuar” e “Começar do início”. Para episódios abertos sem progresso, não haverá diálogo.

## Critérios de aceite

1. Ao acessar novamente um episódio com progresso, o diálogo mostra o tempo salvo e oferece continuar do ponto salvo ou do início.
2. Mensagens de progresso atuais atualizam a posição persistida para aquele anime e episódio.
3. Um episódio selecionado permanece visualmente identificado como acessado após navegação/recarregamento no mesmo navegador.
4. Episódios com progresso podem indicar o minuto salvo sem afetar seleção, filler ou navegação da lista.
5. Falha ou indisponibilidade de `localStorage` não impede abrir e assistir episódios.
