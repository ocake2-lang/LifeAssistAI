import { supabase } from '../supabase';

export interface Decision {
  id: string;
  title: string;
  description: string;
  created_by: string;
  created_at: string;
}

export interface RecommendationVote {
  id: string;
  recommendation_id: string;
  user_id: string;
  vote_type: number; // 1 for Upvote, -1 for Vote Out
}

export interface DecisionVote {
  id: string;
  decision_id: string;
  user_id: string;
  vote: string; // e.g. "Feasible"
}

export interface Consensus {
  [key: string]: number;
}

/**
 * Fetch all active decisions from the database.
 */
export async function fetchDecisions() {
  const { data, error } = await supabase
    .from('decisions')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Error fetching decisions:', error);
    throw error;
  }

  return data as Decision[];
}

/**
 * Submit a vote for a specific decision (Legacy/Text-based).
 */
export async function submitDecisionVote(decisionId: string, voteChoice: string) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('User must be logged in to vote');

  const { data, error } = await supabase
    .from('votes')
    .upsert({
      decision_id: decisionId,
      user_id: user.id,
      vote: voteChoice,
    }, { onConflict: 'user_id,decision_id' });

  if (error) {
    console.error('Error submitting vote:', error);
    throw error;
  }

  return data;
}

/**
 * Submit a vote for a recommendation (New Numerical System).
 */
export async function submitVote(recId: string, voteType: number) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('User must be logged in to vote');

  const { data, error } = await supabase
    .from('user_votes')
    .upsert({
      recommendation_id: recId,
      user_id: user.id,
      vote_type: voteType,
    }, { onConflict: 'user_id,recommendation_id' });

  if (error) {
    console.error('Error submitting recommendation vote:', error);
    throw error;
  }

  return data;
}

/**
 * Fetch votes for a decision and calculate consensus percentage (Text-based).
 */
export async function calculateConsensus(decisionId: string) {
  const { data, error } = await supabase
    .from('votes')
    .select('vote')
    .eq('decision_id', decisionId);

  if (error) {
    console.error('Error fetching votes for consensus:', error);
    throw error;
  }

  const totalVotes = data.length;
  if (totalVotes === 0) return {};

  const counts: { [key: string]: number } = {};
  data.forEach((v) => {
    counts[v.vote] = (counts[v.vote] || 0) + 1;
  });

  const percentages: Consensus = {};
  Object.keys(counts).forEach((key) => {
    percentages[key] = Math.round((counts[key] / totalVotes) * 100);
  });

  return percentages;
}

/**
 * Set up real-time subscription for recommendation voting.
 */
export function subscribeToVotes(recId: string, callback: () => void) {
  return supabase
    .channel(`votes-channel-${recId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'user_votes',
        filter: `recommendation_id=eq.${recId}`,
      },
      () => {
        callback();
      }
    )
    .subscribe();
}

/**
 * Set up real-time subscription for text-based decision voting.
 */
export function subscribeToDecisionVotes(decisionId: string, callback: () => void) {
  return supabase
    .channel(`dec-votes-channel-${decisionId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'votes',
        filter: `decision_id=eq.${decisionId}`,
      },
      () => {
        callback();
      }
    )
    .subscribe();
}
