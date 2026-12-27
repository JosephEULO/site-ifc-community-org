// The preview build starts in its own way (src/preview/entry.js); the app itself starts as every Expo Router app does.
if (process.env.EXPO_PUBLIC_PREVIEW === '1') require('./src/preview/entry');
else require('expo-router/entry');
