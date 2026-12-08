-- Corrige os valores usados pela Central de Moderação e permite seus avisos internos.
-- Mantém os códigos internos existentes e acrescenta os valores já utilizados pelo fluxo da interface.

alter table public.content_reports
  drop constraint if exists content_reports_decision_check;

alter table public.content_reports
  add constraint content_reports_decision_check
  check (
    decision is null
    or decision = any (array[
      'no_violation',
      'content_removed',
      'warning',
      'temporary_restriction',
      'suspension',
      'temporary_ban',
      'account_terminated'
    ]::text[])
  );

alter table public.moderation_actions
  drop constraint if exists moderation_actions_action_check;

alter table public.moderation_actions
  add constraint moderation_actions_action_check
  check (
    action = any (array[
      'guidance',
      'warning',
      'temporary_restriction',
      'suspension',
      'temporary_ban',
      'account_terminated',
      'content_removed',
      'reinstated',
      'block_photos',
      'block_account_access',
      'block_stories',
      'block_text_posts',
      'block_chat'
    ]::text[])
  );

alter table public.notifications
  drop constraint if exists notifications_notification_type_check;

alter table public.notifications
  add constraint notifications_notification_type_check
  check (
    notification_type = any (array[
      'comment',
      'follow',
      'like',
      'mention',
      'new_post',
      'message',
      'new_story',
      'story_comment',
      'moderation_report',
      'moderation_notice'
    ]::text[])
  );
