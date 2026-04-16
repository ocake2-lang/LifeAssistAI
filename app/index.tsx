import React, { useEffect } from 'react';
import { router } from 'expo-router';
import { View, Text, StyleSheet, Dimensions, Image } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  withRepeat,
  withDelay,
  Easing,
} from 'react-native-reanimated';
import { MaterialCommunityIcons, Ionicons } from '@expo/vector-icons';

const { width, height } = Dimensions.get('window');
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const Dot = ({ delay }: { delay: number }) => {
  const scale = useSharedValue(1);
  const opacity = useSharedValue(0.5);

  useEffect(() => {
    scale.value = withDelay(
      delay,
      withRepeat(
        withTiming(1.2, { duration: 500, easing: Easing.inOut(Easing.ease) }),
        -1,
        true
      )
    );
    opacity.value = withDelay(
      delay,
      withRepeat(
        withTiming(1, { duration: 500, easing: Easing.inOut(Easing.ease) }),
        -1,
        true
      )
    );
  }, [delay]);

  const style = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
    opacity: opacity.value,
  }));

  return <Animated.View style={[styles.dot, style]} />;
};

export default function Splash() {
  const logoScale = useSharedValue(0);
  const logoRotate = useSharedValue(-180);
  const insets = useSafeAreaInsets();

  const sparklesOpacity = useSharedValue(0);

  const titleOpacity = useSharedValue(0);
  const titleY = useSharedValue(20);

  const dotsContainerOpacity = useSharedValue(0);

  const geminiOpacity = useSharedValue(0);

  useEffect(() => {

    logoScale.value = withSpring(1, { stiffness: 200, damping: 15 });
    logoRotate.value = withSpring(0, { stiffness: 200, damping: 15 });


    sparklesOpacity.value = withRepeat(
      withTiming(1, { duration: 750, easing: Easing.inOut(Easing.ease) }),
      -1,
      true
    );


    titleOpacity.value = withDelay(300, withTiming(1, { duration: 800 }));
    titleY.value = withDelay(300, withTiming(0, { duration: 800 }));


    dotsContainerOpacity.value = withDelay(800, withTiming(1, { duration: 500 }));


    geminiOpacity.value = withDelay(1200, withTiming(1, { duration: 800 }));


    const timer = setTimeout(() => {
      router.replace('/login');
    }, 5000);

    return () => clearTimeout(timer);
  }, []);

  const logoStyle = useAnimatedStyle(() => ({
    transform: [
      { scale: logoScale.value },
      { rotate: `${logoRotate.value}deg` }
    ],
  }));

  const sparklesStyle = useAnimatedStyle(() => ({
    opacity: sparklesOpacity.value,
    position: 'absolute',
    top: -12,
    right: -12,
  }));

  const titleStyle = useAnimatedStyle(() => ({
    opacity: titleOpacity.value,
    transform: [{ translateY: titleY.value }],
  }));

  const dotsContainerStyle = useAnimatedStyle(() => ({
    opacity: dotsContainerOpacity.value,
  }));

  const geminiStyle = useAnimatedStyle(() => ({
    opacity: geminiOpacity.value,
  }));

  return (
    <LinearGradient
      colors={['#f0f9ff', '#eff6ff', '#ecfeff']}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={styles.container}
    >
      <View style={styles.content}>
        {/* Animated Logo */}
        <Animated.View style={[styles.logoContainerWrapper, logoStyle]}>
          <Image
            source={require('../assets/images/icon.png')}
            style={styles.mainLogo}
          />
        </Animated.View>

        {/* App Name */}
        <Animated.View style={[styles.textContainer, titleStyle]}>
          <Text style={styles.title}>Life Assist AI</Text>
          <Text style={styles.subtitle}>Your intelligent decision companion</Text>
        </Animated.View>

        {/* Loading Indicator */}
        <Animated.View style={[styles.loadingContainer, dotsContainerStyle]}>
          {[0, 200, 400].map((delay, index) => (
            <Dot key={index} delay={delay} />
          ))}
        </Animated.View>
      </View>

      {/* Powered by Gemini */}
      <Animated.View style={[styles.geminiContainer, geminiStyle, { bottom: insets.bottom + 20 }]}>
        <Text style={styles.geminiText}>Powered by</Text>
        <View style={styles.geminiBrand}>
          <Text style={styles.geminiName}>Gemini</Text>
          <Ionicons name="sparkles" size={14} color="#60a5fa" style={styles.geminiIcon} />
        </View>
      </Animated.View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    alignItems: 'center',
  },
  logoContainerWrapper: {
    marginBottom: 32,
  },
  mainLogo: {
    width: 144,
    height: 144,
    borderRadius: 32,
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 10,
    },
    shadowOpacity: 0.15,
    shadowRadius: 15,
  },
  textContainer: {
    alignItems: 'center',
  },
  title: {
    fontSize: 48,
    fontWeight: '600',
    color: '#1f2937',
    marginBottom: 12,
  },
  subtitle: {
    fontSize: 18,
    color: '#4b5563',
  },
  loadingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 48,
  },
  dot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#60a5fa',
    marginHorizontal: 4,
  },
  geminiContainer: {
    position: 'absolute',
    bottom: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  geminiText: {
    fontSize: 12,
    color: '#9ca3af',
    fontWeight: '500',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  geminiBrand: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  geminiName: {
    fontSize: 18,
    fontWeight: '700',
    color: '#4b5563',
  },
  geminiIcon: {
    marginLeft: 4,
  },
});
