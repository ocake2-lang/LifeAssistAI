import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Share,
  Alert,
  Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { MaterialCommunityIcons, Feather, Ionicons } from '@expo/vector-icons';
import Animated, {
  FadeInDown,
  FadeInUp,
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withTiming,
  Easing,
} from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { supabase } from '../supabase';
import BottomNav from '../components/BottomNav';

const API_KEY = process.env.EXPO_PUBLIC_GEMINI_API_KEY || '';
const genAI = new GoogleGenerativeAI(API_KEY);

interface Recommendation {
  title: string;
  rationale: string;
  actionStep: string;
}

export default function DecideForMe() {
  const router = useRouter();
  const params = useLocalSearchParams();

  const question = params.question as string;
  const preferences = params.preferences ? JSON.parse(params.preferences as string) : null;

  const [isLoading, setIsLoading] = useState(true);
  const [recommendations, setRecommendations] = useState<Recommendation[]>([]);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [saved, setSaved] = useState(false);
  const [responseType, setResponseType] = useState<'choice' | 'suggestions'>('suggestions');

  const rotateValue = useSharedValue(0);

  useEffect(() => {
    if (!question) {
      router.replace('/AskQuestion');
      return;
    }

    rotateValue.value = withRepeat(
      withTiming(360, { duration: 3000, easing: Easing.linear }),
      -1,
      false
    );

    fetchSoloRecommendations();
  }, []);

  const fetchSoloRecommendations = async (isRetry = false) => {
    setIsLoading(true);
    setSelectedIndex(null);
    setSaved(false);
    try {
      const model = genAI.getGenerativeModel({ model: "gemini-3.1-flash-lite-preview" });

      const prompt = `
        You are LifeAssist AI, a helpful life advisor for Filipinos.
        User Question: "${question}"
        Preferences: ${JSON.stringify(preferences, null, 2)}
        ${isRetry ? "\nNOTE: The user requested an alternative perspective. Please provide completely DIFFERENT and fresh ideas or a different winner from your previous response." : ""}

        STEP 1 — Detect the question type:
        - If the user is clearly choosing between specific named options (e.g. "ML or study or basketball", "coffee or tea", "this job or that job"), set type = "choice".
        - If the question is open-ended and no specific options are given (e.g. "what should I do today?", "how can I be productive?"), set type = "suggestions".

        STEP 2 — Respond accordingly:
        - If type = "choice": Pick exactly ONE of the user's given options as the winner. Do NOT invent new options.
        - If type = "suggestions": Provide 3 to 5 meaningfully different, practical ideas suited for a Filipino context.

        Return ONLY this JSON (no extra text, no markdown):
        {
          "type": "choice" or "suggestions",
          "recommendations": [
            {
              "title": "Short catchy title (for choice: the winning option name)",
              "rationale": "1-2 sentences explaining why this is the best pick.",
              "actionStep": "One clear, immediate action the user can take."
            }
          ]
        }
        Be direct, actionable, and culturally relevant.
      `;

      const result = await model.generateContent(prompt);
      const text = result.response.text().trim();
      const cleanedText = text.replace(/```json/g, '').replace(/```/g, '').trim();
      const payload = JSON.parse(cleanedText);

      const type: 'choice' | 'suggestions' = payload.type === 'choice' ? 'choice' : 'suggestions';
      const recs: Recommendation[] = Array.isArray(payload.recommendations)
        ? payload.recommendations
        : [payload.recommendations];

      setResponseType(type);
      setRecommendations(recs);

      // For choice mode: auto-select the single result and save immediately
      if (type === 'choice' && recs.length > 0) {
        setSelectedIndex(0);
        saveToHistory(recs[0]);
        setSaved(true);
      }

      setIsLoading(false);
    } catch (error: any) {
      console.error('Generation failure:', error.message);

      const isQuotaError =
        error.message?.toLowerCase().includes('quota') ||
        error.message?.toLowerCase().includes('exhausted') ||
        error.message?.toLowerCase().includes('429');

      if (isQuotaError) {
        Alert.alert(
          'AI Capacity Reached',
          'Your AI assistant is currently recharging (Daily quota reached). Please try again soon!',
          [{ text: 'Understood', onPress: () => router.back() }]
        );
      } else {
        Alert.alert(
          'Decision Jam',
          'There was a slight hiccup generating recommendations. Check your internet and try again.',
          [
            { text: 'Retry', onPress: () => fetchSoloRecommendations(isRetry) },
            { text: 'Cancel', onPress: () => router.back() },
          ]
        );
      }
      setIsLoading(false);
    }
  };

  const handleSelect = (index: number) => {
    setSelectedIndex(index);
    setSaved(false);
  };

  const handleConfirmChoice = async () => {
    if (selectedIndex === null) return;
    const rec = recommendations[selectedIndex];
    await saveToHistory(rec);
    setSaved(true);
    Alert.alert('✅ Choice Saved!', `"${rec.title}" has been saved to your history.`);
  };

  const saveToHistory = async (rec: Recommendation) => {
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      await supabase.from('decision_history').insert([
        {
          user_id: user.id,
          question: question,
          recommendation: rec.title,
          rationale: rec.rationale,
          action_step: rec.actionStep,
          mood: preferences?.mood,
          mode: 'solo',
          date: new Date().toISOString(),
        },
      ]);
    } catch (err) {
      console.error('History save failed:', err);
    }
  };

  const shareRecommendation = async () => {
    if (selectedIndex === null) return;
    const rec = recommendations[selectedIndex];
    try {
      await Share.share({
        message: `LifeAssist AI suggests: ${rec.title}\n\nRationale: ${rec.rationale}\n\nAction Step: ${rec.actionStep}`,
      });
    } catch (error) {
      console.error(error);
    }
  };

  const animatedRotateStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotateValue.value}deg` }],
  }));

  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        <Animated.View style={animatedRotateStyle}>
          <Image
            source={require('../assets/images/icon.png')}
            style={{ width: 64, height: 64, borderRadius: 16 }}
          />
        </Animated.View>
        <Text style={styles.loadingTitle}>Thinking...</Text>
        <Text style={styles.loadingSubtitle}>Analyzing your question</Text>
      </View>
    );
  }

  const selected = selectedIndex !== null ? recommendations[selectedIndex] : null;
  const isChoiceMode = responseType === 'choice';

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Feather name="chevron-left" size={22} color="#3B82F6" />
        </TouchableOpacity>
        <View style={styles.headerTitleContainer}>
          <Text style={styles.headerTitle}>Solo Decision</Text>
          <Text style={styles.headerSubtitle}>AI Analysis & Recommendation</Text>
        </View>
        <View style={{ width: 42 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>

        <Animated.View entering={FadeInDown.duration(600)}>
          {/* Question */}
          <View style={styles.questionSection}>
            <Text style={styles.questionLabel}>You asked:</Text>
            <Text style={styles.questionText}>"{question}"</Text>
          </View>

          {/* ── CHOICE MODE: single winner card ── */}
          {isChoiceMode && selected && (
            <Animated.View entering={FadeInDown.duration(500)} style={styles.resultCard}>
              <View style={styles.iconContainer}>
                <Ionicons name="trophy" size={32} color="#F59E0B" />
              </View>
              <Text style={styles.choiceLabel}>AI PICKS</Text>
              <Text style={styles.recTitle}>{selected.title}</Text>
              <View style={styles.divider} />
              <Text style={styles.sectionLabel}>WHY THIS?</Text>
              <Text style={styles.sectionText}>{selected.rationale}</Text>
              <Text style={[styles.sectionLabel, { marginTop: 16 }]}>ACTION STEP</Text>
              <View style={styles.actionBox}>
                <Text style={styles.actionText}>{selected.actionStep}</Text>
              </View>
            </Animated.View>
          )}

          {/* ── SUGGESTIONS MODE: selectable list ── */}
          {!isChoiceMode && (
            <Text style={styles.pickLabel}>
              <Ionicons name="sparkles" size={14} color="#3B82F6" /> Pick your best option
            </Text>
          )}

          {!isChoiceMode && recommendations.map((rec, index) => {
            const isSelected = selectedIndex === index;
            return (
              <Animated.View key={index} entering={FadeInDown.delay(index * 100).duration(500)}>
                <TouchableOpacity
                  style={[styles.recCard, isSelected && styles.recCardSelected]}
                  activeOpacity={0.85}
                  onPress={() => handleSelect(index)}
                >
                  <View style={styles.recCardHeader}>
                    <View style={[styles.recNumber, isSelected && styles.recNumberSelected]}>
                      <Text style={[styles.recNumberText, isSelected && styles.recNumberTextSelected]}>
                        {index + 1}
                      </Text>
                    </View>
                    <Text style={[styles.recTitle, isSelected && styles.recTitleSelected]} numberOfLines={2}>
                      {rec.title}
                    </Text>
                    {isSelected && (
                      <Ionicons name="checkmark-circle" size={22} color="#3B82F6" style={{ marginLeft: 8 }} />
                    )}
                  </View>

                  {isSelected && (
                    <Animated.View entering={FadeInDown.duration(300)} style={styles.recDetails}>
                      <View style={styles.divider} />
                      <Text style={styles.sectionLabel}>WHY THIS?</Text>
                      <Text style={styles.sectionText}>{rec.rationale}</Text>
                      <Text style={[styles.sectionLabel, { marginTop: 16 }]}>ACTION STEP</Text>
                      <View style={styles.actionBox}>
                        <Text style={styles.actionText}>{rec.actionStep}</Text>
                      </View>
                    </Animated.View>
                  )}
                </TouchableOpacity>
              </Animated.View>
            );
          })}

          {/* Action Buttons */}
          {selectedIndex !== null && (
            <Animated.View entering={FadeInUp.duration(400)} style={styles.actions}>
              {/* Suggestions mode: confirm button; Choice mode: auto-saved badge */}
              {isChoiceMode ? (
                <View style={styles.savedBadge}>
                  <Ionicons name="checkmark-circle" size={20} color="#10B981" />
                  <Text style={styles.savedBadgeText}>Saved to History</Text>
                </View>
              ) : !saved ? (
                <TouchableOpacity style={styles.confirmButton} onPress={handleConfirmChoice}>
                  <Ionicons name="checkmark-done" size={20} color="#FFF" />
                  <Text style={styles.confirmButtonText}>Confirm This Choice</Text>
                </TouchableOpacity>
              ) : (
                <View style={styles.savedBadge}>
                  <Ionicons name="checkmark-circle" size={20} color="#10B981" />
                  <Text style={styles.savedBadgeText}>Saved to History</Text>
                </View>
              )}

              <View style={styles.row}>
                <TouchableOpacity style={styles.secondaryButton} onPress={shareRecommendation}>
                  <Feather name="share-2" size={20} color="#C084FC" />
                </TouchableOpacity>
                <TouchableOpacity style={styles.secondaryButton} onPress={() => router.push('/history')}>
                  <MaterialCommunityIcons name="history" size={20} color="#C084FC" />
                </TouchableOpacity>
              </View>
            </Animated.View>
          )}

          <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 24, marginTop: 12 }}>
            <TouchableOpacity style={styles.retryButton} onPress={() => fetchSoloRecommendations(true)}>
              <Ionicons name="refresh" size={16} color="#3B82F6" />
              <Text style={[styles.retryText, { color: '#3B82F6', fontWeight: 'bold' }]}>Try Again (New Ideas)</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.retryButton} onPress={() => router.replace('/AskQuestion')}>
              <Feather name="edit-2" size={16} color="#6B7280" />
              <Text style={styles.retryText}>Edit Question</Text>
            </TouchableOpacity>
          </View>
        </Animated.View>
      </ScrollView>

      <View style={styles.footer}>
        <Text style={styles.footerText}>Optimized for Individual Fulfillment</Text>
      </View>
      <BottomNav />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#F0F9FF' },
  loadingContainer: {
    flex: 1,
    backgroundColor: '#F0F9FF',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 12,
  },
  loadingTitle: { color: '#3B82F6', fontSize: 18, fontWeight: 'bold', letterSpacing: 1, marginTop: 8 },
  loadingSubtitle: { color: '#94A3B8', fontSize: 13 },
  scrollContent: { padding: 20, paddingBottom: 120 },
  header: {
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 3,
  },
  backButton: {
    padding: 10,
    backgroundColor: '#EFF6FF',
    borderRadius: 12,
  },
  headerTitleContainer: {
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1A1D2E',
    letterSpacing: -0.2,
  },
  headerSubtitle: {
    fontSize: 11,
    color: '#8A94A6',
    marginTop: 2,
  },
  questionSection: { marginBottom: 24 },
  questionLabel: { color: '#6B7280', fontSize: 12, marginBottom: 8, textTransform: 'uppercase' },
  questionText: { color: '#1E293B', fontSize: 20, fontWeight: 'bold' },
  pickLabel: { color: '#3B82F6', fontSize: 13, fontWeight: '700', marginBottom: 16, letterSpacing: 0.5 },
  resultCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 24,
    marginBottom: 24,
    borderWidth: 2,
    borderColor: '#3B82F6',
    alignItems: 'center',
    shadowColor: '#3B82F6',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.1,
    shadowRadius: 20,
    elevation: 10,
  },
  iconContainer: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#FFFBEB',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  choiceLabel: {
    color: '#F59E0B',
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 2,
    marginBottom: 8,
  },

  // Recommendation Cards
  recCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 18,
    marginBottom: 12,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  recCardSelected: {
    borderColor: '#3B82F6',
    backgroundColor: '#EFF6FF',
    shadowOpacity: 0.1,
    elevation: 6,
  },
  recCardHeader: { flexDirection: 'row', alignItems: 'center' },
  recNumber: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#E2E8F0',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  recNumberSelected: { backgroundColor: '#3B82F6' },
  recNumberText: { fontSize: 13, fontWeight: '800', color: '#64748B' },
  recNumberTextSelected: { color: '#FFFFFF' },
  recTitle: { flex: 1, fontSize: 15, fontWeight: '700', color: '#1E293B' },
  recTitleSelected: { color: '#1D4ED8' },
  recDetails: { marginTop: 16 },
  divider: { height: 1, backgroundColor: '#DBEAFE', marginBottom: 16 },
  sectionLabel: { color: '#3B82F6', fontSize: 10, fontWeight: 'bold', marginBottom: 6, letterSpacing: 1 },
  sectionText: { color: '#475569', fontSize: 15, lineHeight: 22 },
  actionBox: {
    backgroundColor: '#F0FDF4',
    borderRadius: 12,
    padding: 14,
    borderLeftWidth: 4,
    borderLeftColor: '#10B981',
  },
  actionText: { color: '#064E3B', fontSize: 14, fontWeight: '600' },

  // Action buttons
  actions: { marginTop: 8, gap: 12, marginBottom: 8 },
  confirmButton: {
    backgroundColor: '#3B82F6',
    flexDirection: 'row',
    height: 60,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
  },
  confirmButtonText: { color: '#FFF', fontSize: 17, fontWeight: 'bold' },
  savedBadge: {
    flexDirection: 'row',
    height: 60,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#F0FDF4',
    borderWidth: 1.5,
    borderColor: '#10B981',
  },
  savedBadgeText: { color: '#065F46', fontSize: 16, fontWeight: '700' },
  row: { flexDirection: 'row', gap: 12 },
  secondaryButton: {
    flex: 1,
    height: 56,
    borderRadius: 16,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  retryButton: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
    paddingVertical: 12,
  },
  retryText: { color: '#6B7280', fontSize: 14 },
  footer: { paddingVertical: 20, width: '100%', alignItems: 'center' },
  footerText: { color: '#94A3B8', fontSize: 10, textTransform: 'uppercase', letterSpacing: 1 },
});
