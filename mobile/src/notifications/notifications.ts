import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { API_BASE_URL } from '../config/env';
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
}

function getDeviceId() {
  const c = Constants as unknown as {
    installationId?: string;
    sessionId?: string;
    deviceId?: string;
  };
  return c.installationId || c.sessionId || c.deviceId || `unknown-${Platform.OS}`;
}

export async function registerPushDevice(): Promise<boolean> {
  try {
    const Notifications = await getNotifications();
    const Device = await getDevice();
    if (!Notifications || !Device) return false;
    // Expo push tokens require a physical device. On simulators we skip silently.
    if (!Device.isDevice) return false;

    const perm = await Notifications.getPermissionsAsync();
    if (perm.status !== 'granted') return false;

    const projectId =
      (Constants as unknown as { easConfig?: { projectId?: string } }).easConfig?.projectId ||
      (Constants as unknown as { expoConfig?: { extra?: { eas?: { projectId?: string } } } })
        .expoConfig?.extra?.eas?.projectId;

    const tokenData = await Notifications.getExpoPushTokenAsync(
      projectId ? { projectId } : undefined as never,
    );
    const token = tokenData.data;
    if (!token) return false;

    const res = await fetch(`${API_BASE_URL}/push/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token,
        platform: Platform.OS,
        deviceId: getDeviceId(),
        client: 'driver',
      }),
    });
    return res.ok;
  } catch (err) {
    console.warn('[push] register failed', (err as Error)?.message ?? err);
    return false;
  }
}

