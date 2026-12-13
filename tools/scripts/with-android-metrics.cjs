// RN 0.81 keeps DisplayMetricsHolder across Activity recreation. Refresh it
// before React starts measuring the new surface after density/font changes.
module.exports = function withAndroidMetrics(config) {
  const { withMainActivity } = require(
    require.resolve("expo/config-plugins", {
      paths: [config._internal.projectRoot],
    }),
  );
  return withMainActivity(config, (mod) => {
    const activity = mod.modResults;
    const anchor = "super.onCreate(null)";
    const refresh = "com.facebook.react.uimanager.DisplayMetricsHolder.initDisplayMetrics(this)";
    if (activity.language !== "kt" || !activity.contents.includes(anchor)) {
      throw new Error("Revisar MainActivity antes de actualizar las métricas de Android");
    }
    if (!activity.contents.includes(refresh)) {
      activity.contents = activity.contents.replace(anchor, refresh + "\n    " + anchor);
    }
    return mod;
  });
};
