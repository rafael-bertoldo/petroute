import { useColorScheme } from 'react-native';

import { darkTheme, lightTheme, type AppTheme } from '../theme/tokens';

/**
 * Resolves the app theme from the system appearance preference.
 * `userInterfaceStyle: "automatic"` in `app.json` keeps native chrome in sync.
 */
export function useAppTheme(): AppTheme {
  const scheme = useColorScheme();
  return scheme === 'dark' ? darkTheme : lightTheme;
}
