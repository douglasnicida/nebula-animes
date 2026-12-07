# Configurar Firebase para a Nébula

1. Crie um projeto Firebase no console e registre um app Web.
2. Em **Authentication → Sign-in method**, habilite **Anonymous**.
3. Crie um **Realtime Database** e copie sua URL (incluindo região).
4. Publique as regras de [`database.rules.json`](../database.rules.json) no Realtime Database.
5. Copie `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_DATABASE_URL`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_MESSAGING_SENDER_ID` e `VITE_FIREBASE_APP_ID` para `.env.local`.
6. Mantenha por enquanto `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` em `.env.local`. Na primeira inicialização, o app copia perfis e progresso para Firebase e grava um marcador de importação. Os dados do Supabase não são apagados.
7. Reinicie o servidor Vite e confirme que o perfil e os episódios vistos aparecem. Depois, teste uma sala em dois navegadores/dispositivos.

As chaves do Firebase Web SDK são públicas por natureza; as regras do Realtime Database e a autenticação anônima controlam o acesso. Nunca adicione uma chave de serviço do Firebase ao frontend.
