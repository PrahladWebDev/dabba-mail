import React, { useEffect, useState } from 'react';
import { Alert, FlatList, Pressable, RefreshControl, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { Airmail, Brand, Btn, CodeChip, Count, Face, HintText, LinkBtn, useFlash } from '@/components/ui';
import type { MailBrief } from '@/lib/api';
import { API_URL } from '@/lib/config';
import { when } from '@/lib/format';
import { cleanName, NAME_HELP } from '@/lib/names';
import { useMail } from '@/lib/store';
import { F, useTheme } from '@/lib/theme';

export default function InboxScreen() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const m = useMail();
  const [draft, setDraft] = useState(m.name);
  const [q, setQ] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [copied, flashCopied] = useFlash();
  const [saved, setSaved] = useState('');
  useEffect(() => { setDraft(m.name); setQ(''); }, [m.name]);

  const commit = () => {
    if (cleanName(draft) === m.name) { setDraft(m.name); return; }
    if (!cleanName(draft)) { m.say(NAME_HELP, true); setDraft(m.name); return; }
    void m.openInbox(draft);
  };
  const copyAddress = async () => {
    const n = cleanName(draft);
    if (n && n !== m.name) await m.openInbox(draft);
    const use = n || m.name; if (!use) return;
    await Clipboard.setStringAsync(`${use}@${m.domain}`); void Haptics.selectionAsync().catch(() => {}); flashCopied();
  };
  const saveBox = () => {
    const r = m.addBox(m.name);
    setSaved(r.ok ? 'Added to My inboxes' : r.message.includes('already') ? 'Already in My inboxes' : r.message);
    setTimeout(() => setSaved(''), 1800);
  };
  const askClear = () => Alert.alert('Delete all mail?', `Everything in ${m.name} will be deleted. This cannot be undone.`, [
    { text: 'Cancel', style: 'cancel' }, { text: 'Delete all', style: 'destructive', onPress: () => void m.clearAll() }
  ]);

  const needle = q.trim().toLowerCase();
  const shown = needle ? m.mails.filter((x) => `${x.from.name} ${x.from.address} ${x.subject} ${x.preview} ${x.code || ''}`.toLowerCase().includes(needle)) : m.mails;
  const open = (x: MailBrief) => router.push({ pathname: '/mail/[id]', params: { id: x.id, name: m.name } });

  const header = (
    <View>
      <Brand />
      <View style={[s.letter, { backgroundColor: c.paper }]}>
        <Airmail />
        <View style={{ padding: 20, paddingTop: 22 }}>
          <Text style={[s.h1, { color: c.ink }]}>A throwaway inbox for sign-ups, OTPs and tests</Text>
          <Text style={{ color: c.soft, fontFamily: F.reg, fontSize: 16, marginTop: 14 }}>Your address</Text>
          <TextInput
            value={draft} onChangeText={setDraft} onSubmitEditing={commit} onBlur={commit} returnKeyType="done" maxLength={40}
            autoCapitalize="none" autoCorrect={false} spellCheck={false} selectTextOnFocus accessibilityLabel="Inbox name"
            style={[s.name, { color: c.ink, borderBottomColor: c.ink }]}
          />
          <Text selectable style={{ color: c.soft, fontFamily: F.bold, fontSize: 24, marginTop: 4 }}>@{m.domain}</Text>
          <View style={s.acts}>
            <Btn label={copied ? 'Copied' : 'Copy address'} variant="main" onPress={() => void copyAddress()} style={{ flexGrow: 1 }} />
            <Btn label="New random address" onPress={() => void m.fresh()} style={{ flexGrow: 1 }} />
          </View>
          <HintText text={m.hint.text} bad={m.hint.bad} />
          {m.recent.length > 1 ? (
            <View style={s.recent}>
              <Text style={{ color: c.soft, fontFamily: F.reg, fontSize: 15 }}>Recent</Text>
              {m.recent.filter((x) => x !== m.name).map((x) => (
                <Pressable key={x} onPress={() => void m.openInbox(x)} style={[s.chip, { backgroundColor: c.blue }]}>
                  <Text numberOfLines={1} style={{ color: c.ink, fontFamily: F.med, fontSize: 15 }}>{x}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          <Text style={{ color: c.ink, fontFamily: F.reg, fontSize: 15, marginTop: 16 }}>
            <Text style={{ fontFamily: F.bold }}>Inboxes are public.</Text> Anyone who types this address can read its mail, so never use it for an account you want to keep.
          </Text>
        </View>
        <Airmail />
      </View>

      <View style={[s.bar, { backgroundColor: c.navy }]}>
        <Text style={{ color: '#fff', fontFamily: F.bold, fontSize: 22 }}>Inbox</Text>
        {m.mails.length ? <Count n={m.mails.length} /> : null}
        <View style={{ flex: 1 }} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: m.live === 'live' ? '#5fd38d' : '#d99a11' }} />
          <Text style={{ color: '#a9cae2', fontFamily: F.reg, fontSize: 15 }}>{m.live === 'live' ? 'Live' : m.live === 'connecting' ? 'Connecting' : 'Checking every 15 s'}</Text>
        </View>
      </View>
      <View style={[s.tools, { backgroundColor: c.paper, borderBottomColor: c.line }]}>
        {m.mails.length >= 2 || q ? (
          <TextInput value={q} onChangeText={setQ} placeholder="Search mail" placeholderTextColor={c.soft} clearButtonMode="while-editing" autoCapitalize="none" accessibilityLabel="Search mail"
            style={[s.search, { color: c.ink, backgroundColor: c.field, borderColor: c.line }]} />
        ) : null}
        <View style={s.toolRow}>
          <LinkBtn label={saved || 'Add to My inboxes'} onPress={saveBox} />
          <LinkBtn label="Copy inbox link" onPress={() => void Share.share({ message: `${API_URL}/i/${m.name}` })} />
          {m.mails.length ? <LinkBtn label="Delete all" danger onPress={askClear} /> : null}
        </View>
      </View>
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: c.blue, paddingTop: insets.top }}>
      <FlatList
        data={shown}
        keyExtractor={(x) => x.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32 }}
        refreshControl={<RefreshControl refreshing={refreshing} tintColor={c.ink} onRefresh={async () => { setRefreshing(true); await m.refresh(); setRefreshing(false); }} />}
        ListHeaderComponent={header}
        ListEmptyComponent={
          <View style={[s.empty, { backgroundColor: c.paper }]}>
            {m.mails.length ? (
              <Text style={{ color: c.soft, fontFamily: F.reg, fontSize: 16 }}>No mail matches your search.</Text>
            ) : (
              <>
                <Text style={{ color: c.ink, fontFamily: F.bold, fontSize: 22 }}>Waiting for mail</Text>
                <Text style={{ color: c.ink, fontFamily: F.reg, fontSize: 16, textAlign: 'center', marginTop: 8 }}>Use your address on any sign-up form. New mail shows up here by itself, usually within a few seconds.</Text>
                <Text style={{ color: c.soft, fontFamily: F.reg, fontSize: 15, textAlign: 'center', marginTop: 10 }}>Nothing after a few minutes? Some websites refuse throwaway addresses.</Text>
              </>
            )}
          </View>
        }
        renderItem={({ item }) => <MailRow mail={item} fresh={!m.seen.has(item.id)} onPress={() => open(item)} />}
      />
    </View>
  );
}

