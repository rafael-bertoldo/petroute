export function getRealtimeUrl(): string {
  return (process.env.EXPO_PUBLIC_REALTIME_URL ?? '').trim();
}

export function getRealtimeClientToken(): string {
  return (process.env.EXPO_PUBLIC_REALTIME_CLIENT_TOKEN ?? '').trim();
}
