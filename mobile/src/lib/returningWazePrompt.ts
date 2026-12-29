/**
 * After the driver successfully activates "Retornando a loja", optionally
 * offer to open the bound shop address in Waze.
 *
 * The prompt is owned by the toggle press path (not by poll/socket/cache
 * hydration). Callers must invoke this only after the server confirmed
 * `returningToStore: true` for a false → true transition.
 */

import { Alert } from 'react-native';

import { openWaze, WAZE_ERROR_MESSAGE, type WazeUrlOpener } from './waze';

export const RETURNING_WAZE_TITLE = 'Abrir a loja no Waze?';
export const RETURNING_WAZE_MESSAGE =
  'Você está retornando à loja. Quer abrir o endereço da loja no Waze para iniciar a rota?';
export const RETURNING_WAZE_CONFIRM = 'Abrir no Waze';
export const RETURNING_WAZE_DISMISS = 'Agora não';

export type ReturningWazeAlert = (
  title: string,
  message?: string,
  buttons?: Array<{
    text: string;
    style?: 'default' | 'cancel' | 'destructive';
    onPress?: () => void;
  }>,
  options?: { cancelable?: boolean },
) => void;

export type OfferReturningWazeOptions = {
  /** Non-empty trimmed address of the device's bound shop. */
  shopAddress: string | null | undefined;
  alert?: ReturningWazeAlert;
  openUrl?: WazeUrlOpener;
};

/**
 * Shows the Waze offer when a usable shop address is present.
 * Returns whether the dialog was shown (for tests / double-offer guards).
 */
export function offerReturningWazePrompt(
  options: OfferReturningWazeOptions,
): boolean {
  const address = options.shopAddress?.trim() ?? '';
  if (!address) {
    return false;
  }

  const alert = options.alert ?? Alert.alert.bind(Alert);
  const openUrl = options.openUrl;

  alert(
    RETURNING_WAZE_TITLE,
    RETURNING_WAZE_MESSAGE,
    [
      {
        text: RETURNING_WAZE_DISMISS,
        style: 'cancel',
      },
      {
        text: RETURNING_WAZE_CONFIRM,
        onPress: () => {
          void (async () => {
            const result = await openWaze(address, openUrl);
            if (!result.ok) {
              alert(WAZE_ERROR_MESSAGE);
            }
          })();
        },
      },
    ],
    { cancelable: true },
  );

  return true;
}
