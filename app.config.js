/**
 * Two variants of the Android app that can be installed side by side:
 *
 * - development (default): "Silva Dev", package nl.dasilvadevelopment.silva.dev,
 *   with the dev client — loads the JavaScript from `npm start` on the laptop.
 * - release (`APP_VARIANT=release`): "Silva", package nl.dasilvadevelopment.silva —
 *   the standalone app that talks to the server (see INSTALL.md in the API repo).
 *
 * Everything else comes from app.json.
 */
const RELEASE = process.env.APP_VARIANT === 'release';

module.exports = ({ config }) => ({
  ...config,
  name: RELEASE ? config.name : `${config.name} Dev`,
  android: {
    ...config.android,
    package: RELEASE ? config.android.package : `${config.android.package}.dev`,
  },
});
