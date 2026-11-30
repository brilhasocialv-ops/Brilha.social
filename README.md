# Brilha.social ✨

Rede social mobile-first para compartilhar fotos no feed, publicar stories com duração de 24 horas, curtir, comentar, descobrir pessoas e conversar.

## Rodar localmente

```bash
npm install
npm run dev
```

## Backend Supabase

O frontend reconhece `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` via `.env.local`. Sem essas variáveis, funciona em modo demonstração com dados locais no navegador. O chat demonstrativo é local e não envia mensagens a outras contas.

O arquivo `supabase/schema.sql` contém a estrutura inicial do banco (perfis, posts, stories com expiração, curtidas, comentários, seguidores e mensagens) e políticas RLS. Para ativar o modo multiusuário, crie um projeto Supabase, execute o SQL, crie os buckets `post-media` e `story-media` e configure as duas variáveis públicas no ambiente Vercel. Nunca use `service_role` no frontend.

## Deploy

Projeto preparado para Vercel com Vite. Build: `npm run build` (saída `dist`).
