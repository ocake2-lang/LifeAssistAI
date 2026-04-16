import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Alert,
  Clipboard,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { MaterialCommunityIcons, Ionicons, Feather } from '@expo/vector-icons';
import Animated, { FadeInDown, FadeInUp } from 'react-native-reanimated';
import { supabase } from '../supabase';
import * as Haptics from 'expo-haptics';
import BottomNav from '../components/BottomNav';

export default function GroupLobbyScreen() {
  const router = useRouter();
  const [showCreate, setShowCreate] = useState(false);
  const [showJoin, setShowJoin] = useState(false);
  
  const [groupName, setGroupName] = useState("");
  const [question, setQuestion] = useState("");
  const [duration, setDuration] = useState("1h"); 
  const [customMinutes, setCustomMinutes] = useState(""); 
  const [groupBudget, setGroupBudget] = useState("");
  const [groupTime, setGroupTime] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [activeGroups, setActiveGroups] = useState<any[]>([]);

  useFocusEffect(
    useCallback(() => {
      fetchActiveGroups();

      // Poll every 5 seconds to catch cancelled/expired sessions
      // (works without Supabase Realtime being enabled)
      const pollInterval = setInterval(() => {
        fetchActiveGroups();
      }, 5000);

      return () => {
        clearInterval(pollInterval);
      };
    }, [])
  );

  const fetchActiveGroups = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      // Query from group_members as the source of truth for "my sessions"
      // This ensures that if you leave, it's immediately gone from this list.
      const { data, error } = await supabase
        .from('group_members')
        .select(`
          decision_id,
          decisions!inner (
            id, title, description, created_at, expires_at, status
          )
        `)
        .eq('user_id', user.id)
        .eq('decisions.status', 'active');

      if (!error && data) {
        const now = new Date();
        const groups = data
          .map((item: any) => item.decisions)
          .filter((g: any) => {
            // Exclude cancelled, completed, or expired sessions
            if (g.status !== 'active') return false;
            if (!g.expires_at) return true;
            return new Date(g.expires_at) > now;
          })
          .sort((a: any, b: any) => 
            new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
          );
          
        setActiveGroups(groups);
      } else if (error) {
        console.error("Fetch active groups failed:", error);
      }
    } catch (err) {
      console.error("Error fetching active groups:", err);
    }
  };

  const generateCode = () => {
    return Math.floor(100000 + Math.random() * 900000).toString();
  };

  const handeCreateGroup = async () => {
    if (!groupName || !question) {
      Alert.alert("Missing Info", "Please provide a group name and a question.");
      return;
    }

    setIsLoading(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Not authenticated");

      const code = generateCode();
      const now = new Date();
      let minutes = duration === '10m' ? 10 : duration === '1h' ? 60 : duration === '24h' ? 24 * 60 : parseInt(customMinutes) || 60;
      let expiresAt = new Date(now.getTime() + (minutes * 60000));
      
      const { data, error } = await supabase
        .from('decisions')
        .insert({
          title: groupName,
          description: `${question} | CODE: ${code}`,
          created_by: user.id,
          expires_at: expiresAt.toISOString(),
          budget: groupBudget,
          time_available: groupTime,
          status: 'active'
        })
        .select()
        .single();

      if (error) throw error;

      // Automatically join the group as a creator
      const { error: memberError } = await supabase.from('group_members').upsert({
         decision_id: data.id,
         user_id: user.id
      }, { onConflict: 'decision_id,user_id' });

      if (memberError) {
        console.error("Member join failed:", memberError);
        throw new Error("Group created, but couldn't join you to it: " + memberError.message);
      }

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert(
        "Group Created!",
        `Share this code with your friends: ${code}`,
        [
          { 
            text: "Copy & Continue", 
            onPress: () => {
               Clipboard.setString(code);
               router.push({
                 pathname: "/group_decision",
                 params: { 
                   decisionId: data.id,
                   question: question,
                   groupName: groupName,
                   code: code
                 }
               });
            }
          }
        ]
      );
      fetchActiveGroups(); // refresh list
    } catch (err: any) {
      Alert.alert("Error", err.message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleJoinGroup = async () => {
    if (joinCode.length !== 6) {
      Alert.alert("Invalid Code", "Please enter a 6-digit code.");
      return;
    }

    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from('decisions')
        .select('*')
        .filter('description', 'ilike', `%CODE: ${joinCode}%`)
        .single();

      if (error || !data) {
        Alert.alert("Group Not Found", "Check the code and try again.");
        return;
      }

      const [actualQuestion] = data.description.split(' | CODE: ');

      // Add as a member if not already joined
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        await supabase.from('group_members').upsert({
           decision_id: data.id,
           user_id: user.id
        });
      }

      router.push({
        pathname: "/group_decision",
        params: { 
          decisionId: data.id,
          question: actualQuestion,
          groupName: data.title,
          code: joinCode
        }
      });

    } catch (err: any) {
      Alert.alert("Error", err.message);
    } finally {
      setIsLoading(false);
    }
  };

  const navigateToGroup = (group: any) => {
    const [actualQuestion, codePart] = group.description.split(' | CODE: ');
    const code = codePart?.replace('CODE: ', '') || "N/A";
    
    router.push({
      pathname: "/group_decision",
      params: { 
        decisionId: group.id,
        question: actualQuestion,
        groupName: group.title,
        code: code
      }
    });
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Feather name="chevron-left" size={22} color="#3B82F6" />
        </TouchableOpacity>
        <View style={styles.headerTitleContainer}>
          <Text style={styles.headerTitle}>Group Decision</Text>
          <Text style={styles.headerSubtitle}>Collaborate with your team</Text>
        </View>
        <View style={{ width: 42 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>

        <Animated.View entering={FadeInDown.duration(600)} style={styles.hero}>
           <MaterialCommunityIcons name="account-group" size={80} color="#3B82F6" />
           <Text style={styles.heroTitle}>Team Consensus</Text>
           <Text style={styles.heroSubtitle}>Collaborate with friends to make the best group choice</Text>
        </Animated.View>

        {!showCreate && !showJoin && (
          <View style={styles.optionsGrid}>
             <TouchableOpacity 
               style={[styles.optionCard, { backgroundColor: '#3B82F6' }]} 
               onPress={() => { setShowCreate(true); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); }}
             >
                <Ionicons name="add-circle" size={32} color="#FFF" />
                <Text style={styles.optionCardTitle}>Create Group</Text>
                <Text style={styles.optionCardDesc}>Start a new decision and invite members</Text>
             </TouchableOpacity>

             <TouchableOpacity 
               style={[styles.optionCard, { backgroundColor: '#FFF', borderWidth: 1, borderColor: '#E5E7EB' }]} 
               onPress={() => { setShowJoin(true); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); }}
             >
                <Ionicons name="keypad" size={32} color="#3B82F6" />
                <Text style={[styles.optionCardTitle, { color: '#1F2937' }]}>Join via Code</Text>
                <Text style={[styles.optionCardDesc, { color: '#6B7280' }]}>Enter a 6-digit code to join a session</Text>
             </TouchableOpacity>

              {activeGroups.length > 0 && (
                <View style={styles.recentSection}>
                  <Text style={styles.recentTitle}>Your Active Sessions</Text>
                  {activeGroups.map((group, idx) => {
                    const isExpired = group.expires_at && new Date(group.expires_at) < new Date();
                    return (
                      <TouchableOpacity 
                        key={group.id} 
                        style={[styles.recentCard, isExpired && { opacity: 0.6 }]}
                        onPress={() => navigateToGroup(group)}
                      >
                        <View style={styles.recentCardIcon}>
                           <MaterialCommunityIcons 
                             name={isExpired ? "clock-alert-outline" : "circle-double"} 
                             size={20} 
                             color={isExpired ? "#94A3B8" : "#3B82F6"} 
                           />
                        </View>
                        <View style={{ flex: 1 }}>
                           <Text style={styles.recentGroupName}>{group.title}</Text>
                           <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                              <Text style={styles.recentGroupDate}>{new Date(group.created_at).toLocaleDateString()}</Text>
                              {group.status && (
                                <View style={[styles.statusTag, { backgroundColor: group.status === 'active' ? '#DCFCE7' : '#FEE2E2' }]}>
                                  <Text style={[styles.statusTagText, { color: group.status === 'active' ? '#166534' : '#991B1B' }]}>
                                    {group.status.toUpperCase()}
                                  </Text>
                                </View>
                              )}
                           </View>
                        </View>
                        <Feather name="arrow-right" size={18} color="#94A3B8" />
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
          </View>
        )}

        {showCreate && (
          <Animated.View entering={FadeInUp} style={styles.formCard}>
             <Text style={styles.formTitle}>Create New Session</Text>
             
             <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Group Name</Text>
                <TextInput 
                  style={styles.input}
                  placeholder="e.g., Saturday Night Crew"
                  placeholderTextColor="#94A3B8"
                  value={groupName}
                  onChangeText={setGroupName}
                />
             </View>

             <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>The Big Question</Text>
                <TextInput 
                  style={[styles.input, { height: 100 }]}
                  placeholder="e.g., Which restaurant should we visit?"
                  placeholderTextColor="#94A3B8"
                  multiline
                  value={question}
                  onChangeText={setQuestion}
                />
             </View>

             <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Session Duration</Text>
                <View style={styles.durationRow}>
                   {["10m", "1h", "24h", "custom"].map((d) => (
                      <TouchableOpacity 
                        key={d} 
                        style={[styles.durationChip, duration === d && styles.durationChipActive]}
                        onPress={() => setDuration(d)}
                      >
                         <Text style={[styles.durationText, duration === d && styles.durationTextActive]}>
                            {d === "10m" ? "10 Min" : d === "1h" ? "1 Hour" : d === "24h" ? "1 Day" : "Custom"}
                         </Text>
                      </TouchableOpacity>
                   ))}
                </View>

                {duration === "custom" && (
                   <View style={styles.customInputContainer}>
                      <TextInput 
                        style={styles.customTimeInput}
                        placeholder="Minutes (e.g. 45)"
                        placeholderTextColor="#94A3B8"
                        keyboardType="numeric"
                        value={customMinutes}
                        onChangeText={setCustomMinutes}
                        autoFocus
                      />
                      <Text style={styles.inputUnit}>mins</Text>
                   </View>
                )}
             </View>

             <View style={styles.inputGroup}>
                <View style={{ flexDirection: 'row', gap: 12 }}>
                   <View style={{ flex: 1 }}>
                      <Text style={styles.inputLabel}>Budget (PHP)</Text>
                      <TextInput 
                        style={styles.input} 
                        placeholder="e.g. 500" 
                        placeholderTextColor="#94A3B8"
                        keyboardType="numeric"
                        value={groupBudget}
                        onChangeText={setGroupBudget}
                      />
                   </View>
                   <View style={{ flex: 1 }}>
                      <Text style={styles.inputLabel}>Activity Time</Text>
                      <TextInput 
                        style={styles.input} 
                        placeholder="e.g. 2 hrs"
                        placeholderTextColor="#94A3B8"
                        value={groupTime}
                        onChangeText={setGroupTime}
                      />
                   </View>
                </View>
             </View>

             <TouchableOpacity 
               style={styles.submitButton}
               onPress={handeCreateGroup}
               disabled={isLoading}
             >
                <Text style={styles.submitButtonText}>{isLoading ? "Creating..." : "Generate Join Code"}</Text>
             </TouchableOpacity>

             <TouchableOpacity style={styles.cancelButton} onPress={() => setShowCreate(false)}>
                <Text style={styles.cancelButtonText}>Cancel</Text>
             </TouchableOpacity>
          </Animated.View>
        )}

        {showJoin && (
          <Animated.View entering={FadeInUp} style={styles.formCard}>
             <Text style={styles.formTitle}>Join Session</Text>
             <Text style={styles.formSubtitle}>Enter the 6-digit code provided by the host</Text>
             
             <View style={styles.inputGroup}>
                <TextInput 
                  style={[styles.input, styles.codeInput]}
                  placeholder="000000"
                  placeholderTextColor="#CBD5E1"
                  keyboardType="numeric"
                  maxLength={6}
                  value={joinCode}
                  onChangeText={setJoinCode}
                />
             </View>

             <TouchableOpacity 
               style={styles.submitButton}
               onPress={handleJoinGroup}
               disabled={isLoading}
             >
                <Text style={styles.submitButtonText}>{isLoading ? "Joining..." : "Join Group"}</Text>
             </TouchableOpacity>

             <TouchableOpacity style={styles.cancelButton} onPress={() => setShowJoin(false)}>
                <Text style={styles.cancelButtonText}>Cancel</Text>
             </TouchableOpacity>
          </Animated.View>
        )}

      </ScrollView>
      <BottomNav />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#F0F9FF' },
  scrollContent: { padding: 20, paddingBottom: 120 },
  durationRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  durationChip: { paddingHorizontal: 12, paddingVertical: 10, borderRadius: 20, backgroundColor: '#F1F5F9', borderWidth: 1, borderColor: '#E2E8F0', marginBottom: 4 },
  durationChipActive: { backgroundColor: '#3B82F6', borderColor: '#3B82F6' },
  durationText: { fontSize: 13, color: '#64748B', fontWeight: '600' },
  durationTextActive: { color: '#FFF' },
  customInputContainer: { flexDirection: 'row', alignItems: 'center', marginTop: 12, backgroundColor: '#FFF', paddingHorizontal: 16, paddingVertical: 10, borderRadius: 16, borderWidth: 1, borderColor: '#3B82F6' },
  customTimeInput: { flex: 1, fontSize: 14, fontWeight: '600', color: '#1E293B' },
  inputUnit: { fontSize: 12, fontWeight: 'bold', color: '#3B82F6', marginLeft: 8 },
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
  hero: { alignItems: 'center', marginBottom: 48 },
  heroTitle: { fontSize: 32, fontWeight: '900', color: '#1E293B', marginTop: 16 },
  heroSubtitle: { fontSize: 16, color: '#64748B', textAlign: 'center', marginTop: 8, paddingHorizontal: 20 },
  optionsGrid: { gap: 20 },
  optionCard: { padding: 24, borderRadius: 24, shadowColor: '#000', shadowOpacity: 0.1, shadowRadius: 10, elevation: 4 },
  optionCardTitle: { color: '#FFF', fontSize: 20, fontWeight: 'bold', marginTop: 16 },
  optionCardDesc: { color: 'rgba(255,255,255,0.8)', fontSize: 14, marginTop: 4 },
  formCard: { backgroundColor: '#FFF', borderRadius: 32, padding: 32, shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 20, elevation: 5 },
  formTitle: { fontSize: 24, fontWeight: 'bold', color: '#1E293B', marginBottom: 8 },
  formSubtitle: { fontSize: 14, color: '#64748B', marginBottom: 24 },
  inputGroup: { marginBottom: 20 },
  inputLabel: { fontSize: 14, fontWeight: '600', color: '#475569', marginBottom: 8 },
  input: { backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 16, padding: 16, fontSize: 16, color: '#1E293B' },
  codeInput: { textAlign: 'center', fontSize: 32, fontWeight: '900', letterSpacing: 8 },
  submitButton: { backgroundColor: '#3B82F6', height: 64, borderRadius: 20, justifyContent: 'center', alignItems: 'center', marginTop: 12 },
  submitButtonText: { color: '#FFF', fontSize: 18, fontWeight: 'bold' },
  cancelButton: { padding: 16, alignItems: 'center', marginTop: 8 },
  cancelButtonText: { color: '#64748B', fontWeight: '500' },
  recentSection: { marginTop: 24 },
  recentTitle: { fontSize: 14, fontWeight: '900', color: '#64748B', marginBottom: 16, letterSpacing: 1, textTransform: 'uppercase' },
  recentCard: { backgroundColor: '#FFF', padding: 16, borderRadius: 20, flexDirection: 'row', alignItems: 'center', marginBottom: 12, borderWidth: 1, borderColor: '#F1F5F9' },
  recentCardIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: '#EFF6FF', justifyContent: 'center', alignItems: 'center', marginRight: 16 },
  recentGroupName: { fontSize: 16, fontWeight: '700', color: '#1E293B' },
  recentGroupDate: { fontSize: 12, color: '#94A3B8', marginTop: 2 },
  statusTag: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, marginTop: 2 },
  statusTagText: { fontSize: 9, fontWeight: '800' },
});
