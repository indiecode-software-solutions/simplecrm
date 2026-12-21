-- Backfill primary email / phone onto leads when earlier Meta/webhook ingestion
-- stored an alias field (e.g. "Work email address") only inside custom_fields.
-- Safe and idempotent to re-run multiple times.

WITH email_candidates AS (
  SELECT
    l.id,
    trim(e.val) AS extracted_email,
    e.key_name AS extracted_key
  FROM public.leads l
  CROSS JOIN LATERAL (
    SELECT k AS key_name, v AS val
    FROM jsonb_each_text(l.custom_fields) AS kv(k, v)
    WHERE trim(v) <> ''
      AND v LIKE '%@%'
      AND regexp_replace(lower(k), '[^a-z0-9]', '', 'g') ~ '^(email|mail|emailaddress|emailid|mailid|workemail|workemailaddress|workmail|businessemail|businessemailaddress|businessmail|officialemail|officialemailaddress|personalemail|contactemail|primaryemail|corporateemail|companyemail|youremail|emailadd)$'
    ORDER BY
      CASE regexp_replace(lower(k), '[^a-z0-9]', '', 'g')
        WHEN 'email' THEN 1
        WHEN 'workemail' THEN 2
        WHEN 'workemailaddress' THEN 2
        WHEN 'businessemail' THEN 2
        WHEN 'officialemail' THEN 2
        ELSE 3
      END ASC
    LIMIT 1
  ) e
  WHERE (l.email IS NULL OR trim(l.email) = '')
    AND l.custom_fields IS NOT NULL
)
UPDATE public.leads l
SET
  email = ec.extracted_email,
  custom_fields = l.custom_fields - ec.extracted_key
FROM email_candidates ec
WHERE l.id = ec.id;

WITH phone_candidates AS (
  SELECT
    l.id,
    regexp_replace(trim(e.val), '^p:', '', 'i') AS extracted_phone,
    e.key_name AS extracted_key
  FROM public.leads l
  CROSS JOIN LATERAL (
    SELECT k AS key_name, v AS val
    FROM jsonb_each_text(l.custom_fields) AS kv(k, v)
    WHERE length(regexp_replace(v, '\D', '', 'g')) >= 6
      AND regexp_replace(lower(k), '[^a-z0-9]', '', 'g') ~ '^(phonenumber|phone|phoneno|contactnumber|contactno|tel|telephone|mobile|mobilenumber|mobileno|cell|cellphone|workphone|workphonenumber|primaryphone|directphone|officephone|yourphone|whatsapp|whatsappnumber|whatsappno|wanumber|wano)$'
    ORDER BY
      CASE
        WHEN regexp_replace(lower(k), '[^a-z0-9]', '', 'g') IN ('phonenumber','phone','phoneno','contactnumber','contactno','tel','telephone') THEN 1
        WHEN regexp_replace(lower(k), '[^a-z0-9]', '', 'g') IN ('whatsapp','whatsappnumber','whatsappno','wanumber','wano') THEN 3
        ELSE 2
      END ASC
    LIMIT 1
  ) e
  WHERE (l.phone IS NULL OR trim(l.phone) = '')
    AND l.custom_fields IS NOT NULL
)
UPDATE public.leads l
SET
  phone = pc.extracted_phone,
  custom_fields = l.custom_fields - pc.extracted_key
FROM phone_candidates pc
WHERE l.id = pc.id;
