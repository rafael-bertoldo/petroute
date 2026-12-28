/**
 * Device binding. The driver can scan the reception QR, paste a code or an
 * invite link, or open a deep link. There is no password. Invite codes and
 * device tokens are never logged.
 */

import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  ImageBackground,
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
import { useIsOnline } from '../hooks/useIsOnline';
import { minTouchTarget, radii, spacing } from '../theme/tokens';
import { ActionButton } from './ActionButton';
import { InviteQrScanner } from './InviteQrScanner';
import { BIND_OFFLINE_BANNER_MESSAGE, OfflineBanner } from './OfflineBanner';

const bindBackground = require('../../assets/bg-portrait.jpg');
const brandMark = require('../../assets/logo-mark.png');

const claimsInFlight = new Set<string>();

export const BIND_HELPER_COPY =
  'Aponte a câmera para o QR da recepção. Você também pode colar o código ou o link (petroute://invite?code=… ou o link do painel). Se o link abrir neste celular, o código entra sozinho. Não precisa de senha.';
export const INVALID_QR_MESSAGE =
  'Este QR não é um convite do PetRoute. Tente de novo ou cole o código.';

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
  const online = useIsOnline();
  const { notice, inviteDraft, autoSubmitId, completeBinding } = useAuth();
  const [value, setValue] = useState(inviteDraft ?? '');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const consumedAutoSubmit = useRef(0);
  const mounted = useRef(true);
  const submittingRef = useRef(false);
  const deepLinkLock = useRef(false);
  const lastScanPayload = useRef<string | null>(null);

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
    submittingRef.current = true;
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
      lastScanPayload.current = null;
      if (mounted.current) setError(getInviteErrorMessage(caught));
    } finally {
      claimsInFlight.delete(code);
      submittingRef.current = false;
      if (mounted.current) setSubmitting(false);
    }
  }

  function handleQrScan(raw: string) {
    if (deepLinkLock.current || submittingRef.current) return;
    if (lastScanPayload.current === raw) return;

    const code = normalizeInviteInput(raw);
    if (!code) {
      lastScanPayload.current = raw;
      setError(INVALID_QR_MESSAGE);
      return;
    }

    lastScanPayload.current = raw;
    setValue(raw);
    void submit(raw);
  }

  useEffect(() => {
    if (!autoSubmitId || !inviteDraft) return;
    if (consumedAutoSubmit.current === autoSubmitId) return;
    consumedAutoSubmit.current = autoSubmitId;
    deepLinkLock.current = true;
    setValue(inviteDraft);
    void submit(inviteDraft).finally(() => {
      deepLinkLock.current = false;
    });
    // submit is recreated each render and closes over the latest completeBinding.
    // The consumed id keeps a single deep link from claiming twice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSubmitId, inviteDraft]);

  const scrim =
    theme.mode === 'dark' ? 'rgba(15, 23, 42, 0.72)' : 'rgba(247, 248, 252, 0.78)';

  return (
    <ImageBackground
      source={bindBackground}
      style={styles.background}
      imageStyle={styles.backgroundImage}
    >
      <View style={[styles.scrim, { backgroundColor: scrim }]} />
      <ScrollView
        testID="bind-screen"
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: insets.top + spacing.lg,
            paddingBottom: insets.bottom + spacing.lg,
          },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.brandRow} accessibilityRole="header">
          <View
            style={[
              styles.brandMarkSurface,
              theme.mode === 'dark' ? styles.brandMarkSurfaceDark : null,
            ]}
          >
            <Image source={brandMark} style={styles.brandMark} accessibilityIgnoresInvertColors />
          </View>
          <Text style={styles.brandName}>PetRoute</Text>
        </View>

        <View style={[styles.panel, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
          <Text
            accessibilityRole="header"
            style={[styles.title, { color: theme.colors.text }]}
          >
            Vincular aparelho
          </Text>
          <Text style={[styles.description, { color: theme.colors.textMuted }]}>
            {BIND_HELPER_COPY}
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

          <OfflineBanner visible={!online} message={BIND_OFFLINE_BANNER_MESSAGE} />

          <InviteQrScanner paused={submitting} onScan={handleQrScan} />

          <Text style={[styles.orPaste, { color: theme.colors.textMuted }]}>
            ou cole o código
          </Text>

          <TextInput
            testID="invite-input"
            accessibilityLabel="Código ou link do convite"
            autoCapitalize="none"
            autoCorrect={false}
            editable={!submitting}
            placeholder="Código ou link do convite"
            placeholderTextColor={theme.colors.textMuted}
            value={value}
            onChangeText={(next) => {
              lastScanPayload.current = null;
              setValue(next);
            }}
            style={[
              styles.input,
              {
                color: theme.colors.text,
                backgroundColor: theme.colors.background,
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
        </View>
      </ScrollView>
    </ImageBackground>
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
  background: {
    flex: 1,
  },
  backgroundImage: {
    resizeMode: 'cover',
  },
  scrim: {
    ...StyleSheet.absoluteFill,
  },
  scroll: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: spacing.lg,
    gap: spacing.md,
    justifyContent: 'flex-end',
  },
  brandRow: {
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  brandMarkSurface: {
    width: 88,
    height: 88,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandMarkSurfaceDark: {
    backgroundColor: '#F7F8FC',
    padding: 8,
  },
  brandMark: {
    width: 72,
    height: 72,
  },
  brandName: {
    fontSize: 28,
    fontWeight: '800',
    color: '#ffffff',
    letterSpacing: -0.4,
  },
  panel: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.lg,
    padding: spacing.lg,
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
  orPaste: {
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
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
