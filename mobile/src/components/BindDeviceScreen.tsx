/**
 * Device binding. The driver pastes a code or an invite link. There is no
 * password and no in-app QR scanner (that would need a new native module).
 */

import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { claimDriverDevice, getInviteErrorMessage } from '../api/driverAuth';
import { useAuth } from '../auth/AuthProvider';
import { getOptionalDeviceLabel } from '../auth/deviceLabel';
import { saveDeviceToken } from '../auth/deviceToken';
import { getStableDeviceId } from '../auth/deviceIdentity';
import { normalizeInviteInput } from '../auth/inviteLink';
import { useAppTheme } from '../hooks/useAppTheme';
import { minTouchTarget, radii, spacing } from '../theme/tokens';
import { ActionButton } from './ActionButton';

const claimsInFlight = new Set<string>();

export function CheckingDeviceScreen() {
  const theme = useAppTheme();

  return (
    <View
      testID="auth-checking"
      style={[styles.checking, { backgroundColor: theme.colors.background }]}
    >
      <ActivityIndicator size="large" color={theme.colors.primary} />
      <Text
        accessibilityLiveRegion="polite"
        style={[styles.checkingText, { color: theme.colors.text }]}
      >
        Verificando aparelho...
      </Text>
    </View>
  );
}

export function BindDeviceScreen() {
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();
  const { notice, inviteDraft, autoSubmitId, completeBinding } = useAuth();
  const [value, setValue] = useState(inviteDraft ?? '');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const consumedAutoSubmit = useRef(0);
  const mounted = useRef(true);

  useEffect(() => {
    return () => {
      mounted.current = false;
    };
  }, []);

  async function submit(raw: string) {
    const code = normalizeInviteInput(raw);
    if (!code) {
      setError('Informe o código ou o link do convite.');
      return;
    }
    if (claimsInFlight.has(code)) return;

    claimsInFlight.add(code);
    setSubmitting(true);
    setError(null);
    try {
      const deviceId = await getStableDeviceId();
      const deviceLabel = getOptionalDeviceLabel();
      const result = await claimDriverDevice({
        code,
        deviceId,
        deviceLabel,
      });
      await saveDeviceToken(result.token);
      completeBinding();
    } catch (caught) {
      if (mounted.current) setError(getInviteErrorMessage(caught));
    } finally {
      claimsInFlight.delete(code);
      if (mounted.current) setSubmitting(false);
    }
  }

  useEffect(() => {
    if (!autoSubmitId || !inviteDraft) return;
    if (consumedAutoSubmit.current === autoSubmitId) return;
    consumedAutoSubmit.current = autoSubmitId;
    setValue(inviteDraft);
    void submit(inviteDraft);
    // submit is recreated each render and closes over the latest completeBinding.
    // The consumed id keeps a single deep link from claiming twice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSubmitId, inviteDraft]);

  return (
    <ScrollView
      testID="bind-screen"
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={[
        styles.content,
        {
          paddingTop: insets.top + spacing.lg,
          paddingBottom: insets.bottom + spacing.lg,
        },
      ]}
      keyboardShouldPersistTaps="handled"
    >
      <Text
        accessibilityRole="header"
        style={[styles.title, { color: theme.colors.text }]}
      >
        Vincular aparelho
      </Text>
      <Text style={[styles.description, { color: theme.colors.textMuted }]}>
        Cole o código do convite ou o link completo (petroute://invite?code=… ou
        o link do painel). Se o link abrir neste celular, o código entra sozinho.
        Não precisa de senha.
      </Text>

      {notice ? (
        <Text
          testID="bind-notice"
          accessibilityLiveRegion="polite"
          style={[styles.notice, { color: theme.colors.danger, backgroundColor: theme.colors.dangerSurface }]}
        >
          {notice}
        </Text>
      ) : null}

      <TextInput
        testID="invite-input"
        accessibilityLabel="Código ou link do convite"
        autoCapitalize="none"
        autoCorrect={false}
        editable={!submitting}
        placeholder="Código ou link do convite"
        placeholderTextColor={theme.colors.textMuted}
        value={value}
        onChangeText={setValue}
        style={[
          styles.input,
          {
            color: theme.colors.text,
            backgroundColor: theme.colors.surface,
            borderColor: theme.colors.border,
          },
        ]}
      />

      {error ? (
        <Text
          testID="bind-error"
          accessibilityLiveRegion="polite"
          style={[styles.error, { color: theme.colors.danger }]}
        >
          {error}
        </Text>
      ) : null}

      <ActionButton
        testID="bind-submit"
        label={submitting ? 'Vinculando...' : 'Vincular'}
        busy={submitting}
        onPress={() => {
          void submit(value);
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  checking: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  checkingText: {
    fontSize: 16,
    lineHeight: 24,
    textAlign: 'center',
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: spacing.lg,
    gap: spacing.md,
  },
  title: {
    fontSize: 26,
    fontWeight: '700',
  },
  description: {
    fontSize: 16,
    lineHeight: 24,
  },
  notice: {
    borderRadius: radii.md,
    padding: spacing.md,
    fontSize: 16,
    lineHeight: 24,
    overflow: 'hidden',
  },
  input: {
    minHeight: minTouchTarget,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    fontSize: 16,
  },
  error: {
    fontSize: 15,
    lineHeight: 22,
  },
});
