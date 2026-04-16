-- 1. Create decisions table
CREATE TABLE IF NOT EXISTS decisions (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  created_by UUID REFERENCES auth.users(id) NOT NULL,
  expires_at TIMESTAMP WITH TIME ZONE,
  budget TEXT,
  time_available TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 2. Create votes table
CREATE TABLE IF NOT EXISTS votes (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  decision_id UUID REFERENCES decisions(id) ON DELETE CASCADE NOT NULL,
  user_id UUID REFERENCES auth.users(id) NOT NULL,
  vote TEXT NOT NULL, -- e.g., "Feasible", "Improbable", "Needs More Math"
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
  -- Unique Constraint: A user can only vote once per decision
  UNIQUE(user_id, decision_id)
);

-- 3. Enable RLS
ALTER TABLE decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE votes ENABLE ROW LEVEL SECURITY;

-- 4. Policies for decisions table

-- Anyone logged in can Read decisions
CREATE POLICY "Anyone logged in can read decisions"
ON decisions FOR SELECT
TO authenticated
USING (true);

-- Only the creator can Delete their decision
CREATE POLICY "Only creator can delete their decision"
ON decisions FOR DELETE
TO authenticated
USING (auth.uid() = created_by);

-- Allow creator to insert decisions
CREATE POLICY "Authenticated users can create decisions"
ON decisions FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = created_by);

-- 5. Policies for votes table

-- Only logged-in users can Insert a vote
CREATE POLICY "Only logged-in users can insert a vote"
ON votes FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = user_id);

-- Anyone logged in can read votes (necessary to calculate group consensus)
CREATE POLICY "Anyone logged in can read votes"
ON votes FOR SELECT
TO authenticated
USING (true);

-- Users can update their own votes
CREATE POLICY "Users can update their own votes"
ON votes FOR UPDATE
TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

-- 6. Update decision_history to include more details for the "Details" view
ALTER TABLE decision_history ADD COLUMN IF NOT EXISTS rationale TEXT;
ALTER TABLE decision_history ADD COLUMN IF NOT EXISTS action_step TEXT;

-- 7. Notifications table for group decision alerts
CREATE TABLE IF NOT EXISTS notifications (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  type TEXT DEFAULT 'group_invite', -- e.g., 'group_invite', 'decision_made'
  related_id UUID, -- ID for the decision or other linked item
  is_read BOOLEAN DEFAULT false,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can read their own notifications"
ON notifications FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

CREATE POLICY "Users can update their own notifications"
ON notifications FOR UPDATE
TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

-- System or other users can insert notifications (simplified for now)
CREATE POLICY "Anyone authenticated can insert notifications"
ON notifications FOR INSERT
TO authenticated
WITH CHECK (true);
-- 8. Group members table
CREATE TABLE IF NOT EXISTS group_members (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  decision_id UUID REFERENCES decisions(id) ON DELETE CASCADE NOT NULL,
  user_id UUID REFERENCES auth.users(id) NOT NULL,
  preferences JSONB,
  joined_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
  UNIQUE(decision_id, user_id)
);

-- Function to break RLS recursion for group membership checks
CREATE OR REPLACE FUNCTION is_group_member(d_id UUID)
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM group_members 
    WHERE decision_id = d_id AND user_id = auth.uid()
  );
$$ LANGUAGE sql SECURITY DEFINER;

ALTER TABLE group_members ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Group members can see each other"
ON group_members FOR SELECT TO authenticated 
USING (is_group_member(decision_id));

CREATE POLICY "Users can join groups"
ON group_members FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own memberships"
ON group_members FOR UPDATE TO authenticated USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

-- Enable Realtime
ALTER PUBLICATION supabase_realtime ADD TABLE group_members;

-- 9. Group messages table for debate chat
CREATE TABLE IF NOT EXISTS group_messages (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  decision_id UUID REFERENCES decisions(id) ON DELETE CASCADE NOT NULL,
  user_id UUID REFERENCES auth.users(id), -- Nullable for AI messages
  user_name TEXT, -- Store display name for quick access
  message TEXT NOT NULL,
  is_ai BOOLEAN DEFAULT false,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

ALTER TABLE group_messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone in group can read messages"
ON group_messages FOR SELECT TO authenticated USING (true);

CREATE POLICY "Users can send messages"
ON group_messages FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

CREATE POLICY "System/AI can insert messages"
ON group_messages FOR INSERT TO authenticated WITH CHECK (is_ai = true);

-- Enable Realtime for messages
ALTER PUBLICATION supabase_realtime ADD TABLE group_messages;
