import React, { useState } from 'react';
import { FlatList, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { Brand, Btn, CodeChip, Count, HintText, LinkBtn } from '@/components/ui';
import { MAX_BOXES } from '@/lib/config';
import { cleanName, NAME_HELP } from '@/lib/names';
import { useMail, type Box } from '@/lib/store';
import { F, useTheme } from '@/lib/theme';

export default function Inboxes() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const m = useMail();
  const [own, setOwn] = useState('');
  const [say, setSay] = useState({ text: '', bad: false });
  const [busy, setBusy] = useState(false);

  const add = () => {
    const n = cleanName(own);
    if (!n) { setSay({ text: NAME_HELP, bad: true }); return; }
    const r = m.addBox(n);
    setSay({ text: r.ok ? '' : r.message, bad: !r.ok }); if (r.ok) setOwn('');
  };
  const random = async () => { setBusy(true); const r = await m.randomBox(); setSay({ text: r.ok ? '' : r.message, bad: !r.ok }); setBusy(false); };
  const trio = async () => { setBusy(true); for (const l of ['Admin', 'User', 'Guest']) { const r = await m.randomBox(l); if (!r.ok) { setSay({ text: r.message, bad: true }); break; } } setBusy(false); };

  return (
    <View style={{ flex: 1, backgroundColor: c.blue, paddingTop: insets.top }}>
      <FlatList
        data={m.boxes}
        keyExtractor={(b) => b.n}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32, gap: 14 }}
        ListHeaderComponent={
          <View style={{ marginBottom: 6 }}>
            <Brand />
            <Text style={{ color: c.ink, fontFamily: F.bold, fontSize: 34, lineHeight: 38 }}>My inboxes</Text>
            <Text style={{ color: c.ink, fontFamily: F.reg, fontSize: 17, marginTop: 6 }}>Watch up to {MAX_BOXES} inboxes at once. Sign up as an admin, a user and a guest, and see all their mail arrive together.</Text>
            <View style={[s.add, { backgroundColor: c.paper }]}>
              <TextInput value={own} onChangeText={setOwn} onSubmitEditing={add} placeholder="Add an inbox name" placeholderTextColor={c.soft} autoCapitalize="none" autoCorrect={false} spellCheck={false} maxLength={40} returnKeyType="done"
                accessibilityLabel="Inbox name to add" style={[s.input, { color: c.ink, borderColor: c.line, backgroundColor: c.field }]} />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                <Btn label="Add" variant="main" onPress={add} style={{ flexGrow: 1 }} />
                <Btn label="Add a random one" disabled={busy || m.boxes.length >= MAX_BOXES} onPress={() => void random()} style={{ flexGrow: 1 }} />
                <Btn label="Admin, User and Guest" disabled={busy || m.boxes.length > MAX_BOXES - 3} onPress={() => void trio()} style={{ flexGrow: 1 }} />
              </View>
              <HintText text={say.text || m.hint.text} bad={say.text ? say.bad : m.hint.bad} />
            </View>
          </View>
        }
        ListEmptyComponent={<View style={[s.card, { backgroundColor: c.paper }]}><Text style={{ color: c.ink, fontFamily: F.reg, fontSize: 16 }}>Nothing here yet. Add an inbox above, or use "Add to My inboxes" on the Inbox tab.</Text></View>}
        renderItem={({ item }) => <BoxCard box={item} />}
      />
    </View>
  );
}

function BoxCard({ box }: { box: Box }) {
  const { c } = useTheme();
  const router = useRouter();
  const m = useMail();
  const list = m.boxMails[box.n], err = m.boxError[box.n];
  const copyCode = async (code: string) => { await Clipboard.setStringAsync(code); void Haptics.selectionAsync().catch(() => {}); };
  return (
    <View style={[s.card, { backgroundColor: c.paper }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <TextInput value={box.label} onChangeText={(t) => m.labelBox(box.n, t)} placeholder="Add a label" placeholderTextColor={c.soft} maxLength={30} accessibilityLabel={`Label for ${box.n}`}
          style={{ flex: 1, color: c.ink, fontFamily: F.bold, fontSize: 22, paddingVertical: 2 }} />
        <Count n={list?.length ?? 0} />
      </View>
      <Text selectable style={{ color: c.soft, fontFamily: F.reg, fontSize: 16, marginTop: 2 }}><Text style={{ color: c.ink, fontFamily: F.bold }}>{box.n}</Text>@{m.domain}</Text>
      <View style={{ borderTopWidth: 1, borderTopColor: c.line, marginVertical: 10 }}>
        {err ? <Text style={{ color: c.alert, fontFamily: F.bold, fontSize: 15, paddingTop: 10 }}>{err}</Text>
          : !list ? <Text style={s.wait}>Loading</Text>
          : !list.length ? <Text style={[s.wait, { color: c.soft }]}>Waiting for mail</Text>
          : list.slice(0, 3).map((x) => (
            <View key={x.id} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: c.line }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={{ color: c.ink, fontFamily: F.bold, fontSize: 16 }}>{x.from.name || x.from.address}</Text>
                <Text numberOfLines={1} style={{ color: c.soft, fontFamily: F.reg, fontSize: 15 }}>{x.subject}</Text>
              </View>
              {x.code ? <CodeChip code={x.code} onPress={() => void copyCode(x.code!)} /> : null}
            </View>
          ))}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 16 }}>
        <Btn label="Copy address" small onPress={() => void Clipboard.setStringAsync(`${box.n}@${m.domain}`)} />
        <LinkBtn label="Open" onPress={() => { void m.openInbox(box.n); router.navigate('/'); }} />
        <LinkBtn label="Remove" danger onPress={() => { m.removeBox(box.n); m.say(`${box.n} is off this list. Its mail is not deleted.`); }} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  add: { borderRadius: 4, padding: 16, marginTop: 16, gap: 12 },
  input: { borderWidth: 1, borderRadius: 4, paddingHorizontal: 12, minHeight: 48, fontFamily: F.reg, fontSize: 17 },
  card: { borderRadius: 4, padding: 16 },
  wait: { fontFamily: F.reg, fontSize: 15, paddingTop: 10 }
});
