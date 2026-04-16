-- ============================================================
-- FIX: Add missing UPDATE policy for decisions table
-- Without this, cancelling/completing sessions silently fails
-- because RLS blocks all UPDATE operations.
-- Run this in your Supabase SQL Editor.
-- ============================================================

-- Allow the creator to update their own decision (cancel, complete, etc.)
CREATE POLICY "Only creator can update their decision"
ON decisions FOR UPDATE
TO authenticated
USING (auth.uid() = created_by)
WITH CHECK (auth.uid() = created_by);

-- Also allow members to update status to 'completed' (for vote finalization)
-- (Optional: only add if you want non-creators to finalize sessions)
-- CREATE POLICY "Members can mark decisions as completed"
-- ON decisions FOR UPDATE
-- TO authenticated
-- USING (is_group_member(id));
