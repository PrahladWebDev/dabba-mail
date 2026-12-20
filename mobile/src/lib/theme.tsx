import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Appearance, useColorScheme } from 'react-native';
import { getJSON, setJSON } from './storage';

// The same "inland letter" colours as the website: pale blue paper, navy print, postbox red.
export type Palette = {
  blue: string; deep: string; ink: string; soft: string; red: string; paper: string; code: string; navy: string; edge: string; field: string;
  hover: string; wash: string; line: string; alert: string; link: string; yes: string; pre: string; okbg: string; askbg: string; badbg: string; tints: string[];
};
const light: Palette = {
  blue: '#cfe3f1', deep: '#a9cae2', ink: '#14284b', soft: '#4a5f85', red: '#c9202b', paper: '#ffffff', code: '#ffe27a', navy: '#14284b', edge: '#14284b',
  field: '#ffffff', hover: '#e3eff8', wash: '#f1f7fb', line: '#cfe3f1', alert: '#c9202b', link: '#17539c', yes: '#135f38', pre: '#14284b',
  okbg: '#e2f4e9', askbg: '#fdf3d3', badbg: '#fbe1e1', tints: ['#c9202b', '#14284b', '#1d7a4a', '#8a4fa8', '#b45a12', '#2374ab']
};
const dark: Palette = {
  blue: '#0d1524', deep: '#3a4d70', ink: '#e6eef8', soft: '#a3b4d0', red: '#d3323c', paper: '#18233a', code: '#ffe27a', navy: '#22345a', edge: '#5f86c9',
  field: '#0f192b', hover: '#24345a', wash: '#1e2b47', line: '#2b3b5a', alert: '#ff938c', link: '#8fc3ff', yes: '#7fe0a6', pre: '#0a1120',
  okbg: '#173a2b', askbg: '#3d3317', badbg: '#47212a', tints: ['#c9202b', '#3a5a9a', '#1d7a4a', '#8a4fa8', '#b45a12', '#2374ab']
};

export const F = { reg: 'AnekLatin_400Regular', med: 'AnekLatin_500Medium', bold: 'AnekLatin_700Bold', black: 'AnekLatin_800ExtraBold' } as const;

export type Mode = 'system' | 'light' | 'dark';
type ThemeValue = { c: Palette; dark: boolean; mode: Mode; setMode: (m: Mode) => void };
const Ctx = createContext<ThemeValue>({ c: light, dark: false, mode: 'system', setMode: () => {} });

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const scheme = useColorScheme();
  const [mode, setModeState] = useState<Mode>('system');
  useEffect(() => {
    getJSON<Mode>('dabba-theme', 'system').then((m) => { setModeState(m); Appearance.setColorScheme(m === 'system' ? 'unspecified' : m); });
  }, []);
  const setMode = useCallback((m: Mode) => {
    setModeState(m); Appearance.setColorScheme(m === 'system' ? 'unspecified' : m); void setJSON('dabba-theme', m);
  }, []);
  const isDark = mode === 'system' ? scheme === 'dark' : mode === 'dark';
  const value = useMemo(() => ({ c: isDark ? dark : light, dark: isDark, mode, setMode }), [isDark, mode, setMode]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export const useTheme = () => useContext(Ctx);
