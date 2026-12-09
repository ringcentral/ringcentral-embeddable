import { baseBrandConfig } from '../../src/config/base/baseBrandConfig';
import { brandConfig as rcBrandConfig } from '../../src/config/rc/brandConfig';

describe('brand config Juno theme map', () => {
  it('registers a dark Juno theme next to the light one', () => {
    const { themeMap } = baseBrandConfig.theme;

    expect(themeMap.light.palette.type).toBe('light');
    expect(themeMap.dark).toBeDefined();
    expect(themeMap.dark.palette.type).toBe('dark');
  });

  it('gives the RingCentral brand both light and dark Juno themes', () => {
    // Dark mode resolves the Juno theme from themeMap[themeType]; without a
    // dark entry it falls back to the default light theme, so Juno-styled
    // content (e.g. the Smart Notes plugin) renders light colors in dark mode.
    const { themeMap } = rcBrandConfig.theme;

    expect(themeMap.light.palette.type).toBe('light');
    expect(themeMap.dark.palette.type).toBe('dark');
  });
});
