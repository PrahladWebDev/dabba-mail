import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { WebView } from 'react-native-webview';
import { Btn, CopyButton, Face } from '@/components/ui';
import * as api from '@/lib/api';
import type { DesignFacts, Mail } from '@/lib/api';
import { size, span } from '@/lib/format';
import { buildDoc, linkify, splitReply } from '@/lib/mailtext';
import { useMail } from '@/lib/store';
import { F, useTheme, type Palette } from '@/lib/theme';

type Tab = 'Text' | 'Original' | 'HTML' | 'Links' | 'Headers';
const TRUST = {
  verified: (d: string) => ['Sender verified', `This mail really came from ${d}. That does not prove the sender is honest.`],
  unverified: (d: string) => ['Sender not verified', `There is no proof that ${d || 'this sender'} sent this mail. Be careful with its links.`],
  fake: (d: string) => ['Possible fake sender', `This mail says it is from ${d}, but that domain's own rules say not to trust it. Do not open its links.`],
  unknown: (d: string) => ['Sender not checked', `We could not finish checking ${d || 'this sender'}. Be careful with its links.`]
} as const;

const openUrl = (url: string) => { if (/^https?:\/\//i.test(url)) void Linking.openURL(url).catch(() => {}); };

export default function Reader() {
  const { id, name } = useLocalSearchParams<{ id: string; name: string }>();
  const { c } = useTheme();
  const router = useRouter();
  const store = useMail();
  const [mail, setMail] = useState<Mail | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('Text');

  useEffect(() => {
    let live = true;
    api.getMail(String(name), String(id)).then((m) => {
      if (!live) return;
      setMail(m); store.markSeen(m.id); store.noteTtl(m.expiresAt - m.at);
    }).catch((e: unknown) => { if (live) setError(e instanceof Error ? e.message : 'Could not open this mail.'); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, name]);

  const remove = () => Alert.alert('Delete this mail?', 'It will be removed from the inbox for good.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: async () => {
      try { await api.deleteMail(String(name), String(id)); } catch (e) { if (!(e instanceof api.ApiError && e.status === 404)) { Alert.alert('Could not delete', e instanceof Error ? e.message : 'Try again.'); return; } }
      store.dropMail(String(id)); router.back();
    } }
  ]);

  const header = (
    <Stack.Screen options={{ title: 'Mail', headerRight: () => (mail ? <Pressable onPress={remove} hitSlop={10} accessibilityLabel="Delete this mail"><Ionicons name="trash-outline" size={24} color={c.ink} /></Pressable> : null) }} />
  );

  if (error) return <View style={s.center}>{header}<Text style={{ color: c.alert, fontFamily: F.bold, fontSize: 17, textAlign: 'center' }}>{error}</Text><Btn label="Back to inbox" onPress={() => router.back()} style={{ marginTop: 16 }} /></View>;
  if (!mail) return <View style={s.center}>{header}<ActivityIndicator color={c.ink} /></View>;

  const tabs: Tab[] = ['Text', ...(mail.hasHtml ? (['Original'] as Tab[]) : []), ...(mail.hasSource ? (['HTML'] as Tab[]) : []), ...(mail.links.length ? (['Links'] as Tab[]) : []), 'Headers'];
  const who = mail.from.name || mail.from.address;
  const hrs = Math.ceil(Math.max(0, mail.expiresAt - Date.now()) / 3_600_000);

  return (
    <ScrollView style={{ backgroundColor: c.blue }} contentContainerStyle={{ padding: 16, paddingBottom: 48 }} keyboardShouldPersistTaps="handled" nestedScrollEnabled>
      {header}
      <View style={[s.card, { backgroundColor: c.paper }]}>
        <Text selectable style={{ color: c.ink, fontFamily: F.bold, fontSize: 25, lineHeight: 29 }}>{mail.subject}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12 }}>
          <Face who={who} seed={mail.from.address} />
          <Text selectable style={{ flex: 1, color: c.soft, fontFamily: F.reg, fontSize: 16 }}>
            <Text style={{ color: c.ink, fontFamily: F.bold }}>{who}</Text>{mail.from.name ? `  ${mail.from.address}` : ''}
          </Text>
        </View>
        <Text style={{ color: c.soft, fontFamily: F.reg, fontSize: 15, marginTop: 8 }}>{new Date(mail.at).toLocaleString()}. Deletes itself in {span(hrs)}.</Text>

        <TrustBox sender={mail.sender} c={c} />
        {mail.code ? (
          <View style={s.otp}>
            <Text style={{ color: '#14284b', fontFamily: F.reg, fontSize: 15 }}>Your code</Text>
            <Text selectable style={{ color: '#14284b', fontFamily: F.black, fontSize: 38, letterSpacing: 2, fontVariant: ['tabular-nums'] }}>{mail.code}</Text>
            <CopyButton text={mail.code} label="Copy code" variant="dark" />
          </View>
        ) : null}

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 18 }} contentContainerStyle={{ gap: 18 }}>
          {tabs.map((t) => (
            <Pressable key={t} onPress={() => setTab(t)} accessibilityRole="tab" accessibilityState={{ selected: tab === t }} style={{ borderBottomWidth: 3, borderBottomColor: tab === t ? c.red : 'transparent', paddingVertical: 6 }}>
              <Text style={{ color: c.ink, fontFamily: tab === t ? F.bold : F.med, fontSize: 17 }}>{t === 'Links' ? `Links (${mail.links.length})` : t}</Text>
            </Pressable>
          ))}
        </ScrollView>

        <View style={{ marginTop: 14 }}>
          {tab === 'Text' ? <TextView text={mail.text} c={c} /> : null}
          {tab === 'Original' ? <OriginalView mail={mail} name={String(name)} /> : null}
          {tab === 'HTML' ? <SourceView mail={mail} name={String(name)} /> : null}
          {tab === 'Links' ? mail.links.map((u) => (
            <View key={u} style={[s.linkRow, { borderBottomColor: c.line }]}>
              <Text onPress={() => openUrl(u)} numberOfLines={3} style={{ flex: 1, color: c.link, fontFamily: F.reg, fontSize: 15, textDecorationLine: 'underline' }}>{u}</Text>
              <CopyButton text={u} small />
            </View>
          )) : null}
          {tab === 'Headers' ? <Text selectable style={{ color: c.ink, fontFamily: F.reg, fontSize: 13, lineHeight: 18 }}>{mail.headers || 'No headers.'}</Text> : null}
        </View>

        {mail.files.length ? (
          <View style={[s.files, { backgroundColor: c.wash }]}>
            {mail.files.map((f, i) => <Text key={`${f.name}${i}`} style={{ color: c.ink, fontFamily: F.reg, fontSize: 15 }}><Text style={{ fontFamily: F.bold }}>{f.name}</Text> {size(f.size)}</Text>)}
            <Text style={{ color: c.soft, fontFamily: F.reg, fontSize: 14, marginTop: 4 }}>Files are never saved here, because anyone could send a virus. Use your real inbox if you need them.</Text>
          </View>
        ) : null}
      </View>
    </ScrollView>
  );
}

