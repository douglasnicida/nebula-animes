# Configurar Firebase para a Nébula

1. Crie um projeto Firebase no console e registre um app Web.
2. Em **Authentication → Sign-in method**, habilite **Anonymous**.
3. Crie um **Realtime Database** e copie sua URL (incluindo região).
4. Publique as regras de [`database.rules.json`](../database.rules.json) com `npx firebase-tools deploy --only database --project PROJECT_ID` (use o valor de `VITE_FIREBASE_PROJECT_ID`) ou cole o arquivo em **Realtime Database → Rules** no Console. O workflow publica esse arquivo no mesmo projeto Firebase configurado para o app.
5. Copie `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_DATABASE_URL`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_MESSAGING_SENDER_ID` e `VITE_FIREBASE_APP_ID` para `.env.local`.
6. Copie as variáveis de `.env.example` para `.env.local` e preencha os valores do app Web.
7. Reinicie o servidor Vite e confirme que o perfil e os episódios vistos aparecem. Depois, teste uma sala em dois navegadores/dispositivos.

As chaves do Firebase Web SDK são públicas por natureza; as regras do Realtime Database e a autenticação anônima controlam o acesso. Nunca adicione uma chave de serviço do Firebase ao frontend.
