-- Add status and result columns to decisions table
ALTER TABLE decisions ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'active';
ALTER TABLE decisions ADD COLUMN IF NOT EXISTS winning_option TEXT;
ALTER TABLE decisions ADD COLUMN IF NOT EXISTS ai_recommendation TEXT;

-- Update existing decisions to 'completed' if they are past their expiry
UPDATE decisions SET status = 'completed' WHERE expires_at < NOW() AND status = 'active';
