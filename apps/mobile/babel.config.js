module.exports = {
  presets: ['module:@react-native/babel-preset'],
  plugins: [
    [
      'module-resolver',
      {
        root: ['.'],
        extensions: ['.ts', '.tsx', '.js', '.jsx', '.json'],
        alias: {
          '@api': './src/api',
          '@components': './src/components',
          '@screens': './src/screens',
          '@store': './src/store',
          '@theme': './src/theme',
          '@hooks': './src/hooks',
          '@utils': './src/utils',
          '@navigation': './src/navigation',
          // Shared core of the monorepo (dependency-free modules only).
          '@musonic/core/releases': '../../packages/core/src/releases/releases.ts',
          '@musonic/core/home': '../../packages/core/src/home/home.ts',
          '@musonic/core/recent': '../../packages/core/src/home/recentPlays.ts',
          '@musonic/core/playback': '../../packages/core/src/playback/buildQueue.ts',
          '@musonic/core/listen': '../../packages/core/src/playback/listenTracker.ts',
          '@musonic/core/ids': '../../packages/core/src/ids/shortId.ts',
          '@musonic/core/connect': '../../packages/core/src/connect/connect.ts',
          '@musonic/core/lrcred': '../../packages/core/src/lyrics/lrcred.ts',
          '@musonic/core/stats': '../../packages/core/src/stats/stats.ts',
          '@musonic/core/loudness': '../../packages/core/src/playback/loudness.ts',
          '@musonic/core/tidy': '../../packages/core/src/subsonic/tidy.ts',
          '@musonic/core/search': '../../packages/core/src/search/best.ts',
          '@musonic/core/address': '../../packages/core/src/net/localAddress.ts',
          '@musonic/core/avatar': '../../packages/core/src/account/avatar.ts',
        },
      },
    ],
    'react-native-reanimated/plugin',
  ],
};
