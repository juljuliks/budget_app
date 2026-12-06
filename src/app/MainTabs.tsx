// The two tabs (Статистика, Операции) with their headers and the badge of the unread operations.
import React, { useEffect, useState } from 'react';
import { AppState, View } from 'react-native';
import { BottomTabNavigationProp, createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { HeaderBackground } from '@react-navigation/elements';
import { OperationsScreen } from '@/screens/operations';
import { StatsHome, TrendsButton } from '@/screens/stats';
import { HideAmountsButton } from '@/features/hide-amounts';
import { confirmShowAmounts } from '@/features/app-lock';
import { MenuButton } from '@/features/settings';
import { UpdateHeaderBar } from '@/features/app-update';
import { HistoryIcon, StatsIcon } from '@/shared/ui/icons';
import { colors } from '@/shared/theme/theme';
import { countUnseenTransactions } from '@/db/transactions';
import { onTransactionsChanged } from '@/domain/events';
import { guardLeave, hasLeaveGuard } from '@/shared/navigation/leaveGuard';
import type { TabParamList } from '@/shared/navigation/navigation';
import { font, space } from '@/shared/theme/tokens';

const headerRightStyle = { marginRight: space[16] };
const statsHeaderRight = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: space[14] };
const Tab = createBottomTabNavigator<TabParamList>();

/** Unread (not yet opened) transactions for the tab badge; refreshed on any data change. */
function useUnseenCount(): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const load = () => {
      countUnseenTransactions()
        .then(setCount)
        .catch((e) => console.error('unseen count failed', e));
    };
    load();
    const off = onTransactionsChanged(load);
    // SMS processed while the app was in background
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') load();
    });
    return () => {
      off();
      sub.remove();
    };
  }, []);
  return count;
}

export default function MainTabs() {
  const unseen = useUnseenCount();
  return (
    <>
      {/* the app always opens on the transactions; the menu ⋮ (Категории, Мерчанты, Настройки) sits in the tab headers */}
      <Tab.Navigator
        initialRouteName="Transactions"
        screenOptions={{
          tabBarActiveTintColor: colors.accent,
          tabBarInactiveTintColor: colors.muted,
          // the label right under the icon, with room below it (the default leaves the labels at the very bottom)
          tabBarStyle: { height: 64, paddingTop: space[6], paddingBottom: space[10] },
          tabBarIconStyle: { marginBottom: -2 },
          tabBarLabelStyle: { fontSize: font.caption },
          // the update downloading: a bar along the header's bottom
          headerBackground: (props) => (
            <HeaderBackground {...props}>
              <UpdateHeaderBar />
            </HeaderBackground>
          ),
        }}
      >
        <Tab.Screen
          name="Stats"
          component={StatsHome}
          // in the middle of a sort-out the Operations tab asks first
          listeners={({ navigation }: { navigation: BottomTabNavigationProp<TabParamList> }) => ({
            tabPress: (e) => {
              if (!hasLeaveGuard()) return;
              e.preventDefault();
              guardLeave(() => navigation.navigate('Stats'));
            },
          })}
          options={{
            title: 'Статистика',
            tabBarIcon: ({ color }) => <StatsIcon color={color} />,
            // «Динамика трат»; the eye blurs the budget and plan totals, e.g. to show the stats to someone
            headerRight: () => (
              <View style={[headerRightStyle, statsHeaderRight]}>
                <TrendsButton />
                <HideAmountsButton confirmShow={confirmShowAmounts} />
                <MenuButton />
              </View>
            ),
          }}
        />
        <Tab.Screen
          name="Transactions"
          component={OperationsScreen}
          options={{
            title: 'Операции',
            tabBarIcon: ({ color }) => <HistoryIcon color={color} />,
            tabBarBadge: unseen > 0 ? (unseen > 99 ? '99+' : unseen) : undefined,
          }}
        />
      </Tab.Navigator>
    </>
  );
}
