-- AI Reflection Hub Schema
-- Run this in your Supabase SQL editor

-- 1. Add feedback columns to decision_history
ALTER TABLE decision_history ADD COLUMN IF NOT EXISTS feedback TEXT; -- 'worked', 'didnt_work', 'sort_of'
ALTER TABLE decision_history ADD COLUMN IF NOT EXISTS feedback_note TEXT; -- optional free-text reflection
ALTER TABLE decision_history ADD COLUMN IF NOT EXISTS feedback_at TIMESTAMP WITH TIME ZONE;

-- 2. Create a learned_insights table to store Gemini's distilled learnings per user
CREATE TABLE IF NOT EXISTS learned_insights (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL UNIQUE,
  insight_summary TEXT, -- Gemini-generated summary of what works for this user
  total_feedbacks INTEGER DEFAULT 0,
  last_updated TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

ALTER TABLE learned_insights ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can read own insights"
ON learned_insights FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own insights"
ON learned_insights FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own insights"
ON learned_insights FOR UPDATE TO authenticated USING (auth.uid() = user_id);
