-- Allow Story uploads from modern phone cameras while keeping a bounded upload size.
update storage.buckets
set file_size_limit = 52428800,
    allowed_mime_types = array[
      'image/jpeg','image/png','image/webp',
      'video/mp4','video/quicktime','video/webm'
    ]::text[]
where id = 'brilha-media';
