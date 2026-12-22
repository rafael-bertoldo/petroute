/**
 * Controllable expo-camera mock for Jest. The native module is unavailable in
 * Node, so tests drive permission, availability and barcode callbacks here.
 */

const React = require('react');
const { View } = require('react-native');

const defaultPermission = () => ({
  granted: false,
  canAskAgain: true,
  expires: 'never',
  status: 'undetermined',
});

let permission = defaultPermission();
let available = true;
let lastOnBarcodeScanned = null;
let requestPermissionImpl = async () => permission;

function CameraView(props) {
  lastOnBarcodeScanned = props.onBarcodeScanned ?? null;
  return React.createElement(View, {
    testID: props.testID ?? 'invite-qr-camera',
    accessibilityLabel: props.accessibilityLabel,
    accessibilityRole: props.accessibilityRole,
  });
}

CameraView.isAvailableAsync = jest.fn(async () => available);

const requestPermission = jest.fn(async () => requestPermissionImpl());

function useCameraPermissions() {
  return [permission, requestPermission, async () => permission];
}

function resetExpoCameraMock() {
  permission = defaultPermission();
  available = true;
  lastOnBarcodeScanned = null;
  requestPermission.mockClear();
  CameraView.isAvailableAsync.mockClear();
  CameraView.isAvailableAsync.mockImplementation(async () => available);
  requestPermissionImpl = async () => permission;
}

function setCameraPermission(next) {
  permission = { ...defaultPermission(), ...next };
}

function setCameraAvailable(next) {
  available = next;
}

function setRequestPermissionImpl(impl) {
  requestPermissionImpl = impl;
}

function emitBarcodeScanned(data) {
  lastOnBarcodeScanned?.({ data, type: 'qr' });
}

function getLastBarcodeHandler() {
  return lastOnBarcodeScanned;
}

module.exports = {
  CameraView,
  Camera: {
    getCameraPermissionsAsync: async () => permission,
    requestCameraPermissionsAsync: requestPermission,
  },
  useCameraPermissions,
  resetExpoCameraMock,
  setCameraPermission,
  setCameraAvailable,
  setRequestPermissionImpl,
  emitBarcodeScanned,
  getLastBarcodeHandler,
  requestPermission,
};
