import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Alert,
  TextInput,
  Platform,
  Modal,
  Dimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Feather, Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import Animated, { FadeInDown, FadeInUp, FadeIn, Layout } from 'react-native-reanimated';
import { supabase } from '../supabase';
import * as Haptics from 'expo-haptics';
import BottomNav from '../components/BottomNav';
import { GoogleGenerativeAI } from '@google/generative-ai';

const API_KEY = process.env.EXPO_PUBLIC_GEMINI_API_KEY || '';
const genAI = new GoogleGenerativeAI(API_KEY);

type FeedbackType = 'worked' | 'sort_of' | 'didnt_work';

interface HistoryItem {
  id: string;
  question: string;
  recommendation: string;
  date: string;
  mood?: string;
  mode: string;
  rationale?: string;
  action_step?: string;
  feedback?: FeedbackType;
  feedback_note?: string;
}

const FEEDBACK_OPTIONS: { type: FeedbackType; emoji: string; label: string; color: string; bg: string; border: string }[] = [
  { type: 'worked',     emoji: '🎯', label: 'Worked!',    color: '#059669', bg: '#ECFDF5', border: '#6EE7B7' },
  { type: 'sort_of',   emoji: '🤔', label: 'Sort of',   color: '#D97706', bg: '#FFFBEB', border: '#FCD34D' },
  { type: 'didnt_work',emoji: '😕', label: "Didn't work", color: '#DC2626', bg: '#FEF2F2', border: '#FCA5A5' },
];

