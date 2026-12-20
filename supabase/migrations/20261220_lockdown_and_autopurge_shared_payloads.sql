-- ==============================================================================
-- Lockdown & Auto-Purge for public.shared_payloads
-- - Auto-purges expired rows before enforcing the 10,000-row cap
-- - Validates payload wrapper format ('worship-user-data')
-- - Restricts create_shared_payload execution to service_role only (via Edge Function)
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.create_shared_payload(
  p_type    text,
  p_slug    text,
  p_payload jsonb
)
RETURNS table (share_id text, slug text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_share_id text;
  v_count    int;
BEGIN
  -- 1. Opportunistically purge expired share rows so they do not consume quota
  DELETE FROM public.shared_payloads
  WHERE expires_at IS NOT NULL
    AND expires_at <= now();

  -- 2. Guard against storage exhaustion: ceiling of 10,000 active share records
  SELECT count(*) INTO v_count FROM public.shared_payloads;
  IF v_count >= 10000 THEN
    RAISE EXCEPTION 'sharing storage limit reached';
  END IF;

  -- 3. Validate share type and package envelope
  IF p_type NOT IN ('song', 'version', 'setlist') THEN
    RAISE EXCEPTION 'invalid share type';
  END IF;

  IF p_payload IS NULL
     OR jsonb_typeof(p_payload) <> 'object'
     OR p_payload->>'format' <> 'worship-user-data' THEN
    RAISE EXCEPTION 'invalid share payload format';
  END IF;

  -- 4. Hard cap individual payload size: 50KB (plenty for any song/setlist package)
  IF pg_column_size(p_payload) > 50000 THEN
    RAISE EXCEPTION 'payload too large (max 50KB)';
  END IF;

  -- 5. Generate URL-safe random share_id
  v_share_id := replace(replace(replace(
    encode(extensions.gen_random_bytes(9), 'base64'), '/', '_'), '+', '-'), '=', '');

  -- 6. Insert with 90-day expiry
  INSERT INTO public.shared_payloads (share_id, slug, type, payload, created_at, expires_at)
  VALUES (v_share_id, p_slug, p_type, p_payload, now(), now() + interval '90 days');

  RETURN QUERY
  SELECT v_share_id, p_slug;
END;
$$;

-- Restrict creation to service_role only (used by the Turnstile-protected share-payload Edge Function)
REVOKE EXECUTE ON FUNCTION public.create_shared_payload(text, text, jsonb) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_shared_payload(text, text, jsonb) TO service_role;
