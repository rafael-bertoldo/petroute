export type CameraPermissionMock = {
  granted: boolean;
  canAskAgain: boolean;
  expires: 'never' | number;
  status: 'undetermined' | 'granted' | 'denied';
};

export function setCameraPermission(next: Partial<CameraPermissionMock>): void;
export function setCameraAvailable(next: boolean): void;
export function setRequestPermissionImpl(
  impl: () => Promise<CameraPermissionMock>,
): void;
export function emitBarcodeScanned(data: string): void;
export function resetExpoCameraMock(): void;
export function getLastBarcodeHandler(): ((result: { data: string; type: string }) => void) | null;
export const requestPermission: jest.Mock;
