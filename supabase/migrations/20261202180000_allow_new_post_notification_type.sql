ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_notification_type_check;

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_notification_type_check
  CHECK (
    notification_type = ANY (
      ARRAY['comment'::text, 'follow'::text, 'like'::text, 'mention'::text, 'new_post'::text]
    )
  );