function TrustBox({ sender, c }: { sender?: Mail['sender']; c: Palette }) {
  if (!sender || !Object.hasOwn(TRUST, sender.status)) return null;
  const [head, why] = TRUST[sender.status](sender.domain);
  const bg = sender.status === 'verified' ? c.okbg : sender.status === 'fake' ? c.badbg : c.askbg;
  const edge = sender.status === 'verified' ? '#1d8a4c' : sender.status === 'fake' ? '#c9202b' : '#d99a11';
  return (
    <View accessibilityRole="summary" style={{ backgroundColor: bg, borderLeftWidth: 6, borderLeftColor: edge, borderRadius: 4, paddingHorizontal: 14, paddingVertical: 10, marginTop: 16, gap: 2 }}>
      <Text style={{ color: c.ink, fontFamily: F.bold, fontSize: 16 }}>{head}</Text>
      <Text style={{ color: c.ink, fontFamily: F.reg, fontSize: 15 }}>{why}</Text>
      <Text style={{ color: c.soft, fontFamily: F.reg, fontSize: 13 }}>{`SPF ${sender.spf}, DKIM ${sender.dkim}, DMARC ${sender.dmarc}`}</Text>
    </View>
  );
}

function Linked({ text, c }: { text: string; c: Palette }) {
  const pieces = useMemo(() => linkify(text), [text]);
  return (
    <Text selectable style={{ color: c.ink, fontFamily: F.reg, fontSize: 16, lineHeight: 23 }}>
      {pieces.map((p, i) => p.url
        ? <Text key={i} onPress={() => openUrl(p.url!)} style={{ color: c.link, textDecorationLine: 'underline' }}>{p.text}</Text>
        : <Text key={i}>{p.text}</Text>)}
    </Text>
  );
}
function TextView({ text, c }: { text: string; c: Palette }) {
  const [open, setOpen] = useState(false);
  if (!text.trim()) return <Text style={{ color: c.soft, fontFamily: F.reg, fontSize: 15 }}>This mail has no text.</Text>;
  const [fresh, old] = splitReply(text);
  return (
    <View style={{ gap: 12 }}>
      <Linked text={fresh} c={c} />
      {old ? (
        <>
          <Pressable onPress={() => setOpen(!open)}><Text style={{ color: c.link, fontFamily: F.bold, fontSize: 15 }}>{open ? 'Hide earlier messages' : 'Show earlier messages'}</Text></Pressable>
          {open ? <Linked text={old} c={c} /> : null}
        </>
      ) : null}
    </View>
  );
}

