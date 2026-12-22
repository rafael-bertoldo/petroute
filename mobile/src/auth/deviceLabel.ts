/**
 * Human-readable device name sent as the optional claim `deviceLabel`.
 * Missing names are omitted so the API keeps the invite label.
 */

import * as Device from 'expo-device';

const MAX_DEVICE_LABEL = 120;

function readLabel(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, MAX_DEVICE_LABEL);
}

export function getOptionalDeviceLabel(): string | undefined {
  return readLabel(Device.deviceName) ?? readLabel(Device.modelName);
}
