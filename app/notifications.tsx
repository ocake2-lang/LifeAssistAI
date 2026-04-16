import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Alert,
  Platform,
  TextInput
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Feather, Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import Animated, { FadeInDown, Layout } from 'react-native-reanimated';
import { supabase } from '../supabase';
import * as Haptics from 'expo-haptics';
import BottomNav from '../components/BottomNav';

interface Notification {
  id: string;
  title: string;
  message: string;
  type: string;
  related_id?: string;
  is_read: boolean;
  created_at: string;
}

export default function NotificationsScreen() {
  const router = useRouter();
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  useEffect(() => {
    fetchNotifications();
  }, []);

  const fetchNotifications = async () => {
    try {
      setIsLoading(true);
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const { data, error } = await supabase
        .from('notifications')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });

      if (error) throw error;
      setNotifications(data || []);
    } catch (error) {
      console.error('Error fetching notifications:', error);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  const markAsRead = async (id: string) => {
    try {
      const { error } = await supabase
        .from('notifications')
        .update({ is_read: true })
        .eq('id', id);

      if (error) throw error;
      setNotifications(prev =>
        prev.map(n => n.id === id ? { ...n, is_read: true } : n)
      );
    } catch (error) {
      console.error('Error marking notification as read:', error);
    }
  };

  const markAllAsRead = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const { error } = await supabase
        .from('notifications')
        .update({ is_read: true })
        .eq('user_id', user.id)
        .eq('is_read', false);

      if (error) throw error;
      setNotifications(prev => prev.map(n => ({ ...n, is_read: true })));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (error) {
      console.error('Error marking all as read:', error);
    }
  };

  const handleAction = async (notification: Notification) => {
    markAsRead(notification.id);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

    if (notification.type === 'group_invite') {
      try {
        // 1. Fetch the decision details
        const { data: decision, error } = await supabase
          .from('decisions')
          .select('id, title, description')
          .eq('id', notification.related_id)
          .single();

        if (error || !decision) {
          Alert.alert('Session Unavailable', 'This voting session may have expired or been removed.');
          return;
        }

        // 2. Extract question and join code from the description
        const [actualQuestion, codePart] = (decision.description || '').split(' | CODE: ');
        const code = codePart || 'N/A';

        // 3. Join as a group member (upsert = safe if already joined)
        const { data: { user } } = await supabase.auth.getUser();
        if (user) {
          await supabase.from('group_members').upsert(
            { decision_id: decision.id, user_id: user.id },
            { onConflict: 'decision_id,user_id' }
          );
        }

        // 4. Navigate straight into the voting session
        router.push({
          pathname: '/group_decision' as any,
          params: {
            decisionId: decision.id,
            question: actualQuestion || decision.title,
            groupName: decision.title,
            code,
          },
        });
      } catch (err: any) {
        console.error('Accept invite error:', err);
        Alert.alert('Error', err.message || 'Could not join the session.');
      }
    } else if (notification.type === 'decision_made' || notification.type === 'options_ready') {
      router.push({
        pathname: '/group_decision' as any,
        params: { decisionId: notification.related_id, mode: 'group' }
      });
    }
  };

  const declineInvite = async (notification: Notification) => {
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      
      // 1. Mark notification as read
      await markAsRead(notification.id);
      
      // 2. Remove from group_members if present
      const { data: { user } } = await supabase.auth.getUser();
      if (user && notification.related_id) {
        await supabase
          .from('group_members')
          .delete()
          .eq('decision_id', notification.related_id)
          .eq('user_id', user.id);
      }
      
      Alert.alert('Invite Declined', 'You have declined the invitation to join this group.');
    } catch (error) {
      console.error('Decline invite error:', error);
    }
  };

  const onRefresh = () => {
    setIsRefreshing(true);
    fetchNotifications();
  };

  const getNotificationIcon = (type: string) => {
    switch (type) {
      case 'group_invite':
        return { name: 'people-outline' as any, color: '#3B82F6', bgColor: '#EFF6FF' };
      case 'decision_made':
        return { name: 'checkmark-circle-outline' as any, color: '#10B981', bgColor: '#F0FDF4' };
      default:
        return { name: 'notifications-outline' as any, color: '#6B7280', bgColor: '#F9FAFB' };
    }
  };

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    const now = new Date();
    const diff = now.getTime() - date.getTime();

    if (diff < 60000) return 'Just now';
    if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
    if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
    return date.toLocaleDateString();
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => router.replace('/AskQuestion' as any)}
          style={styles.backButton}
        >
          <Feather name="chevron-left" size={24} color="#374151" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Notification</Text>
        <TouchableOpacity style={styles.moreButton} onPress={markAllAsRead}>
          <Text style={styles.markAllText}>Mark all as read</Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} />
        }
      >
        {isLoading && !isRefreshing ? (
          <View style={styles.centerContainer}>
            <ActivityIndicator size="large" color="#3B82F6" />
          </View>
        ) : notifications.length === 0 ? (
          <View style={styles.emptyContainer}>
            <View style={styles.emptyIconCircle}>
              <Ionicons name="notifications-off-outline" size={64} color="#CBD5E1" />
            </View>
            <Text style={styles.emptyTitle}>All caught up!</Text>
            <Text style={styles.emptySubtitle}>No new notifications for you at the moment.</Text>
          </View>
        ) : (
          <View style={styles.listContainer}>
            {notifications.map((item, index) => {
              const icon = getNotificationIcon(item.type);
              return (
                <TouchableOpacity
                  key={item.id}
                  activeOpacity={0.7}
                  onPress={() => markAsRead(item.id)}
                >
                  <Animated.View
                    entering={FadeInDown.delay(index * 100).duration(400)}
                    layout={Layout.springify()}
                    style={[
                      styles.notificationCard,
                      !item.is_read && styles.unreadCard
                    ]}
                  >
                    <View style={[styles.iconBox, { backgroundColor: icon.bgColor }]}>
                      <Ionicons name={icon.name} size={24} color={icon.color} />
                    </View>
                    <View style={styles.contentBox}>
                      <View style={styles.cardHeader}>
                        <Text style={[styles.cardTitle, !item.is_read && styles.unreadText]}>
                          {item.title}
                        </Text>
                        {!item.is_read && <View style={styles.unreadDot} />}
                      </View>
                      <Text style={styles.cardMessage}>{item.message}</Text>
                      <View style={styles.cardFooter}>
                        <Text style={styles.cardTime}>{formatDate(item.created_at)}</Text>

                        {(item.type === 'group_invite' || item.type === 'options_ready' || item.type === 'decision_made') && (
                          <View style={styles.cardActionRow}>
                            {item.type === 'group_invite' && (
                              <TouchableOpacity
                                style={[styles.declineBtn, item.is_read && styles.disabledBtn]}
                                onPress={() => declineInvite(item)}
                                disabled={item.is_read}
                              >
                                <Text style={styles.declineBtnText}>Decline</Text>
                              </TouchableOpacity>
                            )}
                            <TouchableOpacity
                              style={[styles.actionBtn, item.is_read && styles.disabledBtn]}
                              onPress={() => handleAction(item)}
                              disabled={item.is_read}
                            >
                              <Text style={styles.actionBtnText}>
                                {item.is_read ? 'Handled' :
                                  item.type === 'group_invite' ? 'Accept' :
                                  item.type === 'options_ready' ? 'Vote Now' : 'View Winner'}
                              </Text>
                              {!item.is_read && <Feather name="arrow-right" size={14} color="#FFF" />}
                            </TouchableOpacity>
                          </View>
                        )}
                      </View>
                    </View>
                  </Animated.View>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </ScrollView>

      <BottomNav />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: Platform.OS === 'ios' ? 12 : 36,
    paddingBottom: 16,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  backButton: {
    padding: 8,
    backgroundColor: '#F1F5F9',
    borderRadius: 12,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#1E293B',
  },
  moreButton: {
    padding: 8,
  },
  scrollContent: {
    padding: 20,
    paddingBottom: 100,
  },
  centerContainer: {
    marginTop: 100,
    alignItems: 'center',
  },
  emptyContainer: {
    marginTop: 100,
    alignItems: 'center',
  },
  emptyIconCircle: {
    width: 120,
    height: 120,
    borderRadius: 60,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#334155',
    marginBottom: 8,
  },
  emptySubtitle: {
    fontSize: 14,
    color: '#64748B',
    textAlign: 'center',
    lineHeight: 20,
  },
  listContainer: {
    gap: 12,
  },
  notificationCard: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    padding: 16,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#F1F5F9',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.02,
    shadowRadius: 8,
    elevation: 2,
  },
  unreadCard: {
    backgroundColor: '#F0F9FF',
    borderColor: '#BAE6FD',
  },
  iconBox: {
    width: 48,
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 16,
  },
  contentBox: {
    flex: 1,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: '#1E293B',
  },
  unreadText: {
    color: '#0369A1',
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#3B82F6',
  },
  cardMessage: {
    fontSize: 13,
    color: '#64748B',
    lineHeight: 18,
    marginBottom: 8,
  },
  cardTime: {
    fontSize: 11,
    color: '#94A3B8',
  },
  markAllText: {
    fontSize: 12,
    color: '#3B82F6',
    fontWeight: '600',
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
  },
  cardActionRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  actionBtn: {
    backgroundColor: '#3B82F6',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    gap: 6,
    shadowColor: '#3B82F6',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
  },
  actionBtnText: {
    color: '#FFF',
    fontSize: 12,
    fontWeight: 'bold',
  },
  declineBtn: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  declineBtnText: {
    color: '#64748B',
    fontSize: 12,
    fontWeight: '600',
  },
  disabledBtn: {
    opacity: 0.5,
    backgroundColor: '#F1F5F9',
    borderColor: '#E2E8F0',
    shadowOpacity: 0,
    elevation: 0,
  }
});
