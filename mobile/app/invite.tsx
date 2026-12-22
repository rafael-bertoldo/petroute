import { Redirect, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';

import { useAuth } from '../src/auth/AuthProvider';

function firstParam(value: string | string[] | undefined): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  const trimmed = raw?.trim();
  return trimmed ? trimmed : null;
}

/**
 * `petroute://invite?code=` lands here. The code is handed to the bind flow
 * when the device is not confirmed; a device that is already in the app goes
 * back to the daily list.
 */
export default function InviteScreen() {
  const params = useLocalSearchParams<{
    code?: string | string[];
    invite?: string | string[];
  }>();
  const { acceptInviteCode, sessionConfirmed } = useAuth();
  const code = firstParam(params.code) ?? firstParam(params.invite);

  useEffect(() => {
    if (code) acceptInviteCode(code);
  }, [code, acceptInviteCode]);

  if (sessionConfirmed) {
    return <Redirect href="/" />;
  }

  return null;
}
