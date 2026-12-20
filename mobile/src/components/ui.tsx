import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import Svg, { Path, Rect } from 'react-native-svg';
import { initialOf, tintOf } from '@/lib/format';
import { F, useTheme } from '@/lib/theme';

/** Shows a short "done" state for a moment. */
export function useFlash(ms = 1600): [boolean, () => void] {
  const [on, setOn] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const flash = useCallback(() => {
    setOn(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setOn(false), ms);
  }, [ms]);
  return [on, flash];
}

type Variant = 'line' | 'main' | 'yellow' | 'dark';
export function Btn({ label, onPress, variant = 'line', small, disabled, style }: {
  label: string; onPress: () => void; variant?: Variant; small?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const { c } = useTheme();
  const look: Record<Variant, { bg: string; border: string; fg: string }> = {
    line: { bg: 'transparent', border: c.ink, fg: c.ink },
    main: { bg: c.red, border: c.red, fg: '#fff' },
    yellow: { bg: c.code, border: c.code, fg: '#14284b' },
    dark: { bg: '#14284b', border: '#14284b', fg: '#fff' }
  };
  const l = look[variant];
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [s.btn, small && s.btnSmall, { backgroundColor: l.bg, borderColor: l.border, opacity: disabled ? 0.5 : pressed ? 0.8 : 1 }, style]}
    >
      <Text style={{ color: l.fg, fontFamily: F.bold, fontSize: small ? 15 : 16 }} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

export function CopyButton({ text, label = 'Copy', done = 'Copied', variant, small, style, getText }: {
  text?: string; label?: string; done?: string; variant?: Variant; small?: boolean; style?: StyleProp<ViewStyle>; getText?: () => Promise<string | null> | string | null;
}) {
  const [on, flash] = useFlash();
  const press = async () => {
    const value = getText ? await getText() : text;
    if (value == null) return;
    await Clipboard.setStringAsync(value);
    void Haptics.selectionAsync().catch(() => {});
    flash();
  };
  return <Btn label={on ? done : label} onPress={press} variant={variant} small={small} style={style} />;
}

export function LinkBtn({ label, onPress, danger, style }: { label: string; onPress: () => void; danger?: boolean; style?: StyleProp<TextStyle> }) {
  const { c } = useTheme();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={8} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, paddingVertical: 6 })}>
      <Text style={[{ color: danger ? c.alert : c.link, fontFamily: F.bold, fontSize: 15, textDecorationLine: 'underline' }, style]}>{label}</Text>
    </Pressable>
  );
}

export function Face({ who, seed, size = 40 }: { who: string; seed: string; size?: number }) {
  const { c } = useTheme();
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c.tints[tintOf(seed)], alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: '#fff', fontFamily: F.black, fontSize: size * 0.48, includeFontPadding: false }}>{initialOf(who)}</Text>
    </View>
  );
}

/** The red, white and navy slanted stripes along the edge of an airmail letter. */
export function Airmail({ height = 10 }: { height?: number }) {
  const { c } = useTheme();
  const colors = [c.red, c.paper, c.edge, c.paper];
  const widths = [16, 10, 16, 10];
  return (
    <View style={{ height, overflow: 'hidden', flexDirection: 'row', marginLeft: -12 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {Array.from({ length: 70 }, (_, i) => (
        <View key={i} style={{ width: widths[i % 4], height, backgroundColor: colors[i % 4], transform: [{ skewX: '-40deg' }] }} />
      ))}
    </View>
  );
}

export function DabbaIcon({ size = 34, night }: { size?: number; night?: boolean }) {
  const line = night ? '#c3d5f0' : '#14284b';
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64">
      <Path d="M22 14q10-11 20 0" fill="none" stroke={line} strokeWidth={5} strokeLinecap="round" />
      <Rect x={9} y={15} width={46} height={43} rx={6} fill="#c9202b" stroke={line} strokeWidth={4} />
      <Path d="M9 36h46" stroke={line} strokeWidth={4} />
      <Rect x={19} y={23} width={26} height={5} rx={2.5} fill={line} />
      <Path d="M20 43h24v10H20z" fill="#fff" stroke="#14284b" strokeWidth={3} strokeLinejoin="round" />
      <Path d="M20 43l12 6 12-6" fill="none" stroke="#14284b" strokeWidth={3} strokeLinejoin="round" />
    </Svg>
  );
}

export function Brand({ right }: { right?: React.ReactNode }) {
  const { c, dark } = useTheme();
  return (
    <View style={s.brand}>
      <DabbaIcon night={dark} />
      <Text style={{ color: c.ink, fontFamily: F.bold, fontSize: 24, letterSpacing: -0.2, flex: 1 }}>Dabba Mail</Text>
      {right}
    </View>
  );
}

export function HintText({ text, bad }: { text: string; bad: boolean }) {
  const { c } = useTheme();
  if (!text) return null;
  return <Text accessibilityLiveRegion="polite" style={{ color: bad ? c.alert : c.soft, fontFamily: bad ? F.bold : F.reg, fontSize: 15, marginTop: 8 }}>{text}</Text>;
}

export function Count({ n }: { n: number }) {
  const { c } = useTheme();
  return (
    <View style={{ backgroundColor: n ? c.red : c.deep, borderRadius: 99, minWidth: 24, height: 24, paddingHorizontal: 7, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: '#fff', fontFamily: F.bold, fontSize: 15 }}>{n}</Text>
    </View>
  );
}

export function CodeChip({ code, onPress }: { code: string; onPress?: () => void }) {
  const chip = (
    <View style={{ backgroundColor: '#ffe27a', borderRadius: 3, paddingHorizontal: 9, alignSelf: 'flex-start' }}>
      <Text style={{ color: '#14284b', fontFamily: F.black, fontSize: 16, fontVariant: ['tabular-nums'] }}>{code}</Text>
    </View>
  );
  return onPress ? <Pressable onPress={onPress} accessibilityLabel={`Copy code ${code}`} hitSlop={6}>{chip}</Pressable> : chip;
}

const s = StyleSheet.create({
  btn: { minHeight: 48, paddingHorizontal: 18, paddingVertical: 8, borderWidth: 2, borderRadius: 4, alignItems: 'center', justifyContent: 'center' },
  btnSmall: { minHeight: 38, paddingHorizontal: 14, paddingVertical: 4 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12 }
});
