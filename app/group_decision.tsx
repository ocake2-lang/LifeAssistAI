import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  TextInput,
  Alert,
  Dimensions,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { supabase } from '../supabase';
import { GoogleGenerativeAI } from '@google/generative-ai';
import * as Haptics from 'expo-haptics';
import { MaterialCommunityIcons, Feather, Ionicons } from '@expo/vector-icons';
import Animated, { FadeInDown, FadeInUp, Layout, useAnimatedStyle, withSpring, useSharedValue, FadeIn } from 'react-native-reanimated';
import { Modal } from 'react-native';
import BottomNav from '../components/BottomNav';
import DebateChat from '../components/DebateChat';

const { width } = Dimensions.get('window');
const API_KEY = process.env.EXPO_PUBLIC_GEMINI_API_KEY || '';
const genAI = new GoogleGenerativeAI(API_KEY);

export default function GroupDecisionScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const decisionId = params.decisionId as string;
  const initialQuestion = params.question as string;
  const groupName = params.groupName as string;
  const code = params.code as string;

  const [options, setOptions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [optionA, setOptionA] = useState("");
  const [optionB, setOptionB] = useState("");
  const [isCreator, setIsCreator] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [aiRecommendation, setAiRecommendation] = useState<string | null>(null);
  const [isGeneratingRec, setIsGeneratingRec] = useState(false);
  const [budget, setBudget] = useState<string | null>(null);
  const [timeAvailable, setTimeAvailable] = useState<string | null>(null);
  const [memberPrefs, setMemberPrefs] = useState<any[]>([]);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [timeRemaining, setTimeRemaining] = useState<string | null>(null);
  const [showChat, setShowChat] = useState(false);
  const [isSuggesting, setIsSuggesting] = useState(false);
  const [newSuggestion, setNewSuggestion] = useState("");
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [isInviting, setIsInviting] = useState(false);
  const [hasSavedToHistory, setHasSavedToHistory] = useState(false);
  const [decisionStatus, setDecisionStatus] = useState<string>('active');
  const hasFinalized = useRef(false);

  const [showMembersModal, setShowMembersModal] = useState(false);
  const [groupMembers, setGroupMembers] = useState<any[]>([]);
  const [isLoadingMembers, setIsLoadingMembers] = useState(false);

  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const insets = useSafeAreaInsets();
  const showChatRef = useRef(showChat);

  useEffect(() => {
    showChatRef.current = showChat;
    if (showChat) setUnreadChatCount(0);
  }, [showChat]);

  useEffect(() => {
    if (showMembersModal) {
      fetchGroupMembers();
    }
  }, [showMembersModal]);

  useEffect(() => {
    const fetchInitialChatCount = async () => {
      const { count } = await supabase
        .from('group_messages')
        .select('*', { count: 'exact', head: true })
        .eq('decision_id', decisionId);
      
      if (count && count > 0 && !showChatRef.current) {
        setUnreadChatCount(count);
      }
    };
    fetchInitialChatCount();

    const chatSub = supabase
      .channel(`chat-notif-${decisionId}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'group_messages',
        filter: `decision_id=eq.${decisionId}`
      }, () => {
        if (!showChatRef.current) {
          setUnreadChatCount(prev => prev + 1);
        }
      })
      .subscribe();

    return () => {
      chatSub.unsubscribe();
    };
  }, [decisionId]);

  useEffect(() => {
    checkUser();
    const sub = subscribeToVotes();
    fetchOptions();

    // Auto-refresh polling every 5 seconds as a fallback for realtime
    const pollInterval = setInterval(() => {
      fetchOptions(true);
    }, 5000);

    return () => {
      if (sub) sub.unsubscribe();
      clearInterval(pollInterval);
    };
  }, [decisionId]);

  const checkUser = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (user) {
      setUserId(user.id);
      const { data } = await supabase.from('decisions')
        .select('created_by, expires_at, budget, time_available, status, ai_recommendation')
        .eq('id', decisionId)
        .single();
      if (data?.created_by === user.id) setIsCreator(true);
      if (data?.expires_at) setExpiresAt(data.expires_at);
      if (data?.budget) setBudget(data.budget);
      if (data?.time_available) setTimeAvailable(data.time_available);
      if (data?.status) setDecisionStatus(data.status);
      if (data?.ai_recommendation) setAiRecommendation(data.ai_recommendation);

      // Fetch members preferences
      const { data: members } = await supabase.from('group_members').select('preferences').eq('decision_id', decisionId).not('preferences', 'is', null);
      if (members) setMemberPrefs(members.map(m => m.preferences));
    }
  };

  useEffect(() => {
    if (!expiresAt || decisionStatus === 'completed') return;

    const timer = setInterval(() => {
      const now = new Date();
      const end = new Date(expiresAt);
      const diff = end.getTime() - now.getTime();

      if (diff <= 0) {
        setTimeRemaining("EXPIRED");
        clearInterval(timer);
        if (!hasFinalized.current) {
          declareWinner();
        }
      } else {
        const mins = Math.floor(diff / 60000);
        const secs = Math.floor((diff % 60000) / 1000);
        setTimeRemaining(`${mins}m ${secs}s`);
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [expiresAt, options, decisionStatus]);

  const declareWinner = async () => {
    // Only proceed if we haven't already finalized in this session
    if (hasFinalized.current || options.length === 0) return;
    hasFinalized.current = true;

    const winner = options[0];
    const totalVotes = options.reduce((sum, o) => sum + (o.upvotes_count || 0), 0);

    // Skip if nothing was voted on
    if (totalVotes === 0) {
      Alert.alert(
        "🗳️ Voting Closed!",
        "No votes were cast. The session has ended without a winner.",
        [{ text: "View Results", style: "default" }]
      );
      return;
    }

    Alert.alert(
      "🗳️ Voting Closed!",
      `The winner is: "${winner.content}" with ${winner.upvotes_count} votes!\n\nGenerating AI final insight...`,
      [{ text: "View Results", style: "default" }]
    );

    if (!aiRecommendation) {
      const rec = await generateAiRecommendation();
      if (rec) {
        await notifyGroupOfWinner(winner.content, rec);
      }
    } else {
      // If we somehow already have recommendation, save now
      saveGroupDecisionToHistory(winner.content, aiRecommendation);
      await notifyGroupOfWinner(winner.content, aiRecommendation);
    }
  };

  const notifyGroupOfWinner = async (winningOption: string, recommendation: string) => {
    try {
      // Double check if another user already finalized this session
      const { data: statusCheck } = await supabase.from('decisions').select('status').eq('id', decisionId).single();
      if (statusCheck?.status === 'completed') return;

      // 1. Get all members of the group
      const { data: members, error: mError } = await supabase
        .from('group_members')
        .select('user_id')
        .eq('decision_id', decisionId);

      if (mError) throw mError;
      if (!members || members.length === 0) return;

      console.log(`Sending notifications to ${members.length} members...`);

      // 2. Insert notifications for all members except maybe the one who triggered it (optional)
      // Actually, send to everyone so they all see it in their list.
      const notifications = members.map(m => ({
        user_id: m.user_id,
        title: '🏆 Decision Reached!',
        message: `The group chose: "${winningOption}". AI Insight: ${recommendation.substring(0, 100)}...`,
        type: 'decision_made',
        related_id: decisionId,
        is_read: false,
      }));

      const { error: nError } = await supabase.from('notifications').insert(notifications);
      if (nError) throw nError;

      // 3. Mark the decision as completed so others don't re-trigger
      await supabase
        .from('decisions')
        .update({
          status: 'completed',
          winning_option: winningOption,
          ai_recommendation: recommendation
        })
        .eq('id', decisionId);

      setDecisionStatus('completed');
      console.log('Group notifications sent and decision marked complete.');
    } catch (err) {
      console.error('Failed to send group notifications:', err);
    }
  };

  const saveGroupDecisionToHistory = async (winningOption: string, rationale: string) => {
    if (hasSavedToHistory) return;
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      console.log('Auto-saving group decision to history...');

      const { error } = await supabase.from('decision_history').insert([{
        user_id: user.id,
        question: initialQuestion,
        recommendation: winningOption,
        rationale: rationale,
        mode: 'group',
        date: new Date().toISOString(),
        mood: memberPrefs.length > 0 ? memberPrefs[0]?.mood : null, // Pick first member's mood as representative or generic
        action_step: 'Take action based on the group consensus.'
      }]);

      if (error) throw error;
      setHasSavedToHistory(true);
      console.log('Group decision successfully recorded in history.');
    } catch (err) {
      console.error('Failed to auto-save group history:', err);
    }
  };

  const fetchOptions = async (silent = false) => {
    if (!silent) setLoading(true);
    else setIsRefreshing(true);

    try {
      const { data, error } = await supabase
        .from('recommendations')
        .select('*')
        .eq('decision_id', decisionId)
        .order('upvotes_count', { ascending: false })
        .order('created_at', { ascending: true });

      if (!error && data) setOptions(data);

      const { data: members, error: mError } = await supabase
        .from('group_members')
        .select('preferences')
        .eq('decision_id', decisionId)
        .not('preferences', 'is', null);

      if (!mError && members) setMemberPrefs(members.map(m => m.preferences));
    } catch (err) {
      console.error("Fetch options failed:", err);
    } finally {
      if (!silent) setLoading(false);
      else setIsRefreshing(false);
    }
  };

  const fetchGroupMembers = async () => {
    setIsLoadingMembers(true);
    try {
      const { data: members, error } = await supabase
        .from('group_members')
        .select('user_id')
        .eq('decision_id', decisionId);

      if (error) throw error;
      if (!members || members.length === 0) {
        setGroupMembers([]);
        return;
      }

      const userIds = members.map(m => m.user_id);
      const { data: profiles, error: pError } = await supabase
        .from('profiles')
        .select('id, full_name, email, avatar_url')
        .in('id', userIds);

      if (pError) throw pError;
      if (profiles) setGroupMembers(profiles);
    } catch (err) {
      console.error("Fetch members failed:", err);
    } finally {
      setIsLoadingMembers(false);
    }
  };

  const removeGroupMember = (targetUserId: string, targetName: string) => {
    Alert.alert(
      "Remove Member",
      `Are you sure you want to remove ${targetName} from the group?`,
      [
        { text: "Cancel", style: "cancel" },
        { 
          text: "Remove", 
          style: "destructive", 
          onPress: async () => {
            try {
              setIsLoadingMembers(true);
              
              if (options.length > 0) {
                const recIds = options.map(o => o.id);
                await supabase
                  .from('user_votes')
                  .delete()
                  .eq('user_id', targetUserId)
                  .in('recommendation_id', recIds);
              }

              const { error } = await supabase
                .from('group_members')
                .delete()
                .match({ decision_id: decisionId, user_id: targetUserId });

              if (error) throw error;

              setGroupMembers(prev => prev.filter(m => m.id !== targetUserId));
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            } catch (err: any) {
              console.error("Remove member error:", err);
              Alert.alert("Error", "Could not remove member. Ensure your database policies are updated.");
            } finally {
              setIsLoadingMembers(false);
            }
          }
        }
      ]
    );
  };

  const subscribeToVotes = () => {
    return supabase
      .channel(`group-${decisionId}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'recommendations',
        filter: `decision_id=eq.${decisionId}`
      }, () => {
        fetchOptions(true); // Silent refresh on change
      })
      .subscribe();
  };

  const createOptions = async () => {
    const isNewSuggestion = !isCreator || options.length > 0;
    const contentToUse = isNewSuggestion ? newSuggestion : optionA;

    if (!isNewSuggestion && (!optionA || !optionB)) {
      Alert.alert("Error", "Please provide both Option A and Option B");
      return;
    }
    if (isNewSuggestion && !newSuggestion) return;
    if (timeRemaining === "EXPIRED") return;

    try {
      const payload = isNewSuggestion
        ? [{ content: newSuggestion, author_id: userId, decision_id: decisionId, status: 'active' }]
        : [{ content: optionA, author_id: userId, decision_id: decisionId, status: 'active' },
        { content: optionB, author_id: userId, decision_id: decisionId, status: 'active' }];

      const { error } = await supabase.from('recommendations').insert(payload);

      if (error) throw error;
      setOptionA(""); setOptionB(""); setNewSuggestion(""); setIsSuggesting(false);
      fetchOptions();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (err: any) {
      Alert.alert("Error", err.message);
    }
  };

  const handleVote = async (recId: string) => {
    let currentUserId = userId;

    // Fallback: If userId was somehow lost or not yet set, try to get it from session
    if (!currentUserId) {
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user) {
        setUserId(session.user.id);
        currentUserId = session.user.id;
      } else {
        Alert.alert("Authentication Needed", "You must be signed in to vote. Please log in and try again.");
        return;
      }
    }

    if (timeRemaining === "EXPIRED") {
      Alert.alert("Time Up", "This decision session has ended and voting is closed.");
      return;
    }

    try {
      // Impact feedback for better UX
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

      console.log('Casting vote for rec:', recId, 'user:', currentUserId);

      // Switching Logic: Clear any previous votes this user had for the current decision options
      // This ensures that when they vote for B, their vote for A is automatically removed.
      const recIds = options.map(o => o.id);

      // Step 1: Remove existing votes for this user on any of these options
      const { error: deleteError } = await supabase
        .from('user_votes')
        .delete()
        .eq('user_id', currentUserId)
        .in('recommendation_id', recIds);

      if (deleteError) {
        console.warn("Switch vote clearing failed:", deleteError);
        // Continue anyway, unique constraint will handle it if it's the same option
      }

      // Step 2: Insert the new vote
      const { error, data } = await supabase
        .from('user_votes')
        .insert({
          user_id: currentUserId,
          recommendation_id: recId,
          vote_type: 1
        });

      if (error) {
        // Log more info for debugging
        console.error('Supabase Vote Error Details:', {
          message: error.message,
          code: error.code,
          details: error.details,
          hint: error.hint
        });
        throw new Error(error.message);
      }

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await fetchOptions(true); // Manually refresh results immediately

    } catch (err: any) {
      console.error('Vote catch block error:', err.message);
      Alert.alert(
        "Vote Failed",
        `Error: ${err.message}. Ensure you have applied the latest SQL schema updates for RLS and triggers.`
      );
    }
  };

  const generateAiRecommendation = async () => {
    if (options.length === 0) return null;
    setIsGeneratingRec(true);
    try {
      const model = genAI.getGenerativeModel({ model: "gemini-3.1-flash-lite-preview" });
      const prompt = `
        Group Decision: ${initialQuestion}
        Group Name: ${groupName}
        Constraints:
        - Budget: ${budget || 'Not specified'}
        - Time Available: ${timeAvailable || 'Not specified'}
        
        Group Member Preferences:
        ${memberPrefs.length > 0 ? memberPrefs.map((p, i) => `Member ${i + 1}: ${JSON.stringify(p)}`).join('\n') : "No specific individual preferences set."}

        Options and Votes:
        ${options.map(o => `${o.content}: ${o.upvotes_count} votes`).join('\n')}

        Task:
        Analyze the votes, group constraints (budget/time), and member preferences. 
        Provide a final group recommendation that optimizes for everyone's happiness.
        Highlight how the suggestion fits the budget and time constraint. 2-3 sentences.
        refrain from using "* *" in your response.
      `;

      const result = await model.generateContent(prompt);
      const textResponse = result.response.text();
      setAiRecommendation(textResponse);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

      // Successfully generated AI recommendation after expiration? Save it to history automatically.
      if (options.length > 0) {
        saveGroupDecisionToHistory(options[0].content, textResponse);
      }
      return textResponse;
    } catch (err) {
      console.error(err);
      Alert.alert("AI Error", "Failed to generate recommendation.");
      return null;
    } finally {
      setIsGeneratingRec(false);
    }
  };

  const letAiDecide = async () => {
    if (options.length === 0) return;
    setIsGeneratingRec(true);
    try {
      const model = genAI.getGenerativeModel({ 
        model: "gemini-3.1-flash-lite-preview",
        generationConfig: { responseMimeType: "application/json" }
      });
      const prompt = `
        Group Decision: ${initialQuestion}
        Group Name: ${groupName}
        Constraints:
        - Budget: ${budget || 'Not specified'}
        - Time Available: ${timeAvailable || 'Not specified'}
        
        Group Member Preferences:
        ${memberPrefs.length > 0 ? memberPrefs.map((p, i) => `Member ${i + 1}: ${JSON.stringify(p)}`).join('\n') : "No specific individual preferences set."}

        Options and Votes:
        ${options.map(o => `ID: ${o.id} | Content: ${o.content} | Votes: ${o.upvotes_count || 0}`).join('\n')}

        Task:
        You must act as the final decision maker for this group.
        Choose exactly ONE of the available options as the clear winner based on the constraints.
        Return ONLY a JSON object with this exact structure:
        {
          "winner_id": "<the exact ID of the option you chose>",
          "reason": "<2-3 sentences explaining why it is the best fit. Explicitly state the chosen option at the start. Refrain from using * * formatting>"
        }
      `;

      const result = await model.generateContent(prompt);
      const output = JSON.parse(result.response.text());

      const chosenOption = options.find(o => o.id === output.winner_id) || options[0];
      
      setAiRecommendation(output.reason);

      if (!hasFinalized.current) {
        hasFinalized.current = true;
        
        Alert.alert(
          "🤖 AI Has Decided!",
          `The AI chose: "${chosenOption.content}"\n\nReason: ${output.reason}`,
          [{ text: "View Results", style: "default" }]
        );

        saveGroupDecisionToHistory(chosenOption.content, output.reason);
        await notifyGroupOfWinner(chosenOption.content, output.reason);
      }
    } catch (err) {
      console.error("AI Decision Error:", err);
      Alert.alert("AI Error", "Failed to reach an AI decision.");
    } finally {
      setIsGeneratingRec(false);
    }
  };

  const retryAiRecommendation = async () => {
    if (options.length === 0) return;
    setIsGeneratingRec(true);
    try {
      const model = genAI.getGenerativeModel({ model: "gemini-3.1-flash-lite-preview" });
      const prompt = `
        Group Decision: ${initialQuestion}
        Group Name: ${groupName}
        Constraints:
        - Budget: ${budget || 'Not specified'}
        - Time Available: ${timeAvailable || 'Not specified'}
        
        Group Member Preferences:
        ${memberPrefs.length > 0 ? memberPrefs.map((p, i) => `Member ${i + 1}: ${JSON.stringify(p)}`).join('\n') : "No specific individual preferences set."}

        Options and Votes:
        ${options.map(o => `${o.content}: ${o.upvotes_count} votes`).join('\n')}

        Task:
        Provide a completely DIFFERENT perspective or an alternative recommendation from your previous answer.
        Focus on proposing a new compromise or highlighting a different aspect of the options.
        Provide 2-3 sentences. Do not use * * formatting.
      `;

      const result = await model.generateContent(prompt);
      const textResponse = result.response.text();
      setAiRecommendation(textResponse);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

      if (decisionStatus === 'completed') {
        const { error } = await supabase
          .from('decisions')
          .update({ ai_recommendation: textResponse })
          .eq('id', decisionId);
        if (error) console.error("Failed to update AI recommendation in DB:", error);
      }

    } catch (err) {
      console.error(err);
      Alert.alert("AI Error", "Failed to generate a new recommendation.");
    } finally {
      setIsGeneratingRec(false);
    }
  };

  const handleInviteMember = async () => {
    const email = inviteEmail.trim().toLowerCase();
    if (!email) {
      Alert.alert("Missing Email", "Please enter an email address.");
      return;
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      Alert.alert("Invalid Email", "Please enter a valid email address.");
      return;
    }

    setIsInviting(true);
    try {
      // 1. Look up recipient in profiles table
      const { data: profileData, error: profileError } = await supabase
        .from('profiles')
        .select('id, full_name, email')
        .eq('email', email)
        .maybeSingle();

      if (profileError) throw profileError;

      if (!profileData) {
        Alert.alert(
          "User Not Found",
          `No account found for "${email}". Make sure they have signed up to LifeAssist AI.`
        );
        return;
      }

      // 2. Check if already a member
      const { data: existingMember } = await supabase
        .from('group_members')
        .select('id')
        .eq('decision_id', decisionId)
        .eq('user_id', profileData.id)
        .maybeSingle();

      if (existingMember) {
        Alert.alert("Already a Member", `${profileData.full_name || email} is already in this session.`);
        return;
      }

      // 3. Send group_invite notification
      const { error: notifError } = await supabase
        .from('notifications')
        .insert({
          user_id: profileData.id,
          title: '🗳️ Group Invite',
          message: `You've been invited to join "${groupName || 'a voting session'}"! Tap Accept to cast your vote.`,
          type: 'group_invite',
          related_id: decisionId,
          is_read: false,
        });

      if (notifError) throw notifError;

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setInviteEmail("");
      setShowInviteModal(false);
      Alert.alert(
        "Invite Sent! ✉️",
        `${profileData.full_name || email} will receive a notification to join this voting session.`
      );
    } catch (err: any) {
      console.error('Invite error:', err);
      Alert.alert("Error", err.message || "Failed to send invite.");
    } finally {
      setIsInviting(false);
    }
  };

  const cancelSession = async () => {
    Alert.alert(
      '⚠️ Cancel Session',
      'Are you sure you want to cancel this voting session? All members will be notified.',
      [
        { text: 'Keep Session', style: 'cancel' },
        {
          text: 'Cancel Session',
          style: 'destructive',
          onPress: async () => {
            try {
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);

              const { error: updateError } = await supabase
                .from('decisions')
                .update({ status: 'cancelled' })
                .eq('id', decisionId);

              if (updateError) {
                console.error('Cancel session update error:', updateError);
                Alert.alert(
                  'Permission Error',
                  `Could not cancel session: ${updateError.message}.\n\nMake sure the UPDATE RLS policy is applied on the decisions table in Supabase.`
                );
                return;
              }

              const { data: members } = await supabase
                .from('group_members')
                .select('user_id')
                .eq('decision_id', decisionId);

              if (members && members.length > 0) {
                const cancelNotifs = members.map(m => ({
                  user_id: m.user_id,
                  title: '❌ Session Cancelled',
                  message: `The voting session "${groupName || 'Group Decision'}" has been cancelled by the host.`,
                  type: 'session_cancelled',
                  related_id: decisionId,
                  is_read: false,
                }));
                await supabase.from('notifications').insert(cancelNotifs);
              }

              setDecisionStatus('cancelled');
              router.replace('/group_lobby' as any);
            } catch (err: any) {
              Alert.alert('Error', err.message || 'Failed to cancel session.');
            }
          },
        },
      ]
    );
  };

  const leaveSession = async () => {
    let currentUserId = userId;
    if (!currentUserId) {
      const { data: { session } } = await supabase.auth.getSession();
      currentUserId = session?.user?.id || null;
    }

    if (!currentUserId) {
      Alert.alert("Authentication Error", "User ID not found. Please log in again.");
      return;
    }

    const title = isCreator ? 'Abandon Session' : 'Leave Session';
    const message = isCreator 
      ? 'You are the host. If you leave, this session will still be active for other members but will be removed from your list. Continue?' 
      : 'Are you sure you want to leave this voting session?';

    Alert.alert(
      `🚪 ${title}`,
      message,
      [
        { text: 'Stay', style: 'cancel' },
        {
          text: 'Leave',
          style: 'destructive',
          onPress: async () => {
            try {
              setIsRefreshing(true); // Show loading
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

              console.log(`User ${currentUserId} leaving decision ${decisionId}`);

              // 1. Clear user's votes for this decision so counts are updated correctly
              if (options.length > 0) {
                const recIds = options.map(o => o.id);
                const { error: voteError } = await supabase
                  .from('user_votes')
                  .delete()
                  .eq('user_id', currentUserId)
                  .in('recommendation_id', recIds);
                
                if (voteError) console.warn("Failed to clear votes on leave:", voteError);
              }

              // 2. Remove from group members
              const { data, error } = await supabase
                .from('group_members')
                .delete()
                .match({ decision_id: decisionId, user_id: currentUserId })
                .select();

              if (error) {
                console.error("Delete membership error:", error);
                throw error;
              }

              // If no rows were deleted, it might be an RLS issue
              if (!data || data.length === 0) {
                 console.warn("No membership row deleted. Check RLS policies.");
              }

              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
              router.replace('/group_lobby');
            } catch (err: any) {
              console.error("Leave session failed:", err);
              Alert.alert(
                'Leave Failed', 
                'We couldn\'t remove you from this session. If you are the host, you might need special permissions to leave. Error: ' + (err.message || 'Unknown')
              );
            } finally {
              setIsRefreshing(false);
            }
          },
        },
      ]
    );
  };

  return (
    <View style={[styles.safeArea, { paddingTop: insets.top }]}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.header}>
          {/* Row 1: Back + Title + Cancel */}
          <View style={styles.headerRow}>
            <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
              <Feather name="chevron-left" size={22} color="#3B82F6" />
            </TouchableOpacity>

            <View style={{ flex: 1 }}>
              <Text style={styles.groupName} numberOfLines={1}>{groupName}</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={styles.codeText}>Code: <Text style={{ fontWeight: '900' }}>{code}</Text></Text>
                {isRefreshing && (
                  <ActivityIndicator size="small" color="#3B82F6" style={{ marginLeft: 6 }} />
                )}
              </View>
            </View>

            {isCreator && decisionStatus === 'active' && (
              <TouchableOpacity onPress={cancelSession} style={styles.cancelButton}>
                <Ionicons name="close-circle" size={22} color="#EF4444" />
              </TouchableOpacity>
            )}

            {decisionStatus === 'active' && (
              <TouchableOpacity onPress={leaveSession} style={styles.leaveButton}>
                <Ionicons name="exit-outline" size={22} color="#EF4444" />
              </TouchableOpacity>
            )}
          </View>

          {/* Row 2: Timer + Action Buttons */}
          <View style={styles.headerActionsRow}>
            {timeRemaining ? (
              <View style={[styles.timerBadge, timeRemaining === "EXPIRED" && styles.timerBadgeExpired]}>
                <Text style={styles.timerText}>⏱ {timeRemaining}</Text>
              </View>
            ) : <View />}

            <View style={styles.actionPill}>
              <TouchableOpacity
                onPress={() => { setShowMembersModal(true); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); }}
                style={styles.pillBtn}
              >
                <Ionicons name="people-outline" size={18} color="#3B82F6" />
              </TouchableOpacity>

              <View style={styles.pillDivider} />

              <TouchableOpacity
                onPress={() => { setShowInviteModal(true); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); }}
                style={styles.pillBtn}
              >
                <Ionicons name="person-add-outline" size={18} color="#3B82F6" />
              </TouchableOpacity>

              <View style={styles.pillDivider} />

              <TouchableOpacity
                onPress={() => setShowChat(!showChat)}
                style={[styles.pillBtn, showChat && { backgroundColor: '#3B82F6', borderRadius: 8 }]}
              >
                <View style={{ position: 'relative' }}>
                  <MaterialCommunityIcons name={showChat ? "chat" : "chat-outline"} size={18} color={showChat ? "#FFF" : "#3B82F6"} />
                  {unreadChatCount > 0 && !showChat && (
                    <View style={styles.chatBadge}>
                      <Text style={styles.chatBadgeText}>{unreadChatCount > 99 ? '99+' : unreadChatCount}</Text>
                    </View>
                  )}
                </View>
              </TouchableOpacity>

              <View style={styles.pillDivider} />

              <TouchableOpacity
                onPress={() => { fetchOptions(true); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }}
                style={styles.pillBtn}
              >
                <MaterialCommunityIcons name="refresh" size={18} color="#3B82F6" />
              </TouchableOpacity>
            </View>
          </View>
        </View>

        {/* === Invite Member Modal === */}
        <Modal
          visible={showInviteModal}
          animationType="fade"
          transparent
          onRequestClose={() => { setShowInviteModal(false); setInviteEmail(""); }}
        >
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            style={styles.modalOverlay}
          >
            <TouchableOpacity
              style={styles.modalBackdrop}
              activeOpacity={1}
              onPress={() => { setShowInviteModal(false); setInviteEmail(""); }}
            />
            <Animated.View entering={FadeInUp.duration(250)} style={styles.inviteSheet}>
              {/* Sheet Handle */}
              <View style={styles.sheetHandle} />

              {/* Header */}
              <View style={styles.inviteHeader}>
                <View style={styles.inviteIconBox}>
                  <Ionicons name="person-add" size={28} color="#3B82F6" />
                </View>
                <View style={{ flex: 1, marginLeft: 16 }}>
                  <Text style={styles.inviteTitle}>Invite a Member</Text>
                  <Text style={styles.inviteSubtitle}>They'll get a notification to join this vote</Text>
                </View>
                <TouchableOpacity
                  onPress={() => { setShowInviteModal(false); setInviteEmail(""); }}
                  style={styles.closeIconBtn}
                >
                  <Ionicons name="close" size={22} color="#94A3B8" />
                </TouchableOpacity>
              </View>

              {/* Session Info Badge */}
              <View style={styles.sessionBadge}>
                <MaterialCommunityIcons name="vote" size={16} color="#7C3AED" />
                <Text style={styles.sessionBadgeText} numberOfLines={1}>
                  {groupName || 'Voting Session'}
                </Text>
              </View>

              {/* Email Input */}
              <Text style={styles.inviteLabel}>Email Address</Text>
              <View style={styles.emailInputWrapper}>
                <Ionicons name="mail-outline" size={20} color="#94A3B8" style={{ marginRight: 10 }} />
                <TextInput
                  style={styles.emailInput}
                  placeholder="friend@example.com"
                  placeholderTextColor="#CBD5E1"
                  value={inviteEmail}
                  onChangeText={setInviteEmail}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoFocus
                />
                {inviteEmail.length > 0 && (
                  <TouchableOpacity onPress={() => setInviteEmail("")}>
                    <Ionicons name="close-circle" size={18} color="#CBD5E1" />
                  </TouchableOpacity>
                )}
              </View>

              <Text style={styles.inviteHint}>
                The person must have a LifeAssist AI account. They'll be taken straight into the vote.
              </Text>

              {/* Send Button */}
              <TouchableOpacity
                style={[styles.sendInviteBtn, isInviting && { opacity: 0.7 }]}
                onPress={handleInviteMember}
                disabled={isInviting}
                activeOpacity={0.85}
              >
                {isInviting ? (
                  <ActivityIndicator color="#FFF" />
                ) : (
                  <>
                    <Ionicons name="send" size={18} color="#FFF" style={{ marginRight: 8 }} />
                    <Text style={styles.sendInviteBtnText}>Send Invite</Text>
                  </>
                )}
              </TouchableOpacity>
            </Animated.View>
          </KeyboardAvoidingView>
        </Modal>

        {/* === Members List Modal === */}
        <Modal
          visible={showMembersModal}
          animationType="fade"
          transparent
          onRequestClose={() => setShowMembersModal(false)}
        >
          <View style={styles.modalOverlay}>
            <TouchableOpacity 
              style={styles.modalBackdrop} 
              activeOpacity={1} 
              onPress={() => setShowMembersModal(false)} 
            />
            <Animated.View entering={FadeInUp.duration(250)} style={[styles.inviteSheet, { maxHeight: '80%' }]}>
              <View style={styles.sheetHandle} />
              
              <View style={styles.inviteHeader}>
                <View style={styles.inviteIconBox}>
                  <Ionicons name="people" size={28} color="#3B82F6" />
                </View>
                <View style={{ flex: 1, marginLeft: 16 }}>
                  <Text style={styles.inviteTitle}>Group Members</Text>
                  <Text style={styles.inviteSubtitle}>{groupMembers.length} Person(s) in Session</Text>
                </View>
                <TouchableOpacity
                  onPress={() => setShowMembersModal(false)}
                  style={styles.closeIconBtn}
                >
                  <Ionicons name="close" size={22} color="#94A3B8" />
                </TouchableOpacity>
              </View>

              {isLoadingMembers ? (
                <View style={{ padding: 40, alignItems: 'center' }}>
                  <ActivityIndicator color="#3B82F6" size="large" />
                </View>
              ) : (
                <ScrollView contentContainerStyle={{ paddingBottom: 20 }}>
                  {groupMembers.map(member => (
                    <View key={member.id} style={styles.memberListItem}>
                      <View style={styles.avatarPlaceholder}>
                        <Text style={styles.avatarText}>
                          {(member.full_name || member.email || '?').charAt(0).toUpperCase()}
                        </Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.memberName}>{member.full_name || 'Anonymous'}</Text>
                        <Text style={styles.memberEmail}>{member.email}</Text>
                      </View>
                      {member.id === userId ? (
                        <View style={styles.youBadge}>
                          <Text style={styles.youBadgeText}>You</Text>
                        </View>
                      ) : isCreator && (
                        <TouchableOpacity style={styles.removeMemberBtn} onPress={() => removeGroupMember(member.id, member.full_name || member.email)}>
                          <Text style={styles.removeMemberBtnText}>Remove</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  ))}
                </ScrollView>
              )}
            </Animated.View>
          </View>
        </Modal>

        {/* === Debate Chat Modal === */}
        <Modal
          visible={showChat}
          animationType="slide"
          presentationStyle="pageSheet"
          onRequestClose={() => setShowChat(false)}
        >
          <View style={{ flex: 1, backgroundColor: '#F0F9FF', paddingTop: insets.top }}>
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', padding: 16 }}>
              <TouchableOpacity onPress={() => setShowChat(false)} style={styles.closeChat}>
                <Ionicons name="close" size={28} color="#64748B" />
              </TouchableOpacity>
            </View>
            <DebateChat decisionId={decisionId} userId={userId || ''} />
          </View>
        </Modal>

        <View style={styles.questionCard}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <Text style={styles.questionLabel}>Active Debate:</Text>
            {(budget || timeAvailable) && (
              <View style={styles.constraintRow}>
                {budget && <View style={styles.miniBadge}><Text style={styles.miniBadgeText}>₱{budget}</Text></View>}
                {timeAvailable && <View style={styles.miniBadge}><Text style={styles.miniBadgeText}>{timeAvailable}</Text></View>}
              </View>
            )}
          </View>
          <Text style={styles.questionText}>{initialQuestion}</Text>
        </View>

        {options.length === 0 && isCreator && (
          <Animated.View entering={FadeInDown} style={styles.configCard}>
            <Text style={styles.sectionTitle}>Set the Stage</Text>
            <Text style={styles.sectionDesc}>Define the two choices for your group to vote on.</Text>

            <View style={styles.optionInputGroup}>
              <View style={[styles.optionIndicator, { backgroundColor: '#FCA311' }]}>
                <Text style={styles.optionLetter}>A</Text>
              </View>
              <TextInput
                style={styles.optionInput}
                placeholder="Option A description..."
                placeholderTextColor="#94A3B8"
                value={optionA}
                onChangeText={setOptionA}
              />
            </View>

            <View style={styles.optionInputGroup}>
              <View style={[styles.optionIndicator, { backgroundColor: '#3B82F6' }]}>
                <Text style={styles.optionLetter}>B</Text>
              </View>
              <TextInput
                style={styles.optionInput}
                placeholder="Option B description..."
                placeholderTextColor="#94A3B8"
                value={optionB}
                onChangeText={setOptionB}
              />
            </View>

            <TouchableOpacity style={styles.createButton} onPress={createOptions}>
              <Text style={styles.createButtonText}>Start Voting Session</Text>
            </TouchableOpacity>
          </Animated.View>
        )}

        {options.length === 0 && !isCreator && (
          <View style={styles.waitingCard}>
            <ActivityIndicator color="#3B82F6" />
            <Text style={styles.waitingText}>Waiting for the host to set the options...</Text>
          </View>
        )}

        {options.length > 0 && (
          <>
            <View style={styles.votingContainer}>
              <Text style={styles.resultsTitle}>Cast Your Vote</Text>
              <Text style={styles.resultsDesc}>Tap an option to support it. Results update live!</Text>

              {options.map((option, idx) => {
                const totalVotes = options.reduce((sum, o) => sum + (o.upvotes_count || 0), 0);
                const percentage = totalVotes === 0 ? 0 : Math.round(((option.upvotes_count || 0) / totalVotes) * 100);

                return (
                  <TouchableOpacity
                    key={option.id}
                    style={styles.voteItem}
                    onPress={() => handleVote(option.id)}
                  >
                    <View style={styles.voteItemHeader}>
                      <Text style={styles.voteItemContent}>{option.content}</Text>
                      <Text style={styles.voteItemCount}>{option.upvotes_count || 0} votes</Text>
                    </View>
                    <View style={styles.progressBg}>
                      <Animated.View
                        style={[
                          styles.progressFill,
                          { width: `${percentage}%`, backgroundColor: idx === 0 ? '#FCA311' : '#3B82F6' }
                        ]}
                      />
                    </View>
                    <Text style={styles.percentageText}>{percentage}%</Text>
                  </TouchableOpacity>
                );
              })}

              {options.length > 0 && !isSuggesting && timeRemaining !== "EXPIRED" && (
                <TouchableOpacity style={styles.suggestToggle} onPress={() => setIsSuggesting(true)}>
                  <Text style={styles.suggestToggleText}>+ Suggest Another Option</Text>
                </TouchableOpacity>
              )}

              {isSuggesting && (
                <Animated.View entering={FadeInDown} style={styles.suggestCard}>
                  <TextInput
                    style={styles.optionInput}
                    placeholder="Enter a new suggestion..."
                    placeholderTextColor="#94A3B8"
                    value={newSuggestion}
                    onChangeText={setNewSuggestion}
                    autoFocus
                  />
                  <View style={styles.suggestActions}>
                    <TouchableOpacity style={styles.cancelLink} onPress={() => setIsSuggesting(false)}>
                      <Text style={styles.cancelLinkText}>Cancel</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.suggestButton} onPress={createOptions}>
                      <Text style={styles.suggestButtonText}>Post to Group</Text>
                    </TouchableOpacity>
                  </View>
                </Animated.View>
              )}
            </View>

            {isCreator && !aiRecommendation && (
              <TouchableOpacity
                style={styles.aiButton}
                onPress={letAiDecide}
                disabled={isGeneratingRec}
              >
                {isGeneratingRec ? (
                  <ActivityIndicator color="#FFF" />
                ) : (
                  <>
                    <Ionicons name="sparkles" size={18} color="#FFF" />
                    <Text style={styles.aiButtonText}>Let AI Decide Winner</Text>
                  </>
                )}
              </TouchableOpacity>
            )}

            {aiRecommendation && (
              <Animated.View entering={FadeInDown} style={styles.recCard}>
                <View style={[styles.recHeader, { justifyContent: 'space-between', width: '100%' }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Ionicons name="star" size={20} color="#FCA311" />
                    <Text style={styles.recHeaderTitle}>AI Group Insight</Text>
                  </View>
                  
                  {isCreator && (
                    <TouchableOpacity 
                      onPress={retryAiRecommendation} 
                      disabled={isGeneratingRec}
                      style={{ paddingHorizontal: 10, paddingVertical: 6, backgroundColor: '#FEF3C7', borderRadius: 8, flexDirection: 'row', alignItems: 'center', gap: 6 }}
                    >
                      <Ionicons name="refresh" size={14} color="#D97706" />
                      <Text style={{ fontSize: 12, fontWeight: 'bold', color: '#D97706' }}>Try Again</Text>
                    </TouchableOpacity>
                  )}
                </View>

                {isGeneratingRec ? (
                  <View style={{ paddingVertical: 20, alignItems: 'center' }}>
                    <ActivityIndicator color="#FCA311" />
                    <Text style={{ marginTop: 8, color: '#D97706', fontSize: 13 }}>Thinking of a different response...</Text>
                  </View>
                ) : (
                  <Text style={styles.recBody}>{aiRecommendation}</Text>
                )}

                {hasSavedToHistory ? (
                  <View style={styles.savedStatusContainer}>
                    <Ionicons name="checkmark-circle" size={16} color="#10B981" />
                    <Text style={styles.savedStatusText}>Recorded in History</Text>
                  </View>
                ) : (
                  <TouchableOpacity style={styles.finishButton} onPress={() => router.push('/history')}>
                    <Text style={styles.finishButtonText}>View Decision History</Text>
                  </TouchableOpacity>
                )}
              </Animated.View>
            )}
          </>
        )}
      </ScrollView>
      <BottomNav />
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#F0F9FF' },
  scrollContent: { padding: 20, paddingBottom: 120 },
  header: { marginBottom: 16, paddingTop: 10, paddingHorizontal: 0 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 10 },
  headerActionsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  backButton: { padding: 8, backgroundColor: '#EFF6FF', borderRadius: 12 },
  actionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#EFF6FF',
    borderRadius: 14,
    paddingHorizontal: 4,
    paddingVertical: 4,
  },
  pillBtn: { padding: 8 },
  pillDivider: { width: 1, height: 18, backgroundColor: '#BFDBFE' },
  timerBadge: { paddingHorizontal: 10, paddingVertical: 5, backgroundColor: '#FEF3C7', borderRadius: 10, borderWidth: 1, borderColor: '#F59E0B' },
  timerBadgeExpired: { backgroundColor: '#FEE2E2', borderColor: '#EF4444' },
  timerText: { fontSize: 11, fontWeight: 'bold', color: '#B45309' },
  groupName: { fontSize: 17, fontWeight: 'bold', color: '#1E293B' },
  codeText: { fontSize: 12, color: '#3B82F6', marginTop: 1 },
  refreshButton: { padding: 10, backgroundColor: '#EFF6FF', borderRadius: 12 },
  cancelButton: { padding: 8, backgroundColor: '#FEF2F2', borderRadius: 12 },
  leaveButton: { padding: 8, backgroundColor: '#FEF2F2', borderRadius: 12 },
  closeChat: { padding: 8, backgroundColor: '#FFF', borderRadius: 20, shadowColor: '#000', shadowOpacity: 0.1, shadowRadius: 5, elevation: 2 },
  // Invite Modal
  modalOverlay: { flex: 1, justifyContent: 'flex-end' },
  modalBackdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(15,23,42,0.5)' },
  inviteSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    padding: 28,
    paddingBottom: Platform.OS === 'ios' ? 44 : 32,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.12,
    shadowRadius: 20,
    elevation: 20,
  },
  sheetHandle: { width: 44, height: 5, backgroundColor: '#E2E8F0', borderRadius: 3, alignSelf: 'center', marginBottom: 24 },
  inviteHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 20 },
  inviteIconBox: { width: 56, height: 56, borderRadius: 18, backgroundColor: '#EFF6FF', justifyContent: 'center', alignItems: 'center' },
  inviteTitle: { fontSize: 20, fontWeight: '800', color: '#1E293B' },
  inviteSubtitle: { fontSize: 13, color: '#64748B', marginTop: 2 },
  closeIconBtn: { padding: 6, backgroundColor: '#F1F5F9', borderRadius: 12 },
  sessionBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F5F3FF',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    marginBottom: 24,
    borderWidth: 1,
    borderColor: '#DDD6FE',
    gap: 8,
  },
  sessionBadgeText: { fontSize: 13, fontWeight: '700', color: '#7C3AED', flex: 1 },
  inviteLabel: { fontSize: 13, fontWeight: '700', color: '#475569', marginBottom: 10, textTransform: 'uppercase', letterSpacing: 0.5 },
  emailInputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: 18,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    marginBottom: 12,
  },
  emailInput: { flex: 1, fontSize: 16, color: '#1E293B', fontWeight: '500' },
  inviteHint: { fontSize: 12, color: '#94A3B8', lineHeight: 18, marginBottom: 24 },
  memberListItem: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#F1F5F9' },
  avatarPlaceholder: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#EFF6FF', justifyContent: 'center', alignItems: 'center', marginRight: 14, borderWidth: 1, borderColor: '#BFDBFE' },
  avatarText: { color: '#3B82F6', fontWeight: 'bold', fontSize: 18 },
  memberName: { fontSize: 16, fontWeight: '700', color: '#1E293B' },
  memberEmail: { fontSize: 13, color: '#64748B', marginTop: 2 },
  youBadge: { backgroundColor: '#DCFCE7', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10 },
  youBadgeText: { fontSize: 11, fontWeight: '800', color: '#166534' },
  removeMemberBtn: { backgroundColor: '#FEE2E2', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10 },
  removeMemberBtnText: { color: '#DC2626', fontSize: 12, fontWeight: '700' },
  sendInviteBtn: {
    backgroundColor: '#3B82F6',
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 18,
    borderRadius: 20,
    shadowColor: '#3B82F6',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 12,
    elevation: 8,
  },
  sendInviteBtnText: { color: '#FFF', fontSize: 17, fontWeight: '800' },
  questionCard: { backgroundColor: '#FFF', borderRadius: 24, padding: 24, marginBottom: 24, shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 15, elevation: 3 },
  questionLabel: { color: '#64748B', fontSize: 12, fontWeight: '800', textTransform: 'uppercase', marginBottom: 8 },
  questionText: { fontSize: 18, color: '#1E293B', fontWeight: 'bold' },
  configCard: { backgroundColor: '#FFF', borderRadius: 24, padding: 24, borderWidth: 1, borderColor: '#E2E8F0' },
  sectionTitle: { fontSize: 20, fontWeight: 'bold', color: '#1E293B', marginBottom: 4 },
  sectionDesc: { fontSize: 13, color: '#64748B', marginBottom: 24 },
  optionInputGroup: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
  optionIndicator: { width: 32, height: 32, borderRadius: 16, justifyContent: 'center', alignItems: 'center' },
  optionLetter: { color: '#FFF', fontWeight: 'bold' },
  optionInput: { flex: 1, backgroundColor: '#F8FAFC', padding: 12, borderRadius: 12, borderWidth: 1, borderColor: '#E2E8F0' },
  createButton: { backgroundColor: '#1E293B', padding: 18, borderRadius: 16, alignItems: 'center', marginTop: 12 },
  createButtonText: { color: '#FFF', fontWeight: 'bold' },
  waitingCard: { alignItems: 'center', marginTop: 60 },
  waitingText: { color: '#64748B', marginTop: 16, textAlign: 'center' },
  votingContainer: { marginBottom: 32 },
  resultsTitle: { fontSize: 24, fontWeight: '900', color: '#1E293B' },
  resultsDesc: { fontSize: 14, color: '#64748B', marginBottom: 24 },
  voteItem: { backgroundColor: '#FFF', padding: 20, borderRadius: 24, marginBottom: 16, shadowColor: '#000', shadowOpacity: 0.03, shadowRadius: 10, elevation: 2 },
  voteItemHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 },
  voteItemContent: { fontSize: 16, fontWeight: '600', color: '#1E293B', flex: 1 },
  voteItemCount: { fontSize: 12, color: '#64748B' },
  progressBg: { height: 8, backgroundColor: '#F1F5F9', borderRadius: 4, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 4 },
  percentageText: { textAlign: 'right', fontSize: 12, fontWeight: '800', color: '#1E293B', marginTop: 4 },
  aiButton: { backgroundColor: '#3B82F6', flexDirection: 'row', padding: 20, borderRadius: 20, justifyContent: 'center', alignItems: 'center', gap: 10 },
  aiButtonText: { color: '#FFF', fontWeight: 'bold', fontSize: 16 },
  recCard: { backgroundColor: '#FFF', borderRadius: 24, padding: 24, marginTop: 24, borderWidth: 1, borderColor: '#FCA311' },
  recHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 16 },
  recHeaderTitle: { fontSize: 18, fontWeight: 'bold', color: '#1E293B' },
  recBody: { fontSize: 15, lineHeight: 24, color: '#475569' },
  finishButton: { marginTop: 20, padding: 16, alignItems: 'center' },
  finishButtonText: { color: '#3B82F6', fontWeight: 'bold' },
  savedStatusContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 20,
    backgroundColor: '#F0FDF4',
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#D1FAE5',
    gap: 6,
  },
  savedStatusText: {
    color: '#065F46',
    fontWeight: '700',
    fontSize: 14,
  },
  suggestToggle: { padding: 16, alignItems: 'center', backgroundColor: '#F8FAFC', borderRadius: 16, borderStyle: 'dashed', borderWidth: 1, borderColor: '#CBD5E1', marginTop: 8 },
  suggestToggleText: { color: '#64748B', fontWeight: '600', fontSize: 14 },
  suggestCard: { backgroundColor: '#FFF', padding: 16, borderRadius: 24, marginTop: 12, borderWidth: 1, borderColor: '#E2E8F0' },
  suggestActions: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 16, marginTop: 12 },
  cancelLink: { paddingHorizontal: 12 },
  cancelLinkText: { color: '#64748B', fontWeight: '500' },
  suggestButton: { backgroundColor: '#1E293B', paddingHorizontal: 16, paddingVertical: 10, borderRadius: 12 },
  suggestButtonText: { color: '#FFF', fontWeight: 'bold', fontSize: 12 },
  constraintRow: { flexDirection: 'row', gap: 6 },
  miniBadge: { backgroundColor: '#F1F5F9', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
  miniBadgeText: { fontSize: 10, color: '#475569', fontWeight: 'bold' },
  chatBadge: { position: 'absolute', top: -6, right: -6, backgroundColor: '#EF4444', borderRadius: 10, paddingHorizontal: 4, paddingVertical: 2, minWidth: 16, alignItems: 'center', justifyContent: 'center' },
  chatBadgeText: { color: '#FFF', fontSize: 9, fontWeight: 'bold' },
});
