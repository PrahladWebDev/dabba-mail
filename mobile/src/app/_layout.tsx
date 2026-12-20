import React, { useEffect } from 'react';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AnekLatin_400Regular, AnekLatin_500Medium, AnekLatin_700Bold, AnekLatin_800ExtraBold, useFonts } from '@expo-google-fonts/anek-latin';
import { MailProvider, useMail } from '@/lib/store';
import { F, ThemeProvider, useTheme } from '@/lib/theme';

void SplashScreen.preventAutoHideAsync();

function Shell() {
  const { c, dark } = useTheme();
  const { ready } = useMail();
  const [fonts] = useFonts({ AnekLatin_400Regular, AnekLatin_500Medium, AnekLatin_700Bold, AnekLatin_800ExtraBold });
  useEffect(() => { if (fonts && ready) void SplashScreen.hideAsync(); }, [fonts, ready]);
  if (!fonts) return null;
  return (
    <>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: c.blue }, headerTintColor: c.ink, headerShadowVisible: false,
          headerTitleStyle: { fontFamily: F.bold, fontSize: 20 }, contentStyle: { backgroundColor: c.blue }
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="mail/[id]" options={{ title: 'Mail' }} />
        <Stack.Screen name="i/[name]" options={{ headerShown: false }} />
      </Stack>
    </>
  );
}

export default function Root() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <MailProvider>
          <Shell />
        </MailProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