function MailRow({ mail, fresh, onPress }: { mail: MailBrief; fresh: boolean; onPress: () => void }) {
  const { c } = useTheme();
  const who = mail.from.name || mail.from.address;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [s.row, { backgroundColor: pressed ? c.hover : c.paper, borderBottomColor: c.line }]}>
      <Face who={who} seed={mail.from.address} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
          <Text numberOfLines={1} style={{ flex: 1, color: c.ink, fontFamily: F.bold, fontSize: 17 }}>{who}</Text>
          <Text style={{ color: c.soft, fontFamily: F.reg, fontSize: 14 }}>{when(mail.at)}</Text>
        </View>
        <Text numberOfLines={1} style={{ color: c.ink, fontFamily: fresh ? F.bold : F.reg, fontSize: 16 }}>{mail.subject}</Text>
        {mail.sender === 'fake' ? (
          <View style={{ alignSelf: 'flex-start', backgroundColor: c.red, borderRadius: 3, paddingHorizontal: 8, marginTop: 3 }}>
            <Text style={{ color: '#fff', fontFamily: F.bold, fontSize: 14 }}>Possible fake sender</Text>
          </View>
        ) : null}
        {mail.code ? <View style={{ marginTop: 4 }}><CodeChip code={mail.code} /></View> : <Text numberOfLines={1} style={{ color: c.soft, fontFamily: F.reg, fontSize: 15 }}>{mail.preview}</Text>}
      </View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  letter: { borderRadius: 4, overflow: 'hidden' },
  h1: { fontFamily: F.bold, fontSize: 28, lineHeight: 32, letterSpacing: -0.3 },
  name: { fontFamily: F.bold, fontSize: 30, borderBottomWidth: 3, paddingVertical: 2, paddingHorizontal: 2, marginTop: 4 },
  acts: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 18 },
  recent: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 12 },
  chip: { borderRadius: 99, paddingHorizontal: 14, paddingVertical: 5, maxWidth: '100%' },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, minHeight: 56, marginTop: 16, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  tools: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 4, borderBottomWidth: 1 },
  toolRow: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 18 },
  search: { borderWidth: 1, borderRadius: 4, paddingHorizontal: 12, minHeight: 42, fontFamily: F.reg, fontSize: 16, marginBottom: 6 },
  row: { flexDirection: 'row', gap: 12, paddingVertical: 13, paddingHorizontal: 14, borderBottomWidth: 1 },
  empty: { alignItems: 'center', padding: 28, borderBottomLeftRadius: 4, borderBottomRightRadius: 4 }
});
