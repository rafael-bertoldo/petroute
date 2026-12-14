/**
 * Device connectivity for the offline banner (card A9).
 *
 * This is a UI-only mirror of the connectivity rule used by
 * `onlineManager.ts`. It defaults to `true` while the first NetInfo result is
 * pending so the banner never flashes on a healthy startup. Fetching the
 * current state once on mount covers the case where the listener's initial
 * callback is delayed, while the subscription keeps it current afterwards.
 */

import NetInfo from '@react-native-community/netinfo';
import { useEffect, useState } from 'react';

import { isOnline } from '../query/onlineManager';

export function useIsOnline(): boolean {
  const [online, setOnline] = useState(true);

  useEffect(() => {
    let mounted = true;

    const unsubscribe = NetInfo.addEventListener((state) => {
      if (mounted) {
        setOnline(isOnline(state));
      }
    });

    void NetInfo.fetch()
      .then((state) => {
        if (mounted) {
          setOnline(isOnline(state));
        }
      })
      .catch(() => {
        // A failed connectivity probe must not crash the screen. Keep the
        // last known value; `onlineManager` will correct it on the next event.
      });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  return online;
}
