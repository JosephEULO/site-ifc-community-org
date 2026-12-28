import { Image } from 'expo-image';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SAMPLE_CODE } from '@/core/api/sample';
import { useSession } from '@/state/session';
import { useAppWindow } from '@/state/window';
import { Button, Field, LinkOut } from '@/ui/controls';
import { Shade } from '@/ui/Shade';
import { Text, Title } from '@/ui/Text';
import { Typing } from '@/ui/Typing';
import { TOUCH, useTheme } from '@/ui/theme';
import logo from '@/assets/brand/ifc-logo-hero.webp';
import art from '@/assets/sample/still-city.webp';
import { WEBSITE } from './You';

/** A six-digit code by email, the way in that the data service already has. New members join on the website for now. */
export function SignIn() {
  const w = useAppWindow(); const { c } = useTheme();
  const { api, finishSignIn } = useSession();
  const [email, setEmail] = useState(''); const [code, setCode] = useState('');
  const [sent, setSent] = useState(false); const [busy, setBusy] = useState(false); const [wrong, setWrong] = useState('');
  const run = async (step: () => Promise<{ ok: boolean; message?: string }>) => { setBusy(true); setWrong(''); try { const r = await step(); if (!r.ok) setWrong(r.message ?? ''); } finally { setBusy(false); } };
  const start = () => run(async () => { const r = await api.startCode(email); if (r.ok) setSent(true); return r; });
  const finish = () => run(async () => { const r = await api.verifyCode(email, code); if (r.ok) await finishSignIn(r.value); return r; });
  const book = w.layout === 'book' ? w.fold : null, laptop = w.layout === 'laptop' ? w.fold : null; // half folded: the picture on one half, the form on the other
  const beside = w.twoPane || w.layout === 'short' || (w.layout === 'wide' && w.width > w.height);
  return (
    <Typing>
      <View style={{ flex: 1, flexDirection: beside ? 'row' : 'column', backgroundColor: c.ink }}>
        <View style={{ flex: beside && !book ? 1 : undefined, width: book?.x, marginRight: book?.width, marginBottom: laptop?.height, height: beside ? undefined : laptop ? laptop.y : Math.min(w.height * 0.34, 380) + w.insets.top, paddingTop: w.insets.top, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: '#0b0b0d' }}>
          <Image source={art} contentFit="cover" style={StyleSheet.absoluteFill} accessibilityLabel="" /><Shade strength={0.8} />
          <Image source={logo} accessibilityLabel="indie film collective" contentFit="contain" style={{ width: '62%', height: '74%', maxWidth: 260, maxHeight: 270 }} />
        </View>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, justifyContent: beside ? 'center' : 'flex-start', padding: 24, paddingRight: 24 + w.insets.right, paddingBottom: 24 + w.insets.bottom }} keyboardShouldPersistTaps="handled">
          <View style={{ width: '100%', maxWidth: 360, alignSelf: 'center', gap: 14 }}>
            <Title>{sent ? 'Check your *email*' : 'Welcome *back*'}</Title>
            {sent ? (
              <>
                <Text tone="muted">We sent a six-digit code to {email.trim()}. It works for 10 minutes.</Text>
                {api.kind === 'sample' ? <Text look="small" tone="gold">Sample members only, so no email goes out. Use {SAMPLE_CODE}.</Text> : null}
                <Field label="Six-digit code" placeholder="000000" value={code} onChangeText={setCode} inputMode="numeric" autoComplete="one-time-code" textContentType="oneTimeCode" maxLength={7} onSubmitEditing={() => void finish()} />
                <Button wide label="Sign in" busy={busy} disabled={code.replace(/\s/g, '').length < 6} onPress={() => void finish()} />
                <Button kind="quiet" label="Use another email" onPress={() => { setSent(false); setCode(''); setWrong(''); }} />
              </>
            ) : (
              <>
                <Text tone="muted">Type your email and we’ll send you a code. No password to remember.</Text>
                <Field label="Email" placeholder="you@example.com" value={email} onChangeText={setEmail} inputMode="email" autoCapitalize="none" autoComplete="email" textContentType="emailAddress" autoCorrect={false} onSubmitEditing={() => void start()} />
                <Button wide label="Email me a code" busy={busy} disabled={!email.trim()} onPress={() => void start()} />
                <LinkOut url={`${WEBSITE}/join`} style={{ minHeight: TOUCH, justifyContent: 'center' }}><Text look="small" tone="muted">New here? <Text look="smallStrong" tone="gold">Join on the website.</Text> It’s always free.</Text></LinkOut>
              </>
            )}
            {wrong ? <Text look="small" tone="danger" role="alert">{wrong}</Text> : null}
          </View>
        </ScrollView>
      </View>
    </Typing>
  );
}