function Checks({ d, c }: { d: DesignFacts | null; c: Palette }) {
  if (!d) return null;
  const big = d.bytes > 102 * 1024, near = !big && d.bytes > 90 * 1024, sz = size(d.bytes);
  const rows: [boolean, string][] = [
    [!big && !near, big ? `HTML is ${sz}. Gmail cuts off mails above about 102 KB.` : near ? `HTML is ${sz}, close to the 102 KB where Gmail cuts mails off.` : `HTML is ${sz}, below the 102 KB where Gmail cuts mails off.`]
  ];
  if (d.images) rows.push([!d.imagesWithoutAlt, d.imagesWithoutAlt ? `${d.imagesWithoutAlt} of ${d.images} ${d.images === 1 ? 'image has' : 'images have'} no alt text.` : d.images === 1 ? 'The image has alt text.' : `All ${d.images} images have alt text.`]);
  rows.push([d.hasText, d.hasText ? 'Has a plain text version.' : 'No plain text version. Some mail apps and spam filters expect one.']);
  return (
    <View style={{ gap: 6, marginBottom: 12 }}>
      {rows.map(([ok, t], i) => (
        <View key={i} style={{ flexDirection: 'row', gap: 8 }}>
          <Text style={{ color: ok ? c.yes : c.alert, fontFamily: F.bold, fontSize: 14, width: 52 }}>{ok ? 'OK' : 'Check'}</Text>
          <Text style={{ flex: 1, color: c.ink, fontFamily: F.reg, fontSize: 15 }}>{t}</Text>
        </View>
      ))}
    </View>
  );
}

