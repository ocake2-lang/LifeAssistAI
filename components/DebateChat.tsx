import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  FlatList,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../supabase';
import { Feather, Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import Animated, { FadeInUp } from 'react-native-reanimated';
import { GoogleGenerativeAI } from '@google/generative-ai';

const API_KEY = process.env.EXPO_PUBLIC_GEMINI_API_KEY || '';
const genAI = new GoogleGenerativeAI(API_KEY);

interface Message {
  id: string;
  message: string;
  user_name: string;
  user_id: string;
  is_ai: boolean;
  created_at: string;
}

export default function DebateChat({ decisionId, userId }: { decisionId: string, userId: string }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [isAiThinking, setIsAiThinking] = useState(false);
  const flatListRef = useRef<FlatList>(null);
  const insets = useSafeAreaInsets();

  useEffect(() => {
    fetchMessages();
    const sub = subscribeToMessages();
    return () => {
      if (sub) sub.unsubscribe();
    };
  }, [decisionId]);

  const fetchMessages = async () => {
    const { data, error } = await supabase
      .from('group_messages')
      .select('*')
      .eq('decision_id', decisionId)
      .order('created_at', { ascending: true });

    if (!error && data) {
      setMessages(data);
      // Scroll to bottom after loading history
      setTimeout(() => flatListRef.current?.scrollToEnd({ animated: false }), 100);
    }
    setLoading(false);
  };

  const subscribeToMessages = () => {
    return supabase
      .channel(`chat-${decisionId}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'group_messages',
        filter: `decision_id=eq.${decisionId}`
      }, (payload) => {
        const newMsg = payload.new as Message;
        setMessages(prev => {
          if (prev.some(m => m.id === newMsg.id)) return prev;
          return [...prev, newMsg];
        });
      })
      .subscribe();
  };

  const sendMessage = async () => {
    const tempInput = input.trim();
    if (!tempInput) return;

    // Clear input instantly
    setInput('');

    const { data: { user } } = await supabase.auth.getUser();
    const senderName = user?.email?.split('@')[0] || 'Member';

    // Optimistic update: add message to UI immediately so sender doesn't wait
    const optimisticMsg: Message = {
      id: `optimistic-${Date.now()}`,
      message: tempInput,
      user_name: senderName,
      user_id: userId,
      is_ai: false,
      created_at: new Date().toISOString(),
    };
    setMessages(prev => [...prev, optimisticMsg]);
    setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 50);

    // Insert to DB — the realtime sub will receive this back and deduplicate by real ID
    const { data: inserted, error } = await supabase.from('group_messages').insert({
      decision_id: decisionId,
      user_id: userId,
      user_name: senderName,
      message: tempInput
    }).select().single();

    if (!error && inserted) {
      // Replace the optimistic message with the real one from DB
      setMessages(prev =>
        prev.map(m => m.id === optimisticMsg.id ? inserted as Message : m)
      );
    }
  };

  const triggerAIHelp = async () => {
    if (isAiThinking) return;
    setIsAiThinking(true);

    try {
      const model = genAI.getGenerativeModel({ model: "gemini-3.1-flash-lite-preview" });
      const historyText = messages.slice(-10).map(m => `${m.user_name}: ${m.message}`).join('\n');

      const prompt = `
        You are a helpful AI assistant in a group decision chat.
        The group is trying to choose an option but they can't decide and have asked for your help.
        Recent chat history:
        ${historyText}

        Task: 
        1. Briefly summarize the current options being discussed.
        2. Propose a compromise or recommend the best option based on the group's preferences.
        3. Be concise, helpful, and objective (2-3 sentences).
        4. Help the group reach a consensus smoothly.
      `;

      const result = await model.generateContent(prompt);
      const aiResponse = result.response.text();

      await supabase.from('group_messages').insert({
        decision_id: decisionId,
        message: aiResponse,
        user_name: 'AI Assistant',
        is_ai: true
      });
    } catch (err) {
      console.error("AI Chat Error:", err);
    } finally {
      setIsAiThinking(false);
    }
  };

  const renderItem = ({ item }: { item: Message }) => {
    const isMe = item.user_id === userId;
    return (
      <View style={[styles.msgContainer, isMe ? styles.msgMe : item.is_ai ? styles.msgAi : styles.msgOther]}>
        {!isMe && <Text style={styles.userName}>{item.user_name}</Text>}
        <Text style={[styles.msgText, isMe && styles.msgTextMe]}>{item.message}</Text>
        <Text style={styles.msgTime}>{new Date(item.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</Text>
      </View>
    );
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={Platform.OS === "ios" ? 100 : 0}
      style={styles.container}
    >
      <View style={styles.header}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <MaterialCommunityIcons name="chat-processing-outline" size={20} color="#3B82F6" />
          <Text style={styles.headerTitle}>Live Chat</Text>
          {isAiThinking && <ActivityIndicator size="small" color="#3B82F6" style={{ marginLeft: 8 }} />}
        </View>
        <TouchableOpacity 
          style={styles.aiHelpBtn}
          onPress={triggerAIHelp}
          disabled={isAiThinking}
        >
          <Ionicons name="sparkles" size={14} color="#FFF" />
          <Text style={styles.aiHelpBtnText}>Can't Decide?</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <ActivityIndicator style={{ flex: 1 }} color="#3B82F6" />
      ) : (
        <FlatList
          ref={flatListRef}
          data={messages}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          contentContainerStyle={styles.listContent}
          onContentSizeChange={() => flatListRef.current?.scrollToEnd({ animated: true })}
        />
      )}

      <View style={[styles.inputArea, { paddingBottom: Math.max(insets.bottom, 16) }]}>
        <TextInput
          style={styles.textInput}
          placeholder="Share your thoughts..."
          value={input}
          onChangeText={setInput}
          multiline
        />
        <TouchableOpacity style={styles.sendButton} onPress={sendMessage}>
          <Ionicons name="send" size={20} color="#FFF" />
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FFF', borderTopLeftRadius: 32, borderTopRightRadius: 32, overflow: 'hidden', elevation: 10, shadowColor: '#000', shadowOpacity: 0.1, shadowRadius: 10 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 20, borderBottomWidth: 1, borderBottomColor: '#F1F5F9' },
  headerTitle: { fontSize: 16, fontWeight: 'bold', color: '#1E293B', marginLeft: 10 },
  aiHelpBtn: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#F59E0B', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, gap: 4 },
  aiHelpBtnText: { color: '#FFF', fontSize: 12, fontWeight: 'bold' },
  listContent: { padding: 20, paddingBottom: 40 },
  msgContainer: { maxWidth: '85%', padding: 14, borderRadius: 20, marginBottom: 16 },
  msgMe: { alignSelf: 'flex-end', backgroundColor: '#3B82F6', borderBottomRightRadius: 4 },
  msgOther: { alignSelf: 'flex-start', backgroundColor: '#F1F5F9', borderBottomLeftRadius: 4 },
  msgAi: { alignSelf: 'flex-start', backgroundColor: '#FEF3C7', borderLeftWidth: 4, borderLeftColor: '#F59E0B' },
  userName: { fontSize: 11, fontWeight: 'bold', color: '#64748B', marginBottom: 4, textTransform: 'uppercase' },
  msgText: { fontSize: 14, color: '#1E293B', lineHeight: 20 },
  msgTextMe: { color: '#FFF' },
  msgTime: { fontSize: 9, color: 'rgba(0,0,0,0.4)', marginTop: 4, textAlign: 'right' },
  inputArea: { flexDirection: 'row', padding: 16, alignItems: 'center', borderTopWidth: 1, borderTopColor: '#F1F5F9', backgroundColor: '#FFF' },
  textInput: { flex: 1, backgroundColor: '#F8FAFC', borderRadius: 20, paddingHorizontal: 16, paddingVertical: 10, marginRight: 12, maxHeight: 100 },
  sendButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#3B82F6', justifyContent: 'center', alignItems: 'center' },
});
