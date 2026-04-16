-- 1. Create recommendations table
CREATE TABLE IF NOT EXISTS recommendations (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  content TEXT NOT NULL,
  author_id UUID REFERENCES auth.users(id) NOT NULL,
  decision_id UUID REFERENCES public.decisions(id) ON DELETE CASCADE NOT NULL,
  vote_score INTEGER DEFAULT 0,
  upvotes_count INTEGER DEFAULT 0,
  total_votes_count INTEGER DEFAULT 0,
  status TEXT DEFAULT 'active', -- 'active' or 'rejected'
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 2. Create user_votes table to track which user voted on which recommendation
CREATE TABLE IF NOT EXISTS user_votes (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) NOT NULL,
  recommendation_id UUID REFERENCES recommendations(id) ON DELETE CASCADE NOT NULL,
  vote_type INTEGER CHECK (vote_type IN (1, -1)), -- 1 for Upvote, -1 for Vote Out (Downvote)
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
  -- Unique Constraint: A user can only vote once per recommendation 
  UNIQUE(user_id, recommendation_id)
);

-- 3. Enable RLS
ALTER TABLE recommendations ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_votes ENABLE ROW LEVEL SECURITY;

-- 4. Policies for recommendations table
-- Anyone authenticated can read recommendations
CREATE POLICY "Anyone authenticated can read recommendations"
ON recommendations FOR SELECT TO authenticated USING (true);

-- Users can insert their own recommendations if they are part of the group
CREATE POLICY "Group members can suggest options"
ON recommendations FOR INSERT 
TO authenticated 
WITH CHECK (
  auth.uid() = author_id AND
  EXISTS (
    SELECT 1 FROM group_members 
    WHERE decision_id = recommendations.decision_id 
    AND user_id = auth.uid()
  )
);

-- System/trigger needs to be able to update recommendations for counters
CREATE POLICY "Allow authenticated users to update recommendations via counters"
ON recommendations FOR UPDATE TO authenticated USING (true);

-- 5. Policies for user_votes table
-- Anyone logged in can read votes (to calculate scores)
CREATE POLICY "Anyone authenticated can read votes"
ON user_votes FOR SELECT TO authenticated USING (true);

-- Users can insert/update their own votes
CREATE POLICY "Users can cast votes"
ON user_votes FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own votes"
ON user_votes FOR UPDATE TO authenticated USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete their own votes"
ON user_votes FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- 6. Trigger to automatically update vote_score, upvotes_count, and total_votes_count
-- Also handles the "Rejected" status logic.
CREATE OR REPLACE FUNCTION handle_vote_update()
RETURNS TRIGGER AS $$
BEGIN
    IF (TG_OP = 'INSERT') THEN
        UPDATE recommendations
        SET 
            vote_score = vote_score + NEW.vote_type,
            upvotes_count = upvotes_count + (CASE WHEN NEW.vote_type = 1 THEN 1 ELSE 0 END),
            total_votes_count = total_votes_count + 1
        WHERE id = NEW.recommendation_id;
    ELSIF (TG_OP = 'UPDATE') THEN
        UPDATE recommendations
        SET 
            vote_score = vote_score - OLD.vote_type + NEW.vote_type,
            upvotes_count = upvotes_count - (CASE WHEN OLD.vote_type = 1 THEN 1 ELSE 0 END) + (CASE WHEN NEW.vote_type = 1 THEN 1 ELSE 0 END)
        WHERE id = NEW.recommendation_id;
    ELSIF (TG_OP = 'DELETE') THEN
        UPDATE recommendations
        SET 
            vote_score = vote_score - OLD.vote_type,
            upvotes_count = upvotes_count - (CASE WHEN OLD.vote_type = 1 THEN 1 ELSE 0 END),
            total_votes_count = total_votes_count - 1
        WHERE id = OLD.recommendation_id;
    END IF;

    -- Voted Out Logic: Automatically mark as 'rejected' if score < -5
    UPDATE recommendations
    SET status = CASE WHEN vote_score < -5 THEN 'rejected' ELSE 'active' END
    WHERE id = COALESCE(NEW.recommendation_id, OLD.recommendation_id);

    RETURN NULL;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER on_vote_change
AFTER INSERT OR UPDATE OR DELETE ON user_votes
FOR EACH ROW EXECUTE FUNCTION handle_vote_update();

-- 7. Enable Realtime
ALTER PUBLICATION supabase_realtime ADD TABLE recommendations;
ALTER PUBLICATION supabase_realtime ADD TABLE user_votes;
