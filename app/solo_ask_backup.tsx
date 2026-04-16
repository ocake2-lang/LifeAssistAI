import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  SafeAreaView,
  KeyboardAvoidingView,
  Platform,
  Share,
  Modal
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { MaterialCommunityIcons, Ionicons, Feather } from '@expo/vector-icons';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withSequence,
  withRepeat,
  Easing
} from 'react-native-reanimated';
import { supabase } from '../supabase';
import * as Haptics from 'expo-haptics';
import BottomNav from '../components/BottomNav';

export default function AskQuestionScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const [question, setQuestion] = useState("");
  const [mode, setMode] = useState<"solo" | "group" | null>((params.mode as any) || null);
  const [participants, setParticipants] = useState<any[]>([]);
  const [newParticipantName, setNewParticipantName] = useState("");
  const [newParticipantEmail, setNewParticipantEmail] = useState("");
  const [showInviteModal, setShowInviteModal] = useState(false);

  const scaleIcon = useSharedValue(1);
  const rotateIcon = useSharedValue(0);

  useEffect(() => {
    scaleIcon.value = withRepeat(
      withSequence(
        withTiming(1.1, { duration: 1000 }),
        withTiming(1, { duration: 1000 })
      ),
      -1,
      true
    );
    rotateIcon.value = withRepeat(
      withSequence(
        withTiming(5, { duration: 500, easing: Easing.linear }),
        withTiming(-5, { duration: 1000, easing: Easing.linear }),
        withTiming(0, { duration: 500, easing: Easing.linear })
      ),
      -1,
      true
    );

    if (params.mode) {
      setMode(params.mode as "solo" | "group");
    }
  }, [params.mode]);

  const animatedIconStyle = useAnimatedStyle(() => {
    return {
      transform: [
        { scale: scaleIcon.value },
        { rotate: `${rotateIcon.value}deg` }
      ]
    };
  });

  const quickExamples = [
    { icon: "🍕", text: "Food", example: "What should I eat for dinner?" },
    { icon: "✅", text: "Task", example: "What task should I tackle first?" },
    { icon: "🎬", text: "Movie", example: "What movie should I watch?" },
    { icon: "🎯", text: "Outing", example: "Where should I go this weekend?" },
  ];

  const getAvatarColor = (index: number) => {
    const colors = [
      "#FCA5A5", // pink
      "#C084FC", // purple
      "#93C5FD", // blue
      "#86EFAC", // green
      "#FCD34D", // yellow
      "#67E8F9", // cyan
    ];
    return colors[index % colors.length];
  };

  const addParticipant = async () => {
    if (newParticipantName.trim() && newParticipantEmail.trim()) {
      const email = newParticipantEmail.trim().toLowerCase();
      const name = newParticipantName.trim();

      // Check if user exists in public profiles
      const { data: profileData } = await supabase
        .from('profiles')
        .select('id')
        .eq('email', email)
        .single();

      if (profileData) {
        // Find current user for title
        const { data: { user } } = await supabase.auth.getUser();
        const inviterName = user?.user_metadata?.full_name || "Someone";

        // Insert Notification for the invited user
        await supabase.from('notifications').insert({
          user_id: profileData.id,
          title: "New Group Invite",
          message: `${inviterName} added you to a new decision: "${question}"`,
          type: 'group_invite',
          related_id: null 
        });
      }

      const newParticipant = {
        id: Date.now().toString(),
        name,
        email,
        status: profileData ? "joined" : "pending",
      };
      setParticipants([...participants, newParticipant]);
      setNewParticipantName("");
      setNewParticipantEmail("");
      setShowInviteModal(false);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    }
  };

  const removeParticipant = (id: string) => {
    setParticipants(participants.filter((p) => p.id !== id));
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  };

  const copyInviteLink = async () => {
    const inviteLink = `https://lifeassist.app/join/${Date.now()}`;
    try {
      await Share.share({
        message: inviteLink,
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (error) {
      alert(`Copy this invite link: \n${inviteLink}`);
    }
  };

  const handleNext = () => {
    if (question && mode) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      router.push({
        pathname: "/AddPreferences",
        params: {
          question,
          mode,
          participants: mode === "group" ? JSON.stringify(participants) : JSON.stringify([])
        }
      });
    }
  };

  const handleModeSelection = (newMode: "solo" | "group") => {
    setMode(newMode);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.container}
      >
        <View style={styles.header}>
          <View style={styles.headerTitleContainer}>
            <View style={styles.headerIconWrapper}>
              <MaterialCommunityIcons name="brain" size={24} color="#FFF" />
            </View>
            <Text style={styles.headerTitle}>LifeAssistAI</Text>
          </View>
          <TouchableOpacity onPress={() => router.push('/notifications' as any)} style={styles.headerIconButton}>
            <Ionicons name="notifications-outline" size={24} color="#3B82F6" />
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.scrollContent}>
          {/* AI Thinking Animation */}
          <View style={styles.aiAnimationContainer}>
            <Animated.View style={[styles.aiIconWrapper, animatedIconStyle]}>
              <MaterialCommunityIcons name="star-four-points-outline" size={48} color="#3B82F6" />
            </Animated.View>
          </View>

          <Text style={styles.mainTitle}>Ask AI</Text>

          {/* Question Input */}
          <View style={styles.inputCard}>
            <TextInput
              style={styles.textInput}
              placeholder="What should I do tonight?"
              placeholderTextColor="#9CA3AF"
              value={question}
              onChangeText={setQuestion}
              multiline
              numberOfLines={4}
              textAlignVertical="top"
            />
          </View>

          {/* Quick Examples */}
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Quick examples:</Text>
          </View>
          <View style={styles.gridContainer}>
            {quickExamples.map((item, index) => (
              <TouchableOpacity
                key={index}
                style={styles.exampleCard}
                onPress={() => {
                  setQuestion(item.example);
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                }}
              >
                <Text style={styles.exampleIcon}>{item.icon}</Text>
                <Text style={styles.exampleText}>{item.text}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* Mode Selection */}
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Choose mode:</Text>
          </View>
          <View style={styles.modeContainer}>
            <TouchableOpacity
              style={[
                styles.modeCard,
                mode === 'solo' ? styles.modeCardActive : null
              ]}
              onPress={() => handleModeSelection('solo')}
            >
              <MaterialCommunityIcons
                name="star-four-points"
                size={24}
                color={mode === 'solo' ? '#FFF' : '#3B82F6'}
                style={styles.modeIcon}
              />
              <Text style={[styles.modeText, mode === 'solo' && styles.modeTextActive]}>
                Decide for Me
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.modeCard,
                mode === 'group' ? styles.modeCardActive : null
              ]}
              onPress={() => handleModeSelection('group')}
            >
              <Ionicons
                name="people"
                size={24}
                color={mode === 'group' ? '#FFF' : '#3B82F6'}
                style={styles.modeIcon}
              />
              <Text style={[styles.modeText, mode === 'group' && styles.modeTextActive]}>
                Group Decision
              </Text>
            </TouchableOpacity>
          </View>

          {/* Participants List */}
          {mode === 'group' && (
            <Animated.View style={styles.participantsCard}>
              <View style={styles.participantsHeader}>
                <View style={styles.participantsHeaderLeft}>
                  <Ionicons name="people" size={20} color="#3B82F6" />
                  <Text style={styles.participantsTitle}>Group Members ({participants.length})</Text>
                </View>
                <TouchableOpacity
                  style={styles.addMemberButton}
                  onPress={() => setShowInviteModal(true)}
                >
                  <Ionicons name="person-add" size={20} color="#FFF" />
                </TouchableOpacity>
              </View>

              {participants.length === 0 ? (
                <View style={styles.noParticipantsContainer}>
                  <Ionicons name="people-outline" size={48} color="#D1D5DB" />
                  <Text style={styles.noParticipantsText}>No participants yet</Text>
                  <TouchableOpacity
                    style={styles.inviteButton}
                    onPress={() => setShowInviteModal(true)}
                  >
                    <Text style={styles.inviteButtonText}>Invite Friends</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <View style={styles.participantsList}>
                  {participants.map((participant, index) => (
                    <View key={participant.id} style={styles.participantItem}>
                      <View style={styles.participantInfo}>
                        <View style={[styles.participantAvatar, { backgroundColor: getAvatarColor(index) }]}>
                          <Text style={styles.participantAvatarText}>
                            {participant.name.charAt(0).toUpperCase()}
                          </Text>
                        </View>
                        <View>
                          <Text style={styles.participantName}>{participant.name}</Text>
                          <Text style={styles.participantEmail}>{participant.email}</Text>
                        </View>
                      </View>
                      <View style={styles.participantActions}>
                        <View style={[
                          styles.statusBadge,
                          participant.status === 'submitted' ? styles.statusBadgeGreen :
                            participant.status === 'joined' ? styles.statusBadgeBlue : styles.statusBadgeGray
                        ]}>
                          <Text style={[
                            styles.statusText,
                            participant.status === 'submitted' ? styles.statusTextGreen :
                              participant.status === 'joined' ? styles.statusTextBlue : styles.statusTextGray
                          ]}>
                            {participant.status === 'submitted' ? '✓ Submitted' :
                              participant.status === 'joined' ? 'Joined' : 'Pending'}
                          </Text>
                        </View>
                        <TouchableOpacity onPress={() => removeParticipant(participant.id)}>
                          <Feather name="x" size={16} color="#9CA3AF" />
                        </TouchableOpacity>
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </Animated.View>
          )}

          {/* Next Button */}
          <TouchableOpacity
            style={[
              styles.nextButton,
              (!question || !mode) && styles.nextButtonDisabled
            ]}
            onPress={handleNext}
            disabled={!question || !mode}
          >
            <Text style={styles.nextButtonText}>Next / Add Preferences</Text>
          </TouchableOpacity>

        </ScrollView>
      </KeyboardAvoidingView>

      <BottomNav />

      {/* Invite Modal */}
      <Modal
        visible={showInviteModal}
        transparent
        animationType="fade"
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Invite Participants</Text>
              <TouchableOpacity onPress={() => setShowInviteModal(false)}>
                <Feather name="x" size={24} color="#6B7280" />
              </TouchableOpacity>
            </View>

            <TextInput
              style={styles.modalInput}
              placeholder="Name"
              placeholderTextColor="#9CA3AF"
              value={newParticipantName}
              onChangeText={setNewParticipantName}
            />

            <TextInput
              style={styles.modalInput}
              placeholder="Email"
              placeholderTextColor="#9CA3AF"
              value={newParticipantEmail}
              onChangeText={setNewParticipantEmail}
              keyboardType="email-address"
              autoCapitalize="none"
            />

            <TouchableOpacity style={styles.modalAddButton} onPress={addParticipant}>
              <Text style={styles.modalButtonText}>Add Participant</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.modalCopyButton} onPress={copyInviteLink}>
              <Text style={styles.modalButtonText}>Copy Invite Link</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#F0F9FF',
  },
  container: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 100,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 20,
    paddingTop: Platform.OS === 'ios' ? 16 : 25,
    paddingBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  headerTitleContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerIconWrapper: {
    backgroundColor: '#3B82F6',
    padding: 8,
    borderRadius: 12,
    marginRight: 12,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#1F2937',
  },
  headerIconButton: {
    padding: 8,
    backgroundColor: '#EFF6FF',
    borderRadius: 12,
  },
  aiAnimationContainer: {
    alignItems: 'center',
    marginBottom: 24,
  },
  aiIconWrapper: {
    backgroundColor: '#DBEAFE',
    padding: 24,
    borderRadius: 50,
  },
  mainTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#1F2937',
    textAlign: 'center',
    marginBottom: 24,
  },
  inputCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 3,
    borderWidth: 1,
    borderColor: '#F3F4F6',
    marginBottom: 24,
  },
  textInput: {
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 16,
    padding: 16,
    height: 100,
    fontSize: 16,
    color: '#1F2937',
  },
  sectionHeader: {
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 14,
    color: '#4B5563',
  },
  gridContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginBottom: 24,
  },
  exampleCard: {
    width: '48%',
    backgroundColor: '#FFFFFF',
    padding: 16,
    borderRadius: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  exampleIcon: {
    fontSize: 24,
    marginBottom: 8,
  },
  exampleText: {
    fontSize: 14,
    color: '#374151',
  },
  modeContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 24,
  },
  modeCard: {
    width: '48%',
    backgroundColor: '#FFFFFF',
    padding: 16,
    borderRadius: 16,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  modeCardActive: {
    backgroundColor: '#3B82F6',
    borderColor: '#3B82F6',
  },
  modeIcon: {
    marginBottom: 8,
  },
  modeText: {
    fontSize: 14,
    color: '#374151',
    fontWeight: '500',
  },
  modeTextActive: {
    color: '#FFFFFF',
  },
  participantsCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 20,
    marginBottom: 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 3,
    borderWidth: 1,
    borderColor: '#F3F4F6',
  },
  participantsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  participantsHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  participantsTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#1F2937',
    marginLeft: 8,
  },
  addMemberButton: {
    backgroundColor: '#3B82F6',
    padding: 8,
    borderRadius: 12,
  },
  noParticipantsContainer: {
    alignItems: 'center',
    paddingVertical: 32,
  },
  noParticipantsText: {
    color: '#6B7280',
    fontSize: 14,
    marginVertical: 12,
  },
  inviteButton: {
    backgroundColor: '#3B82F6',
    paddingHorizontal: 24,
    paddingVertical: 10,
    borderRadius: 12,
  },
  inviteButtonText: {
    color: '#FFFFFF',
    fontWeight: '500',
  },
  participantsList: {
    marginTop: 8,
  },
  participantItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#F9FAFB',
    padding: 12,
    borderRadius: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  participantInfo: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  participantAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  participantAvatarText: {
    color: '#FFFFFF',
    fontWeight: 'bold',
    fontSize: 16,
  },
  participantName: {
    fontSize: 14,
    fontWeight: '500',
    color: '#1F2937',
  },
  participantEmail: {
    fontSize: 12,
    color: '#6B7280',
  },
  participantActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    marginRight: 12,
  },
  statusBadgeGreen: { backgroundColor: '#DCFCE7' },
  statusBadgeBlue: { backgroundColor: '#DBEAFE' },
  statusBadgeGray: { backgroundColor: '#F3F4F6' },
  statusText: { fontSize: 10, fontWeight: '600' },
  statusTextGreen: { color: '#166534' },
  statusTextBlue: { color: '#1E40AF' },
  statusTextGray: { color: '#4B5563' },
  nextButton: {
    backgroundColor: '#3B82F6',
    borderRadius: 16,
    height: 56,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#3B82F6',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 5,
  },
  nextButtonDisabled: {
    backgroundColor: '#D1D5DB',
    shadowOpacity: 0,
    elevation: 0,
  },
  nextButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    width: '90%',
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.1,
    shadowRadius: 20,
    elevation: 10,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#1F2937',
  },
  modalInput: {
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 16,
    padding: 16,
    fontSize: 16,
    color: '#1F2937',
    marginBottom: 12,
  },
  modalAddButton: {
    backgroundColor: '#3B82F6',
    borderRadius: 16,
    padding: 16,
    alignItems: 'center',
    marginTop: 8,
  },
  modalCopyButton: {
    backgroundColor: '#3B82F6',
    borderRadius: 16,
    padding: 16,
    alignItems: 'center',
    marginTop: 12,
  },
  modalButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
  },
});
