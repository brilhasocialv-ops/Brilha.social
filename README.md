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

## Feed fofo, queer, 3D e animado (2026-12-15)

- O app abre direto no feed: com sessão salva, o splash é curto (650 ms) e cai no feed; login e cadastro recém-criado também vão direto para o feed. Sem sessão, aparece a tela de login (os dados do feed são protegidos).
- A camada visual fica no final do `index.html` (`#brilha-feed-fofo-queer-3d` + `#brilha-feed-dinamico`): gradientes arco-íris suaves, blobs orgânicos com parallax leve, cartões com profundidade 3D e tilt no mouse, entrada dos posts em cascata, stories balançando, adesivos flutuantes e corações ao curtir.
- Respeita `prefers-reduced-motion` (desliga animações/tilt/parallax) e não altera backend, autenticação nem funções existentes.
- Publicar: subir os arquivos na Vercel como site estático (sem build). O cache do PWA foi para `brilha-pwa-v13` para o celular pegar a versão nova.

## Menu espelhado holográfico (2026-12-15)

Menu inferior virou pílula flutuante centralizada, bem arredondada, espelhada (vidro com reflexo que varre e brilho embaixo) e holográfica animada (gradiente arco-íris em movimento, item ativo em 3D com ícone dançando, botão de criar em esfera holográfica). Menu lateral, barra do topo, abas e menus de reação seguem a mesma linguagem. Fundo aurora animado, login e feed reforçados. Respeita `prefers-reduced-motion`. Cache do PWA em `brilha-pwa-v14`.
