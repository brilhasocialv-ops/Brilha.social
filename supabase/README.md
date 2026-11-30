# Brilha — Supabase

Projeto Supabase: `lskpfpuzzslzygeyflaf` (região `sa-east-1`, São Paulo).

## Estado da infraestrutura

- Projeto ativo e saudável.
- Tabelas em `public`: profiles, posts, stories, follows, likes, comments, conversations, conversation_members e messages.
- RLS habilitado nas nove tabelas.
- Buckets públicos: `brilha-avatars` e `brilha-media`.
- Upload permitido somente em pastas cujo primeiro segmento seja o UUID do usuário autenticado.
- Função de criação automática de perfil ligada ao cadastro em Auth.
- Políticas de conversa corrigidas para evitar recursão de RLS; helper fica no schema privado.
- Verificação de segurança do Supabase sem alertas ativos após os ajustes.

## Variáveis de ambiente do frontend

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY` (aceita a chave publishable pública; nunca usar service_role no navegador).

As duas variáveis foram cadastradas no Vercel somente para o ambiente **Preview**. Produção permanece intocada até os testes.

## Integração pendente

A interface da versão-base ainda usa `localStorage` e autenticação local. O código do frontend precisa ser migrado para Supabase Auth, Storage, consultas Postgres e Realtime antes de qualquer publicação. Não considerar a rede social multiusuário pronta apenas porque a infraestrutura foi criada.
