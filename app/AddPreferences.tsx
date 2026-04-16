import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { MaterialCommunityIcons, Feather, Ionicons } from '@expo/vector-icons';
import { supabase } from '../supabase';
import BottomNav from '../components/BottomNav';

// ─── Data ────────────────────────────────────────────────────────────────────

const moods = [
  { emoji: '😌', label: 'Relaxed' },
  { emoji: '🎉', label: 'Excited' },
  { emoji: '😋', label: 'Hungry' },
  { emoji: '🤔', label: 'Thoughtful' },
  { emoji: '😴', label: 'Tired' },
  { emoji: '🏃', label: 'Energetic' },
];

const timeSlots = [
  { label: '15m', value: 15 },
  { label: '30m', value: 30 },
  { label: '1hr', value: 60 },
  { label: '2hr', value: 120 },
  { label: '3hr+', value: 180 },
];

const tagOptions = [
  'Anime', 'Basketball', 'Action', 'Comedy',
  'Horror', 'Romance', 'Sci-Fi', 'Sports', 'Cooking', 'Gaming',
];

const getAvatarColor = (index: number) => {
  const colors = ['#FCA5A5', '#C084FC', '#93C5FD', '#86EFAC', '#FCD34D', '#67E8F9'];
  return colors[index % colors.length];
};

// ─── Component ───────────────────────────────────────────────────────────────