export default function HistoryScreen() {
  const router = useRouter();
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [filter, setFilter] = useState("");
  const [selectedItem, setSelectedItem] = useState<HistoryItem | null>(null);
  const [feedbackNote, setFeedbackNote] = useState('');
  const [isSavingFeedback, setIsSavingFeedback] = useState(false);
  const [isGeneratingInsight, setIsGeneratingInsight] = useState(false);
  const [learnedInsight, setLearnedInsight] = useState<string | null>(null);

  useEffect(() => {
    fetchHistory();
    fetchLearnedInsight();
  }, []);

  const fetchHistory = async () => {
    try {
      setIsLoading(true);
      const { data: { user } } = await supabase.auth.getUser();
      
      if (!user) {
        setIsLoading(false);
        return;
      }

      const { data, error } = await supabase
        .from('decision_history')
        .select('*')
        .eq('user_id', user.id)
        .order('date', { ascending: false });

      if (error) throw error;
      setHistory(data || []);
    } catch (error: any) {
      console.error('Fetch history error:', error.message);
      Alert.alert('Error', 'Failed to load decision history.');
    } finally {
      setIsLoading(false);
    }
  };

  const fetchLearnedInsight = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data } = await supabase
        .from('learned_insights')
        .select('insight_summary')
        .eq('user_id', user.id)
        .single();
      if (data?.insight_summary) setLearnedInsight(data.insight_summary);
    } catch (_) {}
  };

  const saveFeedback = async (item: HistoryItem, feedbackType: FeedbackType) => {
    setIsSavingFeedback(true);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      // 1. Save feedback to decision_history
      const { error } = await supabase
        .from('decision_history')
        .update({
          feedback: feedbackType,
          feedback_note: feedbackNote.trim() || null,
          feedback_at: new Date().toISOString(),
        })
        .eq('id', item.id);

      if (error) throw error;

      // Update local state immediately
      setHistory(prev => prev.map(h =>
        h.id === item.id ? { ...h, feedback: feedbackType, feedback_note: feedbackNote.trim() || undefined } : h
      ));
      setSelectedItem(prev => prev ? { ...prev, feedback: feedbackType, feedback_note: feedbackNote.trim() || undefined } : prev);
      setFeedbackNote('');

      // 2. Regenerate Gemini insight in the background
      regenerateInsight(user.id);
    } catch (err: any) {
      Alert.alert('Error', 'Failed to save feedback.');
    } finally {
      setIsSavingFeedback(false);
    }
  };

  const regenerateInsight = async (userId: string) => {
    setIsGeneratingInsight(true);
    try {
      // Fetch all decisions that have feedback
      const { data: feedbackData } = await supabase
        .from('decision_history')
        .select('question, recommendation, feedback, feedback_note, mood')
        .eq('user_id', userId)
        .not('feedback', 'is', null)
        .order('feedback_at', { ascending: false })
        .limit(20);

      if (!feedbackData || feedbackData.length === 0) return;

      const model = genAI.getGenerativeModel({ model: 'gemini-3.1-flash-lite' });
      const prompt = `
        You are LifeAssist AI's personalization engine. Analyze these past decisions and their outcomes for a Filipino user.
        Based on what worked and what didn't, distill 2-3 concise, actionable insights about this user's preferences and decision patterns.
        Focus on patterns (e.g. they succeed with low-budget options, they regret rushed decisions, they prefer action-oriented choices).

        Decision outcomes:
        ${feedbackData.map(d => `- Question: "${d.question}" | AI suggested: "${d.recommendation}" | Result: ${d.feedback}${d.feedback_note ? ` (Note: ${d.feedback_note})` : ''}`).join('\n')}

        Return ONLY a short, friendly paragraph (max 60 words) summarizing what works for this user. Write in second person ("You tend to..."). No bullet points, no headers.
      `;

      const result = await model.generateContent(prompt);
      const insight = result.response.text().trim();

      // Upsert the insight
      await supabase.from('learned_insights').upsert({
        user_id: userId,
        insight_summary: insight,
        total_feedbacks: feedbackData.length,
        last_updated: new Date().toISOString(),
      }, { onConflict: 'user_id' });

      setLearnedInsight(insight);
    } catch (err) {
      console.error('Insight generation failed:', err);
    } finally {
      setIsGeneratingInsight(false);
    }
  };

  const deleteItem = async (id: string) => {
    try {
      const { error } = await supabase
        .from('decision_history')
        .delete()
        .eq('id', id);

      if (error) throw error;
      setHistory(prev => prev.filter(item => item.id !== id));
    } catch (error: any) {
      Alert.alert('Error', 'Failed to delete entry.');
    }
  };

  const clearAllHistory = () => {
    Alert.alert(
      "Clear History",
      "Are you sure you want to delete all decisions? This action cannot be undone.",
      [
        { text: "Cancel", style: "cancel" },
        { 
          text: "Clear All", 
          style: "destructive",
          onPress: async () => {
            try {
              const { data: { user } } = await supabase.auth.getUser();
              if (!user) return;

              const { error } = await supabase
                .from('decision_history')
                .delete()
                .eq('user_id', user.id);

              if (error) throw error;
              setHistory([]);
            } catch (error: any) {
              Alert.alert('Error', 'Failed to clear history.');
            }
          }
        }
      ]
    );
  };

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    const now = new Date();
    const diffTime = Math.abs(now.getTime() - date.getTime());
    const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));

    if (diffDays === 0) return "Today";
    if (diffDays === 1) return "Yesterday";
    if (diffDays < 7) return `${diffDays} days ago`;
    return date.toLocaleDateString();
  };

  const getQuestionType = (question: string) => {
    const lower = (question || "").toLowerCase();
    if (lower.includes("eat") || lower.includes("food") || lower.includes("dinner"))
      return { icon: "pizza-outline", color: "#F97316", bgColor: "#FFF7ED", borderColor: "#FED7AA" };
    if (lower.includes("watch") || lower.includes("movie"))
      return { icon: "film-outline", color: "#8B5CF6", bgColor: "#F5F3FF", borderColor: "#DDD6FE" };
    if (lower.includes("task") || lower.includes("do") || lower.includes("work"))
      return { icon: "checkmark-circle-outline", color: "#10B981", bgColor: "#F0FDF4", borderColor: "#BBF7D0" };
    if (lower.includes("go") || lower.includes("outing") || lower.includes("visit"))
      return { icon: "compass-outline", color: "#3B82F6", bgColor: "#EFF6FF", borderColor: "#DBEAFE" };
    return { icon: "bulb-outline", color: "#6B7280", bgColor: "#F9FAFB", borderColor: "#E5E7EB" };
  };

  const filteredHistory = history.filter(item => 
    item.question.toLowerCase().includes(filter.toLowerCase()) ||
    item.recommendation.toLowerCase().includes(filter.toLowerCase())
  );

  const stats = {
    total: history.length,
    solo: history.filter(h => h.mode === 'solo').length,
    group: history.filter(h => h.mode === 'group').length,
    categories: history.reduce((acc: any, curr) => {
      const type = getQuestionType(curr.question).icon;
      acc[type] = (acc[type] || 0) + 1;
      return acc;
    }, {})
  };

  const getTopCategory = () => {
    if (history.length === 0) return "None";
    const entries = Object.entries(stats.categories);
    if (entries.length === 0) return "General";
    const top = entries.sort((a: any, b: any) => b[1] - a[1])[0][0];
    
    if (top.includes("pizza")) return "Food";
    if (top.includes("film")) return "Movies";
    if (top.includes("checkmark")) return "Tasks";
    if (top.includes("compass")) return "Travel";
    return "Various";
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.header}>
        <View style={styles.headerTop}>
          <TouchableOpacity onPress={() => router.replace('/AskQuestion' as any)} style={styles.backButton}>
            <Feather name="chevron-left" size={24} color="#374151" />
          </TouchableOpacity>
          <View style={styles.headerTitleContainer}>
            <Text style={styles.headerTitle}>Decision History</Text>
            <Text style={styles.headerSubtitle}>
              {history.length} decision{history.length !== 1 ? "s" : ""} made
            </Text>
          </View>
          {history.length > 0 && (
            <TouchableOpacity onPress={clearAllHistory} style={styles.clearButton}>
              <Text style={styles.clearButtonText}>Clear All</Text>
            </TouchableOpacity>
          )}
        </View>

        {history.length > 0 && (
          <View style={styles.searchContainer}>
            <Feather name="search" size={18} color="#9CA3AF" style={styles.searchIcon} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search decisions..."
              placeholderTextColor="#94A3B8"
              value={filter}
              onChangeText={setFilter}
            />
            {filter.length > 0 && (
              <TouchableOpacity onPress={() => setFilter("")}>
                <Feather name="x" size={18} color="#9CA3AF" />
              </TouchableOpacity>
            )}
          </View>
        )}
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {!isLoading && history.length > 0 && (
          <Animated.View entering={FadeInDown.duration(600)} style={styles.statsDashboard}>
            <View style={styles.statsTitleRow}>
              <Text style={styles.dashboardTitle}>Decision Insights</Text>
              <MaterialCommunityIcons name="finance" size={20} color="#3B82F6" />
            </View>
            
            <View style={styles.statsCardsRow}>
              <View style={[styles.miniStatCard, { backgroundColor: '#EFF6FF' }]}>
                <Text style={[styles.miniStatValue, { color: '#2563EB' }]}>{stats.total}</Text>
                <Text style={styles.miniStatLabel}>Resolved</Text>
              </View>
              <View style={[styles.miniStatCard, { backgroundColor: '#F0FDF4' }]}>
                <Text style={[styles.miniStatValue, { color: '#059669' }]}>{stats.solo}</Text>
                <Text style={styles.miniStatLabel}>Solo Sessions</Text>
              </View>
              <View style={[styles.miniStatCard, { backgroundColor: '#F5F3FF' }]}>
                <Text style={[styles.miniStatValue, { color: '#7C3AED' }]}>{stats.group}</Text>
                <Text style={styles.miniStatLabel}>Group Syncs</Text>
              </View>
            </View>

            <View style={styles.topCategoryBox}>
               <View style={styles.topCatInfo}>
                  <Text style={styles.topCatLabel}>Primary Domain:</Text>
                  <Text style={styles.topCatValue}>{getTopCategory()}</Text>
               </View>
               <View style={styles.progressBarBg}>
                  <Animated.View 
                    style={[
                      styles.progressBarFill, 
                      { width: `${Math.min(100, (history.length / 10) * 100)}%` }
                    ]} 
                  />
               </View>
            </View>
          </Animated.View>
        )}

        {/* AI Reflection Hub Banner */}
        {!isLoading && (learnedInsight || isGeneratingInsight) && (
          <Animated.View entering={FadeInDown.delay(200).duration(500)} style={styles.insightCard}>
            <View style={styles.insightHeader}>
              <View style={styles.insightIconBox}>
                <MaterialCommunityIcons name="brain" size={18} color="#7C3AED" />
              </View>
              <Text style={styles.insightTitle}>AI Knows You Better</Text>
              {isGeneratingInsight && <ActivityIndicator size="small" color="#7C3AED" style={{ marginLeft: 8 }} />}
            </View>
            {learnedInsight ? (
              <Text style={styles.insightText}>{learnedInsight}</Text>
            ) : (
              <Text style={styles.insightText}>Analyzing your feedback patterns...</Text>
            )}
          </Animated.View>
        )}

        {isLoading ? (
          <View style={styles.centerContainer}>
            <ActivityIndicator size="large" color="#3B82F6" />
            <Text style={styles.loadingText}>Fetching your history...</Text>
          </View>
        ) : history.length === 0 ? (
          <Animated.View entering={FadeInDown.duration(600)} style={styles.emptyContainer}>
            <View style={styles.emptyIconCircle}>
              <MaterialCommunityIcons name="clipboard-text-outline" size={64} color="#3B82F6" />
            </View>
            <Text style={styles.emptyTitle}>No history yet</Text>
            <Text style={styles.emptySubtitle}>Your past AI recommendations will appear here.</Text>
            <TouchableOpacity 
              style={styles.emptyActionButton}
              onPress={() => router.replace('/AskQuestion' as any)}
            >
              <Text style={styles.emptyActionButtonText}>Ask Your First Question</Text>
            </TouchableOpacity>
          </Animated.View>
        ) : filteredHistory.length === 0 ? (
          <View style={styles.centerContainer}>
            <Text style={styles.noResultsText}>No matches found for "{filter}"</Text>
          </View>
        ) : (
          <View style={styles.listContainer}>
            {filteredHistory.map((item, index) => {
              const type = getQuestionType(item.question);
              return (
                <TouchableOpacity
                  key={item.id}
                  onPress={() => { setSelectedItem(item); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }}
                  activeOpacity={0.7}
                >
                  <Animated.View 
                    entering={FadeInDown.delay(index * 100).duration(500)}
                    layout={Layout.springify()}
                    style={styles.historyCard}
                  >
                    <View style={styles.cardHeader}>
                      <View style={styles.typeIconBox}>
                        <View style={[styles.typeIconBackground, { backgroundColor: type.bgColor, borderColor: type.borderColor }]}>
                          <Ionicons name={type.icon as any} size={24} color={type.color} />
                        </View>
                        <View style={styles.itemMainInfo}>
                          <Text style={styles.itemQuestion} numberOfLines={2}>{item.question}</Text>
                          <View style={styles.itemMeta}>
                            <Feather name="calendar" size={12} color="#9CA3AF" />
                            <Text style={styles.itemMetaText}>{formatDate(item.date)}</Text>
                            {item.mood && (
                              <>
                                <Text style={styles.metaDivider}>•</Text>
                                <Text style={styles.itemMetaText}>{item.mood}</Text>
                              </>
                            )}
                            <Text style={styles.metaDivider}>•</Text>
                            <Text style={[styles.itemMetaText, { textTransform: 'capitalize' }]}>{item.mode}</Text>
                          </View>
                        </View>
                      </View>
                      <TouchableOpacity onPress={() => deleteItem(item.id)} style={styles.deleteIconButton}>
                        <Feather name="trash-2" size={18} color="#F87171" />
                      </TouchableOpacity>
                    </View>

                    <View style={styles.recommendationBox}>
                      <View style={styles.recHeader}>
                        <Ionicons name="sparkles" size={14} color="#3B82F6" />
                        <Text style={styles.recLabel}>AI RECOMMENDATION</Text>
                        {item.feedback && (
                          <View style={[styles.feedbackPill, {
                            backgroundColor:
                              item.feedback === 'worked' ? '#ECFDF5' :
                              item.feedback === 'sort_of' ? '#FFFBEB' : '#FEF2F2'
                          }]}>
                            <Text style={styles.feedbackPillText}>
                              {item.feedback === 'worked' ? '🎯' : item.feedback === 'sort_of' ? '🤔' : '😕'}
                            </Text>
                          </View>
                        )}
                      </View>
                      <Text style={styles.recText}>{item.recommendation}</Text>
                    </View>
                  </Animated.View>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </ScrollView>

      <BottomNav />

      {/* Detail Modal */}
      <Modal
        visible={!!selectedItem}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setSelectedItem(null)}
      >
        <View style={styles.modalOverlay}>
          <TouchableOpacity 
            style={styles.modalBlur} 
            activeOpacity={1} 
            onPress={() => setSelectedItem(null)} 
          />
          <Animated.View 
            entering={FadeInUp.duration(300)}
            style={styles.modalContent}
          >
            <View style={styles.modalHeader}>
              <View style={styles.modalHeaderIndicator} />
              <TouchableOpacity 
                onPress={() => setSelectedItem(null)}
                style={styles.closeButton}
              >
                <Feather name="x" size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            {selectedItem && (
              <ScrollView style={styles.modalBody} showsVerticalScrollIndicator={false}>
                <View style={[styles.badge, { backgroundColor: getQuestionType(selectedItem.question).bgColor }]}>
                  <Ionicons 
                    name={getQuestionType(selectedItem.question).icon as any} 
                    size={16} 
                    color={getQuestionType(selectedItem.question).color} 
                  />
                  <Text style={[styles.badgeText, { color: getQuestionType(selectedItem.question).color }]}>
                    {selectedItem.mode.toUpperCase()}
                  </Text>
                </View>

                <Text style={styles.detailQuestion}>{selectedItem.question}</Text>
                
                <View style={styles.detailMeta}>
                  <Text style={styles.detailDate}>{formatDate(selectedItem.date)}</Text>
                  {selectedItem.mood && <Text style={styles.detailMood}>• {selectedItem.mood}</Text>}
                </View>

                <View style={styles.detailDivider} />

                <View style={styles.detailSection}>
                  <View style={styles.sectionHeader}>
                    <Ionicons name="sparkles" size={20} color="#3B82F6" />
                    <Text style={styles.sectionTitle}>Recommendation</Text>
                  </View>
                  <View style={styles.recLargeCard}>
                    <Text style={styles.recLargeTitle}>{selectedItem.recommendation}</Text>
                  </View>
                </View>

                {selectedItem.rationale && (
                  <View style={styles.detailSection}>
                    <View style={styles.sectionHeader}>
                      <Feather name="info" size={18} color="#64748B" />
                      <Text style={styles.sectionTitle}>Why this is good</Text>
                    </View>
                    <Text style={styles.sectionText}>{selectedItem.rationale}</Text>
                  </View>
                )}

                {selectedItem.action_step && (
                  <View style={styles.detailSection}>
                    <View style={styles.sectionHeader}>
                      <Feather name="play-circle" size={18} color="#10B981" />
                      <Text style={[styles.sectionTitle, { color: '#059669' }]}>Action Step</Text>
                    </View>
                    <View style={styles.actionStepCard}>
                      <Text style={styles.actionStepText}>{selectedItem.action_step}</Text>
                    </View>
                  </View>
                )}

                {/* ── AI REFLECTION HUB ── */}
                <View style={styles.reflectionSection}>
                  <View style={styles.sectionHeader}>
                    <MaterialCommunityIcons name="brain" size={20} color="#7C3AED" />
                    <Text style={[styles.sectionTitle, { color: '#7C3AED' }]}>How did it go?</Text>
                  </View>
                  <Text style={styles.reflectionSubtext}>Your feedback helps Gemini learn and personalize future advice.</Text>

                  <View style={styles.feedbackButtonsRow}>
                    {FEEDBACK_OPTIONS.map(opt => (
                      <TouchableOpacity
                        key={opt.type}
                        style={[
                          styles.feedbackBtn,
                          { borderColor: opt.border, backgroundColor: selectedItem.feedback === opt.type ? opt.bg : '#FAFAFA' }
                        ]}
                        onPress={() => saveFeedback(selectedItem, opt.type)}
                        disabled={isSavingFeedback}
                      >
                        <Text style={styles.feedbackBtnEmoji}>{opt.emoji}</Text>
                        <Text style={[styles.feedbackBtnLabel, { color: selectedItem.feedback === opt.type ? opt.color : '#64748B' }]}>
                          {opt.label}
                        </Text>
                        {selectedItem.feedback === opt.type && (
                          <Animated.View entering={FadeIn.duration(200)} style={[styles.feedbackCheckDot, { backgroundColor: opt.color }]} />
                        )}
                      </TouchableOpacity>
                    ))}
                  </View>

                  {/* Optional reflection note */}
                  {!selectedItem.feedback && (
                    <View style={styles.noteContainer}>
                      <TextInput
                        style={styles.noteInput}
                        placeholder="Add a reflection note (optional)..."
                        placeholderTextColor="#94A3B8"
                        value={feedbackNote}
                        onChangeText={setFeedbackNote}
                        multiline
                        maxLength={200}
                      />
                    </View>
                  )}

                  {selectedItem.feedback_note ? (
                    <View style={styles.savedNoteBox}>
                      <Feather name="message-circle" size={14} color="#64748B" />
                      <Text style={styles.savedNoteText}>"{selectedItem.feedback_note}"</Text>
                    </View>
                  ) : null}

                  {isSavingFeedback && (
                    <View style={styles.savingRow}>
                      <ActivityIndicator size="small" color="#7C3AED" />
                      <Text style={styles.savingText}>Saving & updating your profile...</Text>
                    </View>
                  )}
                </View>

                <View style={{ height: 40 }} />
              </ScrollView>
            )}

            <TouchableOpacity 
              style={styles.doneButton}
              onPress={() => setSelectedItem(null)}
            >
              <Text style={styles.doneButtonText}>Done</Text>
            </TouchableOpacity>
          </Animated.View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  header: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'ios' ? 12 : 36,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 10,
    elevation: 2,
  },
  headerTop: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  backButton: {
    padding: 8,
    backgroundColor: '#EFF6FF',
    borderRadius: 12,
    marginRight: 12,
  },
  headerTitleContainer: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#1E293B',
  },
  headerSubtitle: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  clearButton: {
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  clearButtonText: {
    color: '#EF4444',
    fontSize: 14,
    fontWeight: '600',
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    borderRadius: 12,
    paddingHorizontal: 12,
    marginTop: 16,
    height: 44,
  },
  searchIcon: {
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: '#1E293B',
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 100,
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 100,
  },
  loadingText: {
    marginTop: 12,
    color: '#64748B',
    fontSize: 14,
  },
  noResultsText: {
    color: '#64748B',
    fontSize: 16,
    textAlign: 'center',
  },
  emptyContainer: {
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 40,
    marginTop: 40,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 15,
    elevation: 3,
  },
  emptyIconCircle: {
    width: 120,
    height: 120,
    borderRadius: 60,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 24,
  },
  emptyTitle: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#1E293B',
    marginBottom: 8,
  },
  emptySubtitle: {
    fontSize: 15,
    color: '#64748B',
    textAlign: 'center',
    marginBottom: 32,
    lineHeight: 22,
  },
  emptyActionButton: {
    backgroundColor: '#3B82F6',
    paddingHorizontal: 24,
    paddingVertical: 14,
    borderRadius: 16,
    shadowColor: '#3B82F6',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 5,
  },
  emptyActionButtonText: {
    color: '#FFFFFF',
    fontWeight: 'bold',
    fontSize: 16,
  },
  listContainer: {
    gap: 16,
  },
  historyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 16,
    borderWidth: 1,
    borderColor: '#F1F5F9',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.04,
    shadowRadius: 12,
    elevation: 2,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  typeIconBox: {
    flexDirection: 'row',
    flex: 1,
  },
  typeIconBackground: {
    width: 48,
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  itemMainInfo: {
    flex: 1,
  },
  itemQuestion: {
    fontSize: 15,
    fontWeight: '600',
    color: '#1E293B',
    marginBottom: 4,
    lineHeight: 20,
  },
  itemMeta: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  itemMetaText: {
    fontSize: 12,
    color: '#64748B',
    marginLeft: 4,
  },
  metaDivider: {
    fontSize: 12,
    color: '#CBD5E1',
    marginHorizontal: 4,
  },
  deleteIconButton: {
    padding: 8,
    backgroundColor: '#FFF5F5',
    borderRadius: 10,
    marginLeft: 8,
  },
  recommendationBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 16,
    padding: 12,
    borderLeftWidth: 3,
    borderLeftColor: '#3B82F6',
  },
  recHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  recLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: '#3B82F6',
    marginLeft: 6,
    letterSpacing: 0.5,
  },
  recText: {
    fontSize: 13,
    color: '#334155',
    lineHeight: 18,
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalBlur: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(15, 23, 42, 0.4)',
  },
  modalContent: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    height: '85%',
    width: '100%',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.1,
    shadowRadius: 15,
    elevation: 20,
  },
  modalHeader: {
    alignItems: 'center',
    paddingVertical: 12,
  },
  modalHeaderIndicator: {
    width: 40,
    height: 4,
    backgroundColor: '#E2E8F0',
    borderRadius: 2,
    marginBottom: 8,
  },
  closeButton: {
    position: 'absolute',
    right: 20,
    top: 20,
    padding: 8,
    backgroundColor: '#F1F5F9',
    borderRadius: 12,
  },
  modalBody: {
    paddingHorizontal: 24,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    marginBottom: 16,
    gap: 6,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: 'bold',
  },
  detailQuestion: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#1E293B',
    marginBottom: 12,
    lineHeight: 32,
  },
  detailMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 24,
  },
  detailDate: {
    fontSize: 14,
    color: '#64748B',
    marginRight: 8,
  },
  detailMood: {
    fontSize: 14,
    color: '#64748B',
  },
  detailDivider: {
    height: 1,
    backgroundColor: '#F1F5F9',
    marginBottom: 24,
  },
  detailSection: {
    marginBottom: 24,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#475569',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  recLargeCard: {
    backgroundColor: '#EFF6FF',
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
    borderColor: '#DBEAFE',
  },
  recLargeTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#1E40AF',
    lineHeight: 28,
  },
  sectionText: {
    fontSize: 16,
    color: '#475569',
    lineHeight: 24,
  },
  actionStepCard: {
    backgroundColor: '#F0FDF4',
    borderRadius: 16,
    padding: 16,
    borderLeftWidth: 4,
    borderLeftColor: '#10B981',
  },
  actionStepText: {
    fontSize: 15,
    color: '#064E3B',
    lineHeight: 22,
    fontWeight: '500',
  },
  doneButton: {
    margin: 24,
    backgroundColor: '#3B82F6',
    paddingVertical: 16,
    borderRadius: 16,
    alignItems: 'center',
    shadowColor: '#3B82F6',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 4,
  },
  doneButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: 'bold',
  },
  statsDashboard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 20,
    marginBottom: 24,
    borderWidth: 1,
    borderColor: '#F1F5F9',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.04,
    shadowRadius: 10,
    elevation: 2,
  },
  statsTitleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  dashboardTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1E293B',
    textTransform: 'uppercase',
    letterSpacing: 1,
  },
  statsCardsRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 20,
  },
  miniStatCard: {
    flex: 1,
    padding: 12,
    borderRadius: 16,
    alignItems: 'center',
  },
  miniStatValue: {
    fontSize: 20,
    fontWeight: 'bold',
    marginBottom: 2,
  },
  miniStatLabel: {
    fontSize: 9,
    color: '#64748B',
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  topCategoryBox: {
    backgroundColor: '#F9FAFB',
    padding: 16,
    borderRadius: 16,
  },
  topCatInfo: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  topCatLabel: {
    fontSize: 12,
    color: '#64748B',
    fontWeight: '500',
  },
  topCatValue: {
    fontSize: 14,
    color: '#1E293B',
    fontWeight: 'bold',
  },
  progressBarBg: {
    height: 6,
    backgroundColor: '#E2E8F0',
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: '#3B82F6',
    borderRadius: 3,
  },

  // Feedback pill on cards
  feedbackPill: {
    marginLeft: 'auto',
    width: 24,
    height: 24,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  feedbackPillText: {
    fontSize: 13,
  },

  // Reflection Hub inside modal
  reflectionSection: {
    marginBottom: 24,
    backgroundColor: '#F5F3FF',
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
    borderColor: '#DDD6FE',
  },
  reflectionSubtext: {
    fontSize: 13,
    color: '#64748B',
    marginBottom: 16,
    lineHeight: 18,
  },
  feedbackButtonsRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 16,
  },
  feedbackBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 12,
    borderRadius: 16,
    borderWidth: 1.5,
    gap: 4,
    position: 'relative',
  },
  feedbackBtnEmoji: {
    fontSize: 22,
  },
  feedbackBtnLabel: {
    fontSize: 11,
    fontWeight: '700',
  },
  feedbackCheckDot: {
    position: 'absolute',
    top: 6,
    right: 8,
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  noteContainer: {
    marginTop: 4,
    marginBottom: 8,
  },
  noteInput: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    fontSize: 14,
    color: '#1E293B',
    borderWidth: 1,
    borderColor: '#DDD6FE',
    minHeight: 72,
    textAlignVertical: 'top',
  },
  savedNoteBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 12,
    marginTop: 4,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  savedNoteText: {
    flex: 1,
    fontSize: 13,
    color: '#475569',
    fontStyle: 'italic',
    lineHeight: 18,
  },
  savingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  savingText: {
    fontSize: 13,
    color: '#7C3AED',
    fontWeight: '500',
  },

  // AI Insight card on history list
  insightCard: {
    backgroundColor: '#F5F3FF',
    borderRadius: 20,
    padding: 18,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#DDD6FE',
  },
  insightHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  insightIconBox: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: '#EDE9FE',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  insightTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#5B21B6',
    flex: 1,
  },
  insightText: {
    fontSize: 14,
    color: '#6B21A8',
    lineHeight: 21,
    fontStyle: 'italic',
  },
});
