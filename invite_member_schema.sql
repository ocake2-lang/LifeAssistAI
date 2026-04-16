-- =============================================
-- Invite Member Feature — Required Schema Notes
-- Run these in Supabase SQL Editor if needed
-- =============================================

-- 1. Ensure public.profiles exists and the email column is indexed
--    (already created by profiles_schema.sql - run that first)
CREATE INDEX IF NOT EXISTS idx_profiles_email ON public.profiles(email);

-- 2. Ensure profiles are readable by authenticated users (for email lookup)
--    This policy may already exist; the IF NOT EXISTS prevents duplicates.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies 
    WHERE tablename = 'profiles' 
    AND policyname = 'Public profiles are viewable by everyone'
  ) THEN
    CREATE POLICY "Public profiles are viewable by everyone"
    ON public.profiles FOR SELECT
    TO authenticated
    USING (true);
  END IF;
END
$$;

-- 3. Notifications: ensure the 'Anyone authenticated can insert notifications' policy exists
--    (already in supabase_schema.sql; this is just a reference)
-- CREATE POLICY "Anyone authenticated can insert notifications"
-- ON notifications FOR INSERT
-- TO authenticated
-- WITH CHECK (true);

-- 4. Enable Realtime on notifications so recipients see invites instantly
ALTER PUBLICATION supabase_realtime ADD TABLE notifications;