function Segment({ options, on, pick, c }: { options: string[]; on: number; pick: (i: number) => void; c: Palette }) {
  return (
    <View style={{ flexDirection: 'row', borderWidth: 2, borderColor: c.ink, borderRadius: 4, overflow: 'hidden', alignSelf: 'flex-start' }}>
      {options.map((o, i) => (
        <Pressable key={o} onPress={() => pick(i)} accessibilityState={{ selected: i === on }} style={{ paddingHorizontal: 14, paddingVertical: 6, backgroundColor: i === on ? c.ink : 'transparent' }}>
          <Text style={{ color: i === on ? c.paper : c.ink, fontFamily: F.bold, fontSize: 15 }}>{o}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function OriginalView({ mail, name }: { mail: Mail; name: string }) {
  const { c, dark: appDark } = useTheme();
  const { height } = useWindowDimensions();
  const [dark, setDark] = useState(appDark);
  const [design, setDesign] = useState<{ html: string; css: string } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { api.getDesign(name, mail.id).then(setDesign).catch((e: unknown) => setError(e instanceof Error ? e.message : 'Could not load the design.')); }, [name, mail.id]);
  const doc = useMemo(() => (design ? buildDoc(design.html, design.css, dark) : ''), [design, dark]);
  return (
    <View>
      <Checks d={mail.design} c={c} />
      <Segment options={['Light', 'Dark']} on={Number(dark)} pick={(i) => setDark(i === 1)} c={c} />
      <View style={{ height: Math.max(420, height * 0.7), marginTop: 12, borderWidth: 1, borderColor: c.line, borderRadius: 4, overflow: 'hidden', backgroundColor: dark ? '#17181c' : '#fff' }}>
        {error ? <Text style={{ color: c.alert, fontFamily: F.bold, padding: 12 }}>{error}</Text> : !design ? <ActivityIndicator style={{ marginTop: 24 }} color={c.ink} /> : (
          <WebView
            source={{ html: doc, baseUrl: 'about:blank' }}
            originWhitelist={['about:*', 'data:*']}
            javaScriptEnabled={false} domStorageEnabled={false} allowFileAccess={false} allowsLinkPreview={false} setSupportMultipleWindows={false}
            mixedContentMode="never" nestedScrollEnabled style={{ backgroundColor: dark ? '#17181c' : '#fff' }}
            onShouldStartLoadWithRequest={(req) => {
              if (/^(about:|data:)/i.test(req.url)) return true;
              if (/^(https?:|mailto:)/i.test(req.url)) void Linking.openURL(req.url).catch(() => {});
              return false;
            }}
          />
        )}
      </View>
      <Text style={{ color: c.soft, fontFamily: F.reg, fontSize: 14, marginTop: 10 }}>
        Images are hidden, because loading them tells the sender you opened the mail. Forms and scripts are removed. Gmail and Outlook can look different. Check where a link goes before you open it.
      </Text>
    </View>
  );
}

const SHOW = 20_000;
function SourceView({ mail, name }: { mail: Mail; name: string }) {
  const { c } = useTheme();
  const [src, setSrc] = useState<{ html: string; bytes: number; cut: boolean } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { api.getSource(name, mail.id).then(setSrc).catch((e: unknown) => setError(e instanceof Error ? e.message : 'Could not load the HTML.')); }, [name, mail.id]);
  const getText = useCallback(() => src?.html ?? null, [src]);
  if (error) return <Text style={{ color: c.alert, fontFamily: F.bold }}>{error}</Text>;
  if (!src) return <ActivityIndicator color={c.ink} />;
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <CopyButton getText={getText} label="Copy HTML" small />
        <Text style={{ color: c.soft, fontFamily: F.reg, fontSize: 14, flex: 1 }}>{src.cut ? `${size(src.bytes)} in total. Only the first part was kept.` : size(src.bytes)}</Text>
      </View>
      <View style={{ backgroundColor: c.pre, borderRadius: 4, padding: 12 }}>
        <Text selectable style={{ color: '#e6eef8', fontFamily: 'monospace', fontSize: 12, lineHeight: 17 }}>{src.html.length > SHOW ? `${src.html.slice(0, SHOW)}\n\n… (Copy HTML has all of it.)` : src.html}</Text>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: { borderRadius: 4, padding: 18 },
  otp: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, backgroundColor: '#ffe27a', borderRadius: 4, padding: 14, marginTop: 18, justifyContent: 'space-between' },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderBottomWidth: 1 },
  files: { marginTop: 16, padding: 12, borderRadius: 4, gap: 2 }
});
