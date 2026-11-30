# Brilha — Supabase

Projeto Supabase: `lskpfpuzzslzygeyflaf` (região `sa-east-1`, São Paulo).

## Estrutura atual

- Projeto Supabase ativo.
- Tabelas: `profiles`, `posts`, `stories`, `follows`, `likes`, `comments`, `conversations`, `conversation_members` e `messages`.
- RLS habilitado nas tabelas expostas.
- Buckets públicos: `brilha-avatars` e `brilha-media`; gravação limitada a pastas iniciadas pelo UUID do usuário.
- Cadastro em Auth cria o perfil por trigger.
- A função auxiliar das políticas de conversa está no schema privado para evitar recursão de RLS.
- Acesso SQL de `anon` às tabelas sociais foi revogado; o acesso do app é autenticado.
- Os avisos de segurança do Supabase estão zerados. As políticas foram otimizadas para avaliar `auth.uid()` uma vez por consulta.

## Código nesta branch

Branch de trabalho: `supabase-integration`, criada a partir da referência estável das 20h11.

- `brilha-backend.js`: cliente Supabase e serviços de Auth, perfil, Storage, feed, stories, curtidas, comentários e exclusão.
- `index.html` e `src/index.html`: login/cadastro Supabase e interface conectada aos serviços sociais já migrados.
- A interface continua sendo HTML estático; o SDK é carregado pelo CDN oficial do Supabase JS.

O frontend usa somente a chave pública publishable. Nunca colocar `service_role` ou secret key no navegador.

## Estado da migração

**Já conectado:** cadastro/login por e-mail e senha, restauração de sessão, perfis, avatar no Storage, feed de fotos, stories de 24 horas (foto/vídeo), curtidas, comentários e exclusão de publicações/stories.

**Ainda pendente:** sincronizar seguidores/contagens, mensagens privadas em tempo real, comentários/reações de stories, migração de conteúdo legado salvo apenas no navegador, validação completa em dois usuários/dispositivos e testes no navegador Android.

## Vercel

O projeto `brilha-social` permanece sem publicação nova. As variáveis de Preview foram cadastradas; a branch de integração ainda não foi implantada. Nenhuma alteração foi enviada para Production.

## Testes realizados

- Sintaxe JavaScript dos arquivos de entrada e backend validada.
- Verificado que `anon` não tem privilégios SQL nas tabelas sociais.
- Verificado RLS habilitado e estrutura de colunas de feed/stories.
- Advisor de segurança: sem alertas ativos.
- Ainda não foi feito teste funcional com cadastro real nem upload via navegador; isso requer validar a branch em Preview antes de liberar a integração.
