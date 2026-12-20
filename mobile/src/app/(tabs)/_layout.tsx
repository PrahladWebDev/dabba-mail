import React from 'react';
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useMail } from '@/lib/store';
import { F, useTheme } from '@/lib/theme';

export default function TabsLayout() {
  const { c } = useTheme();
  const { mails, seen } = useMail();
  const unread = mails.filter((m) => !seen.has(m.id)).length;
  return (
    <Tabs
      screenOptions={{
        headerShown: false, tabBarActiveTintColor: c.red, tabBarInactiveTintColor: c.soft,
        tabBarStyle: { backgroundColor: c.paper, borderTopColor: c.line }, tabBarLabelStyle: { fontFamily: F.bold, fontSize: 12 },
        sceneStyle: { backgroundColor: c.blue }
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Inbox', tabBarBadge: unread || undefined, tabBarBadgeStyle: { backgroundColor: c.red, color: '#fff' }, tabBarIcon: ({ color, size }) => <Ionicons name="mail-outline" size={size} color={color} /> }} />
      <Tabs.Screen name="inboxes" options={{ title: 'My inboxes', tabBarIcon: ({ color, size }) => <Ionicons name="albums-outline" size={size} color={color} /> }} />
      <Tabs.Screen name="settings" options={{ title: 'Settings', tabBarIcon: ({ color, size }) => <Ionicons name="settings-outline" size={size} color={color} /> }} />
    </Tabs>
  );
}
