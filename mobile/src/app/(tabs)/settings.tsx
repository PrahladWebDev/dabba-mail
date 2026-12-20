import React from 'react';
import { Alert, Linking, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Constants from 'expo-constants';
import { Brand, Btn, LinkBtn } from '@/components/ui';
import { API_URL } from '@/lib/config';
import { span } from '@/lib/format';
import { useMail } from '@/lib/store';
import { F, useTheme, type Mode } from '@/lib/theme';

const MODES: { key: Mode; label: string }[] = [{ key: 'system', label: 'Same as phone' }, { key: 'light', label: 'Light' }, { key: 'dark', label: 'Dark' }];

export default function Settings() {
  const { c, mode, setMode } = useTheme();
  const insets = useSafeAreaInsets();
  const m = useMail();
  const web = (path: string) => () => void Linking.openURL(`${API_URL}${path}`).catch(() => {});
  const reset = () => Alert.alert('Forget saved inboxes?', 'This clears My inboxes and the recent list on this phone. Mail on the server is not touched.', [
    { text: 'Cancel', style: 'cancel' }, { text: 'Forget', style: 'destructive', onPress: () => void m.resetLocalData() }
  ]);
  const Card = ({ title, children }: { title: string; children: React.ReactNode }) => (
    <View style={[s.card, { backgroundColor: c.paper }]}>
      <Text style={{ color: c.ink, fontFamily: F.bold, fontSize: 20, marginBottom: 8 }}>{title}</Text>
      {children}
    </View>
  );
  const P = ({ children, bold }: { children: React.ReactNode; bold?: boolean }) => <Text style={{ color: c.ink, fontFamily: bold ? F.bold : F.reg, fontSize: 16, lineHeight: 22, marginTop: 4 }}>{children}</Text>;

  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.blue, paddingTop: insets.top }} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 40, gap: 14 }}>
      <Brand />
      <Card title="Appearance">
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {MODES.map((o) => <Btn key={o.key} label={o.label} small variant={mode === o.key ? 'dark' : 'line'} onPress={() => setMode(o.key)} />)}
        </View>
      </Card>
      <Card title="New mail">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Text style={{ flex: 1, color: c.ink, fontFamily: F.reg, fontSize: 16 }}>Vibrate when mail arrives in the open inbox</Text>
          <Switch value={m.alerts} onValueChange={m.setAlerts} trackColor={{ true: c.red, false: c.deep }} thumbColor="#fff" accessibilityLabel="Vibrate when mail arrives" />
        </View>
        <P>Mail arrives live while the app is open. It is not delivered in the background.</P>
      </Card>
      <Card title="For developers">
        <P>Read OTPs from your automated tests with one request. No key and no sign-up.</P>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 10 }}>
          <Btn label="Docs" small onPress={web('/docs')} />
          <Btn label="API playground" small onPress={web('/playground')} />
        </View>
        <Text selectable style={{ color: c.soft, fontFamily: F.reg, fontSize: 14, marginTop: 10 }}>{API_URL}</Text>
      </Card>
      <Card title="What is protected">
        <P>It only accepts mail for its own domain and has no code to send or forward, so it can't be used for spam.</P>
        <P>Names like admin, webmaster and hostmaster are closed, because certificate companies use them to check who owns a domain.</P>
        <P>Mail design is cleaned. Scripts, forms, images and outside files are blocked, and nothing can open as a page of its own.</P>
        <P bold>Inboxes are public. Mail is deleted after {span(m.hours)}. Files are never saved.</P>
      </Card>
      <Card title="About">
        <P>Throwaway inboxes for people who build and test websites. It cannot hide that the domain is disposable, and it cannot keep an inbox private.</P>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 18, marginTop: 6 }}>
          <LinkBtn label="About and rules" onPress={web('/about')} />
          <LinkBtn label="Report abuse" onPress={() => void Linking.openURL(`mailto:abuse@${m.domain}`).catch(() => {})} />
          <LinkBtn label="Built by Prahlad Singh" onPress={() => void Linking.openURL('https://prahladsingh.in').catch(() => {})} />
        </View>
        <Text style={{ color: c.soft, fontFamily: F.reg, fontSize: 14, marginTop: 10 }}>Version {Constants.expoConfig?.version ?? '1.0.0'}</Text>
      </Card>
      <Card title="On this phone">
        <P>My inboxes, the recent list and your settings are kept only on this phone.</P>
        <View style={{ marginTop: 6 }}><LinkBtn label="Forget saved inboxes" danger onPress={reset} /></View>
      </Card>
    </ScrollView>
  );
}

const s = StyleSheet.create({ card: { borderRadius: 4, padding: 16 } });