export default function AddPreferencesScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const question = params.question as string;
  const mode = params.mode as string;
  const groupParticipants = params.participants
    ? JSON.parse(params.participants as string)
    : [];
  const decisionId = params.decisionId as string;

  const [selectedMood, setSelectedMood] = useState<string | null>(null);
  const [time, setTime] = useState(60);
  const [budget, setBudget] = useState('');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [customPreferences, setCustomPreferences] = useState('');
  const [participants, setParticipants] = useState<any[]>(groupParticipants);
  const [currentParticipantIndex, setCurrentParticipantIndex] = useState(0);
  const [showGroupView, setShowGroupView] = useState(mode === 'group');

  const toggleTag = (tag: string) => {
    setSelectedTags(prev =>
      prev.includes(tag) ? prev.filter(t => t !== tag) : [...prev, tag]
    );
  };

  const saveCurrentParticipantPreferences = () => {
    if (mode === 'group' && participants[currentParticipantIndex]) {
      const updated = [...participants];
      updated[currentParticipantIndex] = {
        ...updated[currentParticipantIndex],
        status: 'submitted',
        preferences: { mood: selectedMood, time, budget, tags: selectedTags, customOptions: customPreferences },
      };
      setParticipants(updated);
      setSelectedMood(null); setTime(60); setBudget(''); setSelectedTags([]); setCustomPreferences('');
      if (currentParticipantIndex < participants.length - 1) {
        setCurrentParticipantIndex(currentParticipantIndex + 1);
      } else {
        setShowGroupView(true);
      }
    }
  };

  const handleGetRecommendation = async () => {
    const prefJson = { mood: selectedMood, time, budget, tags: selectedTags, customOptions: customPreferences };

    if (decisionId) {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        const { error } = await supabase.from('group_members').upsert(
          { decision_id: decisionId, user_id: user.id, preferences: prefJson },
          { onConflict: 'decision_id,user_id' }
        );
        if (error) { console.error('Save preference failed:', error); alert('Failed to save preferences: ' + error.message); }
      }
      router.back();
      return;
    }

    if (mode === 'group') {
      router.push({
        pathname: '/group_decision' as any,
        params: {
          question, mode, participants: JSON.stringify(participants),
          preferences: JSON.stringify(prefJson),
        },
      });
    } else {
      router.push({
        pathname: '/decide_for_me' as any,
        params: { question, mode, preferences: JSON.stringify(prefJson) },
      });
    }
  };

  const handleSkip = () => {
    router.push({
      pathname: '/decide_for_me' as any,
      params: {
        question, mode,
        preferences: JSON.stringify({ mood: null, time: 60, budget: '0', tags: [], customOptions: '' }),
      },
    });
  };

  // ── Group summary view ──────────────────────────────────────────────────
  if (mode === 'group' && showGroupView) {
    const allSubmitted = participants.every(p => p.status === 'submitted');
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
            <Feather name="chevron-left" size={22} color="#3B82F6" />
          </TouchableOpacity>
          <View style={styles.headerTitleContainer}>
            <Text style={styles.headerTitle}>Group Preferences</Text>
            <Text style={styles.headerSubtitle}>
              {participants.filter((p: any) => p.status === 'submitted').length} of {participants.length} submitted
            </Text>
          </View>
          <View style={{ width: 42 }} />
        </View>

        <ScrollView contentContainerStyle={styles.scrollContent}>

          <View style={styles.section}>
            {participants.map((participant, index) => (
              <TouchableOpacity
                key={participant.id}
                disabled={participant.status === 'submitted'}
                onPress={() => { setCurrentParticipantIndex(index); setShowGroupView(false); }}
                style={[styles.participantRow, index < participants.length - 1 && styles.borderBottom]}
              >
                <View style={[styles.avatar, { backgroundColor: getAvatarColor(index) }]}>
                  <Text style={styles.avatarText}>{participant.name.charAt(0).toUpperCase()}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.participantName}>{participant.name}</Text>
                  <Text style={styles.participantEmail}>{participant.email}</Text>
                  {participant.preferences && (
                    <View style={styles.miniPrefList}>
                      {participant.preferences.mood && <View style={styles.miniBadge}><Text style={styles.miniBadgeText}>{participant.preferences.mood}</Text></View>}
                      <View style={styles.miniBadge}><Text style={styles.miniBadgeText}>{participant.preferences.time}m</Text></View>
                      {participant.preferences.tags.slice(0, 2).map((t: string) => (
                        <View key={t} style={styles.miniBadge}><Text style={styles.miniBadgeText}>{t}</Text></View>
                      ))}
                    </View>
                  )}
                </View>
                {participant.status === 'submitted' ? (
                  <View style={styles.doneBadge}><Feather name="check" size={12} color="#10B981" /><Text style={styles.doneText}>Done</Text></View>
                ) : (
                  <Feather name="chevron-right" size={18} color="#3B82F6" />
                )}
              </TouchableOpacity>
            ))}
          </View>

          <View style={{ marginTop: 8 }}>
            {!allSubmitted ? (
              <TouchableOpacity style={styles.secondaryButton} onPress={() => { setShowGroupView(false); setCurrentParticipantIndex(participants.findIndex(p => p.status !== 'submitted')); }}>
                <Text style={styles.secondaryButtonText}>Continue Collecting</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity style={styles.ctaButton} onPress={handleGetRecommendation}>
                <Text style={styles.ctaButtonText}>Get Group Recommendation</Text>
                <Feather name="arrow-right" size={18} color="#fff" style={{ marginLeft: 8 }} />
              </TouchableOpacity>
            )}
          </View>
        </ScrollView>
        <BottomNav />
      </SafeAreaView>
    );
  }

  const currentParticipant = mode === 'group' ? participants[currentParticipantIndex] : null;

  // ── Solo / Per-member preference form ──────────────────────────────────
  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.header}>
        <View style={{ width: 72, alignItems: 'flex-start' }}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
            <Feather name="chevron-left" size={22} color="#3B82F6" />
          </TouchableOpacity>
        </View>
        <View style={styles.headerTitleContainer}>
          <Text style={styles.headerTitle}>
            {mode === 'group' ? `${currentParticipant?.name}'s Prefs` : 'Preferences'}
          </Text>
          <Text style={styles.headerSubtitle}>
            {mode === 'group' ? `Member ${currentParticipantIndex + 1} of ${participants.length}` : 'Personalize your recommendation'}
          </Text>
        </View>
        <View style={{ width: 72, alignItems: 'flex-end' }}>
          {mode !== 'group' ? (
            <TouchableOpacity onPress={handleSkip} style={styles.skipPill}>
              <Text style={styles.skipPillText} numberOfLines={1}>Skip</Text>
              <Feather name="chevrons-right" size={12} color="#6B7280" />
            </TouchableOpacity>
          ) : (
            <TouchableOpacity onPress={() => setShowGroupView(true)} style={styles.groupPill}>
              <Ionicons name="people" size={16} color="#3B82F6" />
            </TouchableOpacity>
          )}
        </View>
      </View>

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">

          {/* ── Group Progress bar ── */}
          {mode === 'group' && (
            <View style={styles.progressWrap}>
              <View style={styles.progressBg}>
                <View style={[styles.progressFill, { width: `${((currentParticipantIndex + 1) / participants.length) * 100}%` as any }]} />
              </View>
              <Text style={styles.progressLabel}>{currentParticipantIndex + 1}/{participants.length}</Text>
            </View>
          )}

          {/* ── Mood ── */}
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>How are you feeling?</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.moodStrip}>
              {moods.map(mood => {
                const active = selectedMood === mood.label;
                return (
                  <TouchableOpacity
                    key={mood.label}
                    onPress={() => setSelectedMood(active ? null : mood.label)}
                    style={[styles.moodChip, active && styles.moodChipActive]}
                    activeOpacity={0.75}
                  >
                    <Text style={styles.moodEmoji}>{mood.emoji}</Text>
                    <Text style={[styles.moodLabel, active && styles.moodLabelActive]}>{mood.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>

          {/* ── Time ── */}
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>Time Available</Text>
            <View style={styles.timeSegments}>
              {timeSlots.map(slot => {
                const active = time === slot.value;
                return (
                  <TouchableOpacity
                    key={slot.label}
                    onPress={() => setTime(slot.value)}
                    style={[styles.timeSegment, active && styles.timeSegmentActive]}
                    activeOpacity={0.75}
                  >
                    <Text style={[styles.timeSegmentText, active && styles.timeSegmentTextActive]}>
                      {slot.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* ── Budget ── */}
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>Budget <Text style={styles.optional}>(optional)</Text></Text>
            <View style={styles.budgetRow}>
              <Text style={styles.budgetPrefix}>₱</Text>
              <TextInput
                style={styles.budgetInput}
                value={budget}
                onChangeText={setBudget}
                placeholder="e.g. 500"
                placeholderTextColor="#B0BAD0"
                keyboardType="numeric"
              />
              {budget !== '' && (
                <TouchableOpacity onPress={() => setBudget('')} style={styles.clearBudget}>
                  <Feather name="x" size={14} color="#9CA3AF" />
                </TouchableOpacity>
              )}
            </View>
          </View>

          {/* ── Tags ── */}
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>Interests</Text>
            <View style={styles.tagsWrap}>
              {tagOptions.map(tag => {
                const active = selectedTags.includes(tag);
                return (
                  <TouchableOpacity
                    key={tag}
                    onPress={() => toggleTag(tag)}
                    style={[styles.tagChip, active && styles.tagChipActive]}
                    activeOpacity={0.75}
                  >
                    <Text style={[styles.tagChipText, active && styles.tagChipTextActive]}>{tag}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* ── Notes ── */}
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>More Specifics <Text style={styles.optional}>(optional)</Text></Text>
            <TextInput
              style={styles.notesInput}
              value={customPreferences}
              onChangeText={setCustomPreferences}
              placeholder="e.g. Vegetarian only, quiet place, outdoors…"
              placeholderTextColor="#B0BAD0"
              multiline
            />
            <Text style={styles.charCount}>{customPreferences.length}/200</Text>
          </View>

          {/* ── CTA ── */}
          {mode === 'group' ? (
            <TouchableOpacity style={styles.ctaButton} onPress={saveCurrentParticipantPreferences}>
              <Text style={styles.ctaButtonText}>
                {currentParticipantIndex < participants.length - 1 ? 'Next Member' : 'Finalize Submissions'}
              </Text>
              <Feather name="arrow-right" size={18} color="#fff" style={{ marginLeft: 8 }} />
            </TouchableOpacity>
          ) : (
            <TouchableOpacity style={styles.ctaButton} onPress={handleGetRecommendation}>
              <Text style={styles.ctaButtonText}>Get AI Recommendation</Text>
              <Feather name="arrow-right" size={18} color="#fff" style={{ marginLeft: 8 }} />
            </TouchableOpacity>
          )}

        </ScrollView>
      </KeyboardAvoidingView>
      <BottomNav />
    </SafeAreaView>
  );
}

// ─── Styles ──────────────────────────────────────────────────────────────────

const ACCENT = '#3B82F6';
const BG = '#F5F6FA';
const CARD = '#FFFFFF';
const TEXT = '#1A1D2E';
const MUTED = '#8A94A6';

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: BG },
  scrollContent: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 120 },

  /* ── Header ── */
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
  headerTitle: { fontSize: 16, fontWeight: '700', color: TEXT, letterSpacing: -0.2 },
  headerSubtitle: { fontSize: 11, color: MUTED, marginTop: 2 },
  skipPill: {
    flexDirection: 'row', alignItems: 'center', gap: 3,
    paddingHorizontal: 12, paddingVertical: 7,
    backgroundColor: '#EAECF4',
    borderRadius: 20,
  },
  skipPillText: { fontSize: 13, fontWeight: '600', color: '#6B7280' },
  groupPill: {
    width: 36, height: 36, borderRadius: 12,
    backgroundColor: '#EFF6FF',
    justifyContent: 'center', alignItems: 'center',
  },

  /* ── Progress ── */
  progressWrap: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 20 },
  progressBg: { flex: 1, height: 6, backgroundColor: '#E8ECF4', borderRadius: 3 },
  progressFill: { height: 6, backgroundColor: ACCENT, borderRadius: 3 },
  progressLabel: { fontSize: 12, fontWeight: '600', color: MUTED },

  /* ── Section ── */
  section: {
    backgroundColor: CARD,
    borderRadius: 20,
    padding: 20,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#EDEEF2',
    shadowColor: '#000',
    shadowOpacity: 0.03,
    shadowRadius: 8,
    elevation: 2,
  },
  sectionLabel: {
    fontSize: 12, fontWeight: '700',
    color: ACCENT,
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 16,
  },
  optional: { color: MUTED, fontWeight: '400', textTransform: 'none', letterSpacing: 0 },

  /* ── Mood strip ── */
  moodStrip: { gap: 10, paddingRight: 4 },
  moodChip: {
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: '#E8ECF4',
    backgroundColor: BG,
    minWidth: 72,
  },
  moodChipActive: {
    borderColor: ACCENT,
    backgroundColor: '#EFF6FF',
  },
  moodEmoji: { fontSize: 28, marginBottom: 6 },
  moodLabel: { fontSize: 11, fontWeight: '600', color: MUTED },
  moodLabelActive: { color: ACCENT },

  /* ── Time segments ── */
  timeSegments: { flexDirection: 'row', gap: 8 },
  timeSegment: {
    flex: 1, paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: BG,
    borderWidth: 1.5, borderColor: '#E8ECF4',
    alignItems: 'center',
  },
  timeSegmentActive: { backgroundColor: ACCENT, borderColor: ACCENT },
  timeSegmentText: { fontSize: 13, fontWeight: '600', color: MUTED },
  timeSegmentTextActive: { color: '#fff' },

  /* ── Budget ── */
  budgetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 2,
    borderBottomColor: '#E8ECF4',
    paddingBottom: 8,
  },
  budgetPrefix: { fontSize: 20, fontWeight: '700', color: '#10B981', marginRight: 6 },
  budgetInput: { flex: 1, fontSize: 20, fontWeight: '600', color: TEXT },
  clearBudget: { padding: 4 },

  /* ── Tags ── */
  tagsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tagChip: {
    paddingHorizontal: 14, paddingVertical: 8,
    borderRadius: 50,
    borderWidth: 1.5, borderColor: '#E8ECF4',
    backgroundColor: BG,
  },
  tagChipActive: { backgroundColor: ACCENT, borderColor: ACCENT },
  tagChipText: { fontSize: 13, fontWeight: '600', color: MUTED },
  tagChipTextActive: { color: '#fff' },

  /* ── Notes ── */
  notesInput: {
    fontSize: 15,
    color: TEXT,
    borderBottomWidth: 2,
    borderBottomColor: '#E8ECF4',
    paddingBottom: 8,
    marginBottom: 6,
    minHeight: 64,
    textAlignVertical: 'top',
  },
  charCount: { fontSize: 11, color: '#B0BAD0', alignSelf: 'flex-end' },

  /* ── CTA ── */
  ctaButton: {
    flexDirection: 'row',
    backgroundColor: ACCENT,
    borderRadius: 18,
    height: 58,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: ACCENT,
    shadowOpacity: 0.4,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
    marginTop: 8,
  },
  ctaButtonText: { color: '#fff', fontSize: 16, fontWeight: '700', letterSpacing: -0.2 },

  /* ── Secondary (group) ── */
  secondaryButton: {
    borderRadius: 18,
    height: 58,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: '#E8ECF4',
    backgroundColor: CARD,
    marginTop: 8,
  },
  secondaryButtonText: { fontSize: 15, fontWeight: '600', color: TEXT },

  /* ── Group summary ── */
  groupStatusText: {
    fontSize: 14, fontWeight: '600',
    color: MUTED, marginBottom: 16,
    textAlign: 'center',
  },
  participantRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    gap: 12,
  },
  borderBottom: { borderBottomWidth: 1, borderBottomColor: '#F1F5F9' },
  avatar: {
    width: 42, height: 42, borderRadius: 21,
    justifyContent: 'center', alignItems: 'center',
  },
  avatarText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  participantName: { fontSize: 14, fontWeight: '600', color: TEXT },
  participantEmail: { fontSize: 12, color: MUTED, marginTop: 1 },
  miniPrefList: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 6 },
  miniBadge: {
    backgroundColor: '#EFF6FF', borderRadius: 20,
    paddingHorizontal: 8, paddingVertical: 3,
  },
  miniBadgeText: { fontSize: 11, color: ACCENT, fontWeight: '600' },
  doneBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: '#ECFDF5', borderRadius: 20,
    paddingHorizontal: 10, paddingVertical: 5,
  },
  doneText: { fontSize: 12, color: '#10B981', fontWeight: '600' },
});
