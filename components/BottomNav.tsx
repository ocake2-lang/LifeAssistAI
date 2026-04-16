import React, { useEffect } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Dimensions, Platform } from 'react-native';
import { useRouter, usePathname } from 'expo-router';
import { Ionicons, Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring
} from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { supabase } from '../supabase';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const { width } = Dimensions.get('window');
const AnimatedGradient = Animated.createAnimatedComponent(LinearGradient);

const navItems = [
  { path: '/AskQuestion', params: { mode: 'solo' }, label: 'Decide', icon: 'sparkles-outline', activeIcon: 'sparkles', iconFamily: 'Ionicons' },
  { path: '/group_lobby', label: 'Group', icon: 'people-outline', activeIcon: 'people', iconFamily: 'Ionicons' },
  { path: '/history', label: 'History', icon: 'time-outline', activeIcon: 'time', iconFamily: 'Ionicons' },
  { path: '/profile', label: 'Profile', icon: 'person-outline', activeIcon: 'person', iconFamily: 'Ionicons' },
];

export default function BottomNav() {
  const router = useRouter();
  const pathname = usePathname();
  const [unreadCount, setUnreadCount] = React.useState(0);
  const insets = useSafeAreaInsets();

  // Without side padding, we span the full width of the screen constraint.
  const HORIZONTAL_PADDING = 8;
  const tabWidth = (width - (HORIZONTAL_PADDING * 2)) / navItems.length;
  const translateX = useSharedValue(0);

  useEffect(() => {
    const activeIndex = navItems.findIndex(item => {
      const isPathMatch = pathname === item.path || pathname.startsWith(item.path);
      const isParamMatch = item.params ? (router as any).query?.mode === item.params.mode : true;
      const isFallbackMatch = (item.path === '/AskQuestion' && pathname.startsWith('/AddPreferences'));
      return isPathMatch && (item.params ? true : true) || isFallbackMatch;
    });
    // Actually simpler logic for mode-switching:
    let finalIdx = -1;
    if (pathname.includes('/AskQuestion') || pathname.includes('/AddPreferences')) {
      // In AskQuestion/AddPreferences, we check the query for mode
      const currentMode = (router as any).query?.mode;
      finalIdx = navItems.findIndex(item => item.path === '/AskQuestion' && item.params?.mode === currentMode);
      if (finalIdx === -1) finalIdx = navItems.findIndex(item => item.path === '/AskQuestion'); // fallback to first
    } else {
      finalIdx = navItems.findIndex(item => {
        const isPathMatch = item.path === pathname || pathname.startsWith(item.path);
        const isGroupLogic = (item.path === '/group_lobby' && pathname.startsWith('/group_decision'));
        return isPathMatch || isGroupLogic;
      });
    }
    if (finalIdx !== -1) {
      translateX.value = withSpring(finalIdx * tabWidth, {
        stiffness: 250,
        damping: 25,
        mass: 1
      });
    }
  }, [pathname, tabWidth]);

  useEffect(() => {
    fetchUnreadCount();
    const subscription = subscribeToNotifications();
    return () => {
      if (subscription) subscription.unsubscribe();
    };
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

  const subscribeToNotifications = () => {
    let timeoutId: any;
    return supabase
      .channel('unread-notifications')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notifications' },
        () => {
          if (timeoutId) clearTimeout(timeoutId);
          timeoutId = setTimeout(() => {
            fetchUnreadCount();
          }, 500);
        }
      )
      .subscribe();
  };

  const animatedIndicatorStyle = useAnimatedStyle(() => {
    return {
      transform: [{ translateX: translateX.value }],
      width: tabWidth,
    };
  });

  const renderIcon = (item: any, active: boolean) => {
    const iconName = active ? item.activeIcon : item.icon;
    const color = active ? '#2563EB' : '#9CA3AF'; // blue-600 vs gray-400

    return (
      <View>
        {item.iconFamily === 'Ionicons' ? (
          <Ionicons name={iconName as any} size={24} color={color} style={styles.iconZ} />
        ) : (
          <Feather name="circle" size={24} color={color} style={styles.iconZ} />
        )}

        {item.hasBadge && unreadCount > 0 && (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{unreadCount > 9 ? '9+' : unreadCount}</Text>
          </View>
        )}
      </View>
    );
  };

  return (
    <View style={[styles.stickyContainer, { paddingBottom: Math.max(insets.bottom, 8) }]}>
      <View style={styles.navWrapper}>

        {/* Animated Active Background */}
        <AnimatedGradient
          colors={['#E0F2FE', '#DBEAFE']} // sky-100 to blue-100
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[styles.activeIndicator, animatedIndicatorStyle, { width: tabWidth - 16 }]}
        />

        {navItems.map((item, index) => {
          const isActive =
            pathname === item.path ||
            pathname.startsWith(item.path) ||
            (item.path === '/group_lobby' && pathname.startsWith('/group_decision')) ||
            (item.path === '/AskQuestion' && pathname.startsWith('/AddPreferences'));

          return (
            <TouchableOpacity
              key={item.path + (item.params?.mode || '')}
              onPress={() => router.push({ pathname: item.path as any, params: item.params as any })}
              style={styles.navItem}
              activeOpacity={0.7}
            >
              {renderIcon(item, isActive)}
              <Text
                style={[
                  styles.navLabel,
                  isActive ? styles.navLabelActive : styles.navLabelInactive
                ]}
              >
                {item.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  stickyContainer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    // paddingBottom is now handled in the component style prop with SafeArea insets
    paddingTop: 0,
    backgroundColor: '#FFFFFF',
    zIndex: 999, // ensures it sits above the screen content
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6',
  },
  navWrapper: {
    flexDirection: 'row',
    paddingVertical: 8,
    position: 'relative',
  },
  activeIndicator: {
    position: 'absolute',
    top: 6,
    bottom: 6,
    left: 0,
    borderRadius: 16,
    zIndex: 0,
    marginHorizontal: 8, // slight inset so the highlight is a pill shape
  },
  navItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
    zIndex: 1,
  },
  iconZ: {
    zIndex: 10,
  },
  navLabel: {
    fontSize: 11,
    marginTop: 4,
    fontWeight: '600',
    zIndex: 10,
  },
  navLabelInactive: {
    color: '#6B7280', // text-gray-500
  },
  navLabelActive: {
    color: '#1D4ED8', // text-blue-700
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -8,
    backgroundColor: '#EF4444',
    borderRadius: 10,
    minWidth: 18,
    height: 18,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 4,
    borderWidth: 2,
    borderColor: '#FFF',
  },
  badgeText: {
    color: '#FFF',
    fontSize: 9,
    fontWeight: 'bold',
  }
});
