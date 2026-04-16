import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Image,
  Dimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { MaterialCommunityIcons, Ionicons, Feather } from '@expo/vector-icons';
import { supabase } from '../supabase';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withSequence,
  withRepeat,
  withSpring,
  Easing,
  interpolateColor,
  useDerivedValue,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import BottomNav from '../components/BottomNav';

const { width } = Dimensions.get('window');

export default function DecideForMeScreen() {
  const router = useRouter();
  const [question, setQuestion] = useState('');
  const [unreadCount, setUnreadCount] = useState(0);
  const [isFocused, setIsFocused] = useState(false);

  const scaleIcon = useSharedValue(1);
  const rotateIcon = useSharedValue(0);
  const sendScale = useSharedValue(1);
  const borderProgress = useSharedValue(0);

  useEffect(() => {
    scaleIcon.value = withRepeat(
      withSequence(
        withTiming(1.12, { duration: 1200, easing: Easing.inOut(Easing.ease) }),
        withTiming(1, { duration: 1200, easing: Easing.inOut(Easing.ease) })
      ),
      -1,
      true
    );
    rotateIcon.value = withRepeat(
      withSequence(
        withTiming(8, { duration: 600, easing: Easing.linear }),
        withTiming(-8, { duration: 1200, easing: Easing.linear }),
        withTiming(0, { duration: 600, easing: Easing.linear })
      ),
      -1,
      true
    );
  }, []);

  useEffect(() => {
    borderProgress.value = withTiming(isFocused ? 1 : 0, { duration: 250 });
  }, [isFocused]);

  useEffect(() => {
    fetchUnreadCount();
    let timeoutId: any;
    const subscription = supabase
      .channel('ask-question-notifications')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications' }, () => {
        if (timeoutId) clearTimeout(timeoutId);
        timeoutId = setTimeout(() => { fetchUnreadCount(); }, 500);
      })
      .subscribe();
    return () => { subscription.unsubscribe(); if (timeoutId) clearTimeout(timeoutId); };
  }, []);

  const fetchUnreadCount = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const { count, error } = await supabase
      .from('notifications')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .eq('is_read', false);
    if (!error) setUnreadCount(count || 0);
  };

  const animatedIconStyle = useAnimatedStyle(() => ({
    transform: [
      { scale: scaleIcon.value },
      { rotate: `${rotateIcon.value}deg` },
    ],
  }));

  const animatedSendStyle = useAnimatedStyle(() => ({
    transform: [{ scale: sendScale.value }],
  }));

  const animatedInputBorder = useAnimatedStyle(() => ({
    borderColor: interpolateColor(
      borderProgress.value,
      [0, 1],
      ['#E8ECF4', '#3B82F6']
    ),
    shadowOpacity: borderProgress.value * 0.15,
  }));

  const quickExamples = [
    { icon: '🍕', text: 'Food', example: 'What should I eat for dinner?' },
    { icon: '✅', text: 'Task', example: 'What task should I tackle first?' },
    { icon: '🎬', text: 'Movie', example: 'What movie should I watch?' },
    { icon: '🎯', text: 'Outing', example: 'Where should I go this weekend?' },
  ];

  const handleNext = () => {
    if (question.trim()) {
      sendScale.value = withSequence(
        withSpring(0.88, { damping: 6 }),
        withSpring(1, { damping: 8 })
      );
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      router.push({
        pathname: '/AddPreferences',
        params: { question, mode: 'solo' },
      });
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.container}
      >
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.headerTitleContainer}>
            <Image
              source={require('../assets/images/icon.png')}
              style={styles.headerLogo}
            />
            <Text style={styles.headerTitle}>LifeAssistAI</Text>
          </View>
          <TouchableOpacity
            onPress={() => router.push('/notifications' as any)}
            style={styles.headerIconButton}
          >
            <View style={styles.bellWrapper}>
              <Ionicons name="notifications-outline" size={22} color="#3B82F6" />
              {unreadCount > 0 && (
                <View style={styles.notifBadge}>
                  <Text style={styles.notifBadgeText}>
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </Text>
                </View>
              )}
            </View>
          </TouchableOpacity>
        </View>

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* Hero */}
          <View style={styles.heroSection}>
            <Animated.View style={[styles.aiOrb, animatedIconStyle]}>
              <MaterialCommunityIcons name="star-four-points-outline" size={48} color="#3B82F6" />
            </Animated.View>
            <Text style={styles.mainTitle}>Decide for Me</Text>
            <Text style={styles.mainSubtitle}>
              Tell me your dilemma — I'll help you choose.
            </Text>
          </View>

          {/* Input Card */}
          <Animated.View style={[styles.inputCard, animatedInputBorder]}>
            <Text style={styles.inputLabel}>What's on your mind?</Text>
            <View style={styles.inputWrapper}>
              <TextInput
                style={styles.textInput}
                placeholder="e.g. What should I eat for dinner?"
                placeholderTextColor="#B0BAD0"
                value={question}
                onChangeText={setQuestion}
                onFocus={() => setIsFocused(true)}
                onBlur={() => setIsFocused(false)}
                multiline
                numberOfLines={4}
                textAlignVertical="top"
              />
              <Animated.View style={animatedSendStyle}>
                <TouchableOpacity
                  style={[
                    styles.sendBtn,
                    question.trim() ? styles.sendBtnActive : styles.sendBtnInactive,
                  ]}
                  onPress={handleNext}
                  disabled={!question.trim()}
                  activeOpacity={0.8}
                >
                  <Feather
                    name="send"
                    size={18}
                    color={question.trim() ? '#fff' : '#B0BAD0'}
                  />
                </TouchableOpacity>
              </Animated.View>
            </View>
          </Animated.View>

          {/* Inspiration Chips */}
          <Text style={styles.chipSectionLabel}>Quick inspiration</Text>
          <View style={styles.chipsRow}>
            {quickExamples.map((item, index) => (
              <TouchableOpacity
                key={index}
                style={styles.chip}
                onPress={() => {
                  setQuestion(item.example);
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                }}
                activeOpacity={0.75}
              >
                <Text style={styles.chipIcon}>{item.icon}</Text>
                <Text style={styles.chipText}>{item.text}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* Group Switch */}
          <TouchableOpacity
            style={styles.switchButton}
            onPress={() => router.push('/group_lobby')}
            activeOpacity={0.7}
          >
            <Ionicons name="people-outline" size={18} color="#3B82F6" />
            <Text style={styles.switchButtonText}>Switch to Group Decision</Text>
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>

      <BottomNav />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#F5F6FA' },
  container: { flex: 1 },

  /* ── Header ── */
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#EFEFEF',
  },
  headerTitleContainer: { flexDirection: 'row', alignItems: 'center' },
  headerLogo: { width: 30, height: 30, borderRadius: 8, marginRight: 10 },
  headerTitle: { fontSize: 17, fontWeight: '700', color: '#1A1D2E', letterSpacing: -0.3 },
  headerIconButton: {
    padding: 8,
    backgroundColor: '#EFF6FF',
    borderRadius: 12,
  },
  bellWrapper: { position: 'relative' },
  notifBadge: {
    position: 'absolute',
    top: -5,
    right: -7,
    backgroundColor: '#EF4444',
    borderRadius: 10,
    minWidth: 16,
    height: 16,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 3,
    borderWidth: 2,
    borderColor: '#EFF6FF',
  },
  notifBadgeText: { color: '#FFF', fontSize: 8, fontWeight: 'bold' },

  /* ── Scroll ── */
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 110,
  },

  /* ── Hero ── */
  heroSection: {
    alignItems: 'center',
    marginTop: 24,
    marginBottom: 32,
  },
  aiOrb: {
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
  },
  mainTitle: {
    fontSize: 30,
    fontWeight: '800',
    color: '#1A1D2E',
    letterSpacing: -0.5,
    textAlign: 'center',
  },
  mainSubtitle: {
    fontSize: 14,
    color: '#8A94A6',
    textAlign: 'center',
    marginTop: 8,
    lineHeight: 21,
  },

  /* ── Input Card ── */
  inputCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 20,
    borderWidth: 2,
    borderColor: '#E8ECF4',
    shadowColor: '#3B82F6',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0,
    shadowRadius: 16,
    elevation: 4,
    marginBottom: 24,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#3B82F6',
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 12,
  },
  inputWrapper: {
    position: 'relative',
  },
  textInput: {
    backgroundColor: '#F5F6FA',
    borderRadius: 16,
    paddingTop: 14,
    paddingBottom: 52,
    paddingHorizontal: 16,
    paddingRight: 16,
    fontSize: 16,
    color: '#1A1D2E',
    minHeight: 120,
    lineHeight: 24,
    textAlignVertical: 'top',
  },
  sendBtn: {
    position: 'absolute',
    bottom: 10,
    right: 10,
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sendBtnActive: {
    backgroundColor: '#3B82F6',
    shadowColor: '#3B82F6',
    shadowOpacity: 0.45,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  sendBtnInactive: {
    backgroundColor: '#EAEDF4',
    shadowOpacity: 0,
    elevation: 0,
  },

  /* ── Chips ── */
  chipSectionLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#8A94A6',
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 12,
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 32,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 50,
    borderWidth: 1.5,
    borderColor: '#E8ECF4',
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
  },
  chipIcon: { fontSize: 16 },
  chipText: { fontSize: 13, fontWeight: '600', color: '#3D4255' },

  /* ── Group Switch ── */
  switchButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 20,
    gap: 7,
    paddingVertical: 12,
  },
  switchButtonText: {
    color: '#3B82F6',
    fontWeight: '600',
    fontSize: 14,
  },
});
