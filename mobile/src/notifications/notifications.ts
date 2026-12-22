import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { registerPushToken, unregisterPushToken, type PushPlatform } from '../api/push';
import { getStableDeviceId } from '../auth/deviceIdentity';
import { getTodayIsoDate } from '../lib/date';
import type { PetRealtimeEventName, PetRealtimePayload } from '../realtime/events';

async function getNotifications() {
  try {
    return await import('expo-notifications');
  } catch {
    return null;
  }
}

async function getDevice() {
  try {
    return await import('expo-device');
  } catch {
    return null;
  }
}

let handlerConfigured = false;

export async function ensureNotificationSetup(): Promise<boolean> {
  try {
    const Notifications = await getNotifications();
    if (!Notifications) return false;

    if (!handlerConfigured) {
      Notifications.setNotificationHandler({
        handleNotification: async () => ({
          shouldShowAlert: true,
          shouldPlaySound: true,
          shouldSetBadge: false,
          shouldShowBanner: true,
          shouldShowList: true,
        }),
      });
      handlerConfigured = true;
    }

    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('pet-created', {
        name: 'Novos pets',
        importance: Notifications.AndroidImportance.MAX,
        sound: 'default',
        vibrationPattern: [0, 250, 250, 250],
        enableVibrate: true,
      });
      await Notifications.setNotificationChannelAsync('pet-return-ready', {
        name: 'Retorno pronto',
        importance: Notifications.AndroidImportance.MAX,
        sound: 'default',
        vibrationPattern: [0, 250, 250, 250],
        enableVibrate: true,
      });
    }

    const perm = await Notifications.getPermissionsAsync();
    if (perm.status !== 'granted') {
      const requested = await Notifications.requestPermissionsAsync();
      return requested.status === 'granted';
    }
    return true;
  } catch {
    return false;
  }
}

function buildContent(event: PetRealtimeEventName, payload: PetRealtimePayload) {
  const pets = (payload.pets ?? []).join(', ');
  if (event === 'pet.created') {
    return {
      title: 'Novo pet na agenda',
      body: `Tutor: ${payload.tutor} — Pets: ${pets}`,
      channelId: 'pet-created',
      sound: 'default' as const,
    };
  }
  return {
    title: 'Pet pronto para retorno',
    body: `Tutor: ${payload.tutor} — Pets: ${pets}`,
    channelId: 'pet-return-ready',
    sound: 'default' as const,
  };
}

export function shouldShowLocalEventNotification(
  event: PetRealtimeEventName,
  payload: Pick<PetRealtimePayload, 'pickupDate'>,
  now: Date = new Date(),
): boolean {
  if (event !== 'pet.created') return true;
  return payload.pickupDate === getTodayIsoDate(now);
}

export async function showLocalEventNotification(
  event: PetRealtimeEventName,
  payload: PetRealtimePayload,
  eventId: string,
) {
  if (!shouldShowLocalEventNotification(event, payload)) return;
  try {
    const Notifications = await getNotifications();
    if (!Notifications) return;
    const content = buildContent(event, payload);
    await Notifications.scheduleNotificationAsync({
      content: {
        ...content,
        data: { event, eventId, recordId: payload.recordId },
      },
      trigger: null,
    });
  } catch {
    // Native notification module unavailable: keep realtime/polling working.
  }
}

function pushPlatform(): PushPlatform | null {
  if (Platform.OS === 'android' || Platform.OS === 'ios') return Platform.OS;
  return null;
}

async function readExpoPushToken(): Promise<string | null> {
  const Notifications = await getNotifications();
  const Device = await getDevice();
  if (!Notifications || !Device) return null;
  // Expo push tokens require a physical device. On simulators we skip silently.
  if (!Device.isDevice) return null;

  const perm = await Notifications.getPermissionsAsync();
  if (perm.status !== 'granted') return null;

  const projectId =
    (Constants as unknown as { easConfig?: { projectId?: string } }).easConfig?.projectId ||
    (Constants as unknown as { expoConfig?: { extra?: { eas?: { projectId?: string } } } })
      .expoConfig?.extra?.eas?.projectId;

  const tokenData = await Notifications.getExpoPushTokenAsync(
    projectId ? { projectId } : undefined as never,
  );
  return tokenData.data || null;
}

export async function registerPushDevice(): Promise<boolean> {
  try {
    const platform = pushPlatform();
    if (!platform) return false;
    const token = await readExpoPushToken();
    if (!token) return false;

    await registerPushToken({
      token,
      platform,
      deviceId: await getStableDeviceId(),
    });
    return true;
  } catch (err) {
    console.warn('[push] register failed', (err as Error)?.message ?? err);
    return false;
  }
}

export async function unregisterPushDevice(): Promise<boolean> {
  try {
    const token = await readExpoPushToken();
    if (!token) return false;
    await unregisterPushToken(token);
    return true;
  } catch (err) {
    console.warn('[push] unregister failed', (err as Error)?.message ?? err);
    return false;
  }
}
