const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');

// RN's defaults (inline requires among them): https://reactnative.dev/docs/metro
module.exports = mergeConfig(getDefaultConfig(__dirname), {});
