# Alternativa para trechos demorados no player

## Objetivo

Dar feedback claro quando o AnimeEmbed reporta buffering e oferecer uma tentativa manual em outro servidor no último ponto salvo.

## Desenho aprovado

- Escutar os eventos `buffering` do iframe AnimeEmbed e mostrar “Carregando o trecho selecionado…”.
- Se o buffering persistir por 8 segundos sem progresso temporal, mostrar uma ação para tentar o servidor alternativo.
- A ação recarrega o iframe com o parâmetro de servidor alternativo e `start` igual ao último tempo persistido localmente.
- Eventos de progresso que avancem o tempo fecham o estado de buffering/stalled.
- A troca é uma tentativa de contingência. O stream continua no iframe do provedor e o app não pode garantir que o servidor alternativo terá menor latência.

## Critérios de aceite

1. Buffering mostra feedback ao usuário.
2. Buffering persistente oferece troca entre servidor 1 e 2.
3. A troca tenta retomar no último ponto salvo.
4. A retomada normal e o retry no servidor atual continuam funcionando.
