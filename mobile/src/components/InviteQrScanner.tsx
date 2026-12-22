/**
 * In-app invite QR reader for the bind screen.
 *
 * Camera permission is never requested on mount. Paste remains available in
 * every camera state. The scanned payload is handed to the parent; this
 * component does not call the API and never logs invite codes.
 */

import { CameraView, useCameraPermissions } from 'expo-camera';
import { useEffect, useState } from 'react';
import { AppState, Linking, Platform, StyleSheet, Text, View } from 'react-native';

import { useAppTheme } from '../hooks/useAppTheme';
import { radii, spacing } from '../theme/tokens';
import { ActionButton } from './ActionButton';

export const QR_PERMISSION_PROMPT = 'Para ler o QR, permita o uso da câmera.';
export const QR_PERMISSION_REQUESTING = 'Pedindo acesso à câmera...';
export const QR_SCANNING_HINT = 'Aponte para o QR do convite.';
export const QR_PERMISSION_DENIED = 'Sem acesso à câmera. Cole o código ou o link abaixo.';
export const QR_UNAVAILABLE = 'Câmera indisponível neste aparelho. Cole o código ou o link abaixo.';
export const QR_READER_LABEL = 'Ler QR do convite';
export const QR_PREVIEW_LABEL = 'Leitor de QR do convite';

const PREVIEW_HEIGHT = 240;

type InviteQrScannerProps = {
  paused: boolean;
  onScan: (data: string) => void;
};

async function readCameraAvailable(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    return await CameraView.isAvailableAsync();
  } catch {
    return Platform.OS === 'ios' || Platform.OS === 'android';
  }
}

export function InviteQrScanner({ paused, onScan }: InviteQrScannerProps) {
  const theme = useAppTheme();
  const [permission, requestPermission] = useCameraPermissions();
  const [available, setAvailable] = useState(Platform.OS !== 'web');
  const [requesting, setRequesting] = useState(false);
  const [appActive, setAppActive] = useState(
    AppState.currentState !== 'background' && AppState.currentState !== 'inactive',
  );

  useEffect(() => {
    let mounted = true;
    void readCameraAvailable().then((next) => {
      if (mounted) setAvailable(next);
    });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (status) => {
      setAppActive(status === 'active');
    });
    return () => subscription.remove();
  }, []);

  const granted = permission?.granted === true;
  const denied = permission != null && !permission.granted && permission.status !== 'undetermined';
  const canAskAgain = permission?.canAskAgain !== false;
  const cameraActive = granted && available && appActive && !paused && !requesting;

  async function askPermission() {
    setRequesting(true);
    try {
      await requestPermission();
    } finally {
      setRequesting(false);
    }
  }

  let statusText = QR_PERMISSION_PROMPT;
  if (!available) statusText = QR_UNAVAILABLE;
  else if (requesting) statusText = QR_PERMISSION_REQUESTING;
  else if (granted) statusText = QR_SCANNING_HINT;
  else if (denied) statusText = QR_PERMISSION_DENIED;

  return (
    <View testID="invite-qr-block" style={styles.block}>
      <Text
        accessibilityRole="header"
        style={[styles.label, { color: theme.colors.text }]}
      >
        {QR_READER_LABEL}
      </Text>

      {granted && available ? (
        <View
          style={[
            styles.preview,
            { borderColor: theme.colors.border, backgroundColor: theme.colors.surfaceMuted },
          ]}
        >
          <CameraView
            testID="invite-qr-camera"
            facing="back"
            active={cameraActive}
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={
              cameraActive
                ? (result) => {
                    onScan(result.data);
                  }
                : undefined
            }
            accessibilityLabel={QR_PREVIEW_LABEL}
            style={styles.camera}
          />
        </View>
      ) : (
        <View
          testID="invite-qr-placeholder"
          style={[
            styles.preview,
            styles.placeholder,
            { borderColor: theme.colors.border, backgroundColor: theme.colors.surfaceMuted },
          ]}
        >
          <Text style={[styles.placeholderText, { color: theme.colors.textMuted }]}>
            {QR_READER_LABEL}
          </Text>
        </View>
      )}

      <Text
        testID="invite-qr-status"
        accessibilityLiveRegion="polite"
        style={[styles.status, { color: theme.colors.textMuted }]}
      >
        {statusText}
      </Text>

      {available && !granted && !requesting && (!denied || canAskAgain) ? (
        <ActionButton
          testID="camera-permission-button"
          label="Permitir câmera"
          onPress={() => {
            void askPermission();
          }}
        />
      ) : null}

      {available && denied && !canAskAgain ? (
        <ActionButton
          testID="camera-settings-button"
          variant="secondary"
          label="Abrir configurações"
          onPress={() => {
            void Linking.openSettings();
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: {
    gap: spacing.sm,
  },
  label: {
    fontSize: 16,
    fontWeight: '700',
  },
  preview: {
    height: PREVIEW_HEIGHT,
    borderRadius: radii.md,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  camera: {
    flex: 1,
  },
  placeholder: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  placeholderText: {
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
  },
  status: {
    fontSize: 15,
    lineHeight: 22,
  },
});
