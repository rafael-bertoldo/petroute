import {
  offerReturningWazePrompt,
  RETURNING_WAZE_CONFIRM,
  RETURNING_WAZE_DISMISS,
  RETURNING_WAZE_MESSAGE,
  RETURNING_WAZE_TITLE,
} from './returningWazePrompt';
import { WAZE_ERROR_MESSAGE } from './waze';

describe('offerReturningWazePrompt', () => {
  it('does not show a dialog without a usable shop address', () => {
    const alert = jest.fn();

    expect(offerReturningWazePrompt({ shopAddress: undefined, alert })).toBe(false);
    expect(offerReturningWazePrompt({ shopAddress: null, alert })).toBe(false);
    expect(offerReturningWazePrompt({ shopAddress: '   ', alert })).toBe(false);
    expect(alert).not.toHaveBeenCalled();
  });

  it('shows the offer with cancel and confirm actions', () => {
    const alert = jest.fn();

    expect(
      offerReturningWazePrompt({
        shopAddress: 'Rua Loja, 10',
        alert,
      }),
    ).toBe(true);

    expect(alert).toHaveBeenCalledTimes(1);
    expect(alert.mock.calls[0][0]).toBe(RETURNING_WAZE_TITLE);
    expect(alert.mock.calls[0][1]).toBe(RETURNING_WAZE_MESSAGE);
    const buttons = alert.mock.calls[0][2] as Array<{
      text: string;
      style?: string;
      onPress?: () => void;
    }>;
    expect(buttons.map((button) => button.text)).toEqual([
      RETURNING_WAZE_DISMISS,
      RETURNING_WAZE_CONFIRM,
    ]);
    expect(buttons[0].style).toBe('cancel');
    expect(buttons[0].onPress).toBeUndefined();
    expect(typeof buttons[1].onPress).toBe('function');
    expect(alert.mock.calls[0][3]).toEqual({ cancelable: true });
  });

  it('opens Waze with the shop address when confirmed', async () => {
    const alert = jest.fn();
    const openUrl = jest.fn().mockResolvedValue(undefined);

    offerReturningWazePrompt({
      shopAddress: 'Rua Loja, 10',
      alert,
      openUrl,
    });

    const confirm = (
      alert.mock.calls[0][2] as Array<{ onPress?: () => void }>
    )[1];
    confirm.onPress?.();

    await Promise.resolve();
    await Promise.resolve();

    expect(openUrl).toHaveBeenCalledWith(
      'waze://?q=Rua%20Loja%2C%2010&navigate=yes',
    );
    expect(alert).toHaveBeenCalledTimes(1);
  });

  it('shows the existing Waze error when opening fails, without extra side effects', async () => {
    const alert = jest.fn();
    const openUrl = jest.fn().mockRejectedValue(new Error('blocked'));

    offerReturningWazePrompt({
      shopAddress: 'Rua Loja, 10',
      alert,
      openUrl,
    });

    const confirm = (
      alert.mock.calls[0][2] as Array<{ onPress?: () => void }>
    )[1];
    confirm.onPress?.();

    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(openUrl).toHaveBeenCalledTimes(2);
    expect(alert).toHaveBeenLastCalledWith(WAZE_ERROR_MESSAGE);
  });
});
