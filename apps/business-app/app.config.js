import configureAndroidPush from "../../tools/scripts/expo-android-push.cjs";
import configureUpdates from "../../tools/scripts/expo-updates.cjs";

export default ({ config }) =>
  configureUpdates(configureAndroidPush(config, __dirname, "BUSINESS"), "business", __dirname);
