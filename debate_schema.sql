-- Create group_debates table for real-time discussion
CREATE TABLE IF NOT EXISTS public.group_debates (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  decision_id UUID REFERENCES public.decisions(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) NOT NULL,
  user_name TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Enable RLS
ALTER TABLE public.group_debates ENABLE ROW LEVEL SECURITY;

-- Anyone authenticated can read debate messages (restricted to group members in real production)
CREATE POLICY "Anyone authenticated can read debates" 
ON public.group_debates FOR SELECT 
TO authenticated 
USING (true);

-- Anyone authenticated can send a message
CREATE POLICY "Anyone authenticated can insert debate messages" 
ON public.group_debates FOR INSERT 
TO authenticated 
WITH CHECK (auth.uid() = user_id);

-- System or AI can insert as well
-- (Policies usually handle this via service role or specific IDs)
