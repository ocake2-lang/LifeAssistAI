import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Feather, Ionicons } from '@expo/vector-icons';
import Animated, {
  FadeInDown,
  Layout,
  useAnimatedStyle,
  withSpring,
} from 'react-native-reanimated';
import { submitDecisionVote, calculateConsensus, subscribeToDecisionVotes, Consensus } from '../lib/decisions';

interface DecisionCardProps {
  decision: {
    id: string;
    title: string;
    description: string;
  };
}

const votingOptions = ["Feasible", "Improbable", "Needs More Math"];

export const DecisionCard: React.FC<DecisionCardProps> = ({ decision }) => {
  const [selectedVote, setSelectedVote] = useState<string | null>(null);
  const [consensus, setConsensus] = useState<Consensus>({});
  const [isLoading, setIsLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Fetch initial consensus and subscribe to real-time updates
  useEffect(() => {
    let subscription: any;

    const loadConsensus = async () => {
      try {
        const percentages = await calculateConsensus(decision.id);
        setConsensus(percentages);
      } catch (err) {
        console.error('Failed to load consensus:', err);
      }
    };

    loadConsensus();

    // Set up real-time subscription for votes
    subscription = subscribeToDecisionVotes(decision.id, () => {
      loadConsensus();
    });

    return () => {
      if (subscription) subscription.unsubscribe();
    };
  }, [decision.id]);

  const handleVote = async (choice: string) => {
    if (isLoading) return;
    setIsLoading(true);
    try {
      await submitDecisionVote(decision.id, choice);
      setSelectedVote(choice);
      // Logic for real-time recalculation using the subscription
    } catch (err) {
      console.error('Failed to submit vote:', err);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Animated.View
      entering={FadeInDown.duration(400)}
      layout={Layout.springify()}
      style={styles.container}
    >
      <LinearGradient
        colors={['#FFFFFF', '#F8FAFC']}
        style={styles.card}
      >
        <View style={styles.header}>
          <View style={styles.iconContainer}>
            <Ionicons name="bulb-outline" size={24} color="#3B82F6" />
          </View>
          <View style={styles.titleWrapper}>
            <Text style={styles.title}>{decision.title}</Text>
            <Text style={styles.description}>{decision.description}</Text>
          </View>
        </View>

        <View style={styles.votingContainer}>
          <Text style={styles.sectionTitle}>Cast Your Vote</Text>
          <View style={styles.optionsWrapper}>
            {votingOptions.map((option) => {
              const percentage = consensus[option] || 0;
              const isSelected = selectedVote === option;

              return (
                <TouchableOpacity
                  key={option}
                  style={[
                    styles.optionButton,
                    isSelected && styles.selectedOptionButton
                  ]}
                  onPress={() => handleVote(option)}
                  activeOpacity={0.7}
                  disabled={isLoading}
                >
                  <View style={styles.optionInfo}>
                    <Text style={[
                      styles.optionLabel,
                      isSelected && styles.selectedOptionLabel
                    ]}>
                      {option}
                    </Text>
                    <Text style={styles.percentageText}>{percentage}%</Text>
                  </View>

                  {/* Progressive Bar showing the consensus result */}
                  <View style={styles.progressBarBg}>
                    <Animated.View
                      style={[
                        styles.progressBarFill,
                        { width: `${percentage}%` }
                      ]}
                    />
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        <View style={styles.footer}>
          <Feather name="users" size={14} color="#94A3B8" />
          <Text style={styles.footerText}>Live Group Consensus</Text>
          {isLoading && <ActivityIndicator size="small" color="#3B82F6" style={{ marginLeft: 8 }} />}
        </View>
      </LinearGradient>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginBottom: 20,
    borderRadius: 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 10,
    elevation: 3,
  },
  card: {
    borderRadius: 24,
    padding: 20,
    borderWidth: 1,
    borderColor: '#F1F5F9',
  },
  header: {
    flexDirection: 'row',
    marginBottom: 20,
  },
  iconContainer: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: '#EFF6FF',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16,
  },
  titleWrapper: {
    flex: 1,
  },
  title: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#0F172A',
    marginBottom: 4,
  },
  description: {
    fontSize: 14,
    color: '#64748B',
    lineHeight: 20,
  },
  votingContainer: {
    marginBottom: 16,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#94A3B8',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 12,
  },
  optionsWrapper: {
    gap: 12,
  },
  optionButton: {
    backgroundColor: '#F8FAFC',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  selectedOptionButton: {
    borderColor: '#3B82F6',
    backgroundColor: '#F0F9FF',
  },
  optionInfo: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  optionLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: '#334155',
  },
  selectedOptionLabel: {
    color: '#2563EB',
  },
  percentageText: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#64748B',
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
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
  },
  footerText: {
    fontSize: 12,
    color: '#94A3B8',
    marginLeft: 6,
    fontWeight: '500',
  },
});
