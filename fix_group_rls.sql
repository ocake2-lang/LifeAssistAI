-- =============================================
-- Fix for Leave Group Functionality
-- =============================================

-- 1. Add DELETE policy for group_members 
-- This allows users to remove themselves from a group session.
DROP POLICY IF EXISTS "Users can leave groups" ON public.group_members;
CREATE POLICY "Users can leave groups"
ON public.group_members FOR DELETE
TO authenticated
USING (auth.uid() = user_id);

-- 2. Add UPDATE policy for decisions
-- This allows creators to cancel or finalize sessions (change status).
DROP POLICY IF EXISTS "Creators can update their decisions" ON public.decisions;
CREATE POLICY "Creators can update their decisions"
ON public.decisions FOR UPDATE
TO authenticated
USING (auth.uid() = created_by)
WITH CHECK (auth.uid() = created_by);

-- 3. Ensure users can update their own membership (for preferences, etc.)
-- (This is already in supabase_schema.sql but good to double check)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies 
    WHERE tablename = 'group_members' 
    AND policyname = 'Users can update their own memberships'
  ) THEN
    CREATE POLICY "Users can update their own memberships"
    ON public.group_members FOR UPDATE
    TO authenticated
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);
  END IF;
END
$$;

-- 4. Allow creators to remove other members from the group
DROP POLICY IF EXISTS "Creators can remove members" ON public.group_members;
CREATE POLICY "Creators can remove members"
ON public.group_members FOR DELETE
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.decisions d 
    WHERE d.id = group_members.decision_id 
    AND d.created_by = auth.uid()
  )
);

-- 5. Allow creators to delete votes of removed members
DROP POLICY IF EXISTS "Creators can delete member votes" ON public.user_votes;
CREATE POLICY "Creators can delete member votes"
ON public.user_votes FOR DELETE
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.recommendations r
    JOIN public.decisions d ON d.id = r.decision_id
    WHERE r.id = user_votes.recommendation_id
    AND d.created_by = auth.uid()
  )
);
