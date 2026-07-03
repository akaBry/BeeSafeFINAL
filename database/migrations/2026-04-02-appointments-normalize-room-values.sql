UPDATE appointments
SET room = NULLIF(trim(regexp_replace(room, '^\s*room[\s#:\.-]*', '', 'i')), '')
WHERE room IS NOT NULL
  AND room ~* '^\s*room';
