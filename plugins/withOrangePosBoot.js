const { withAndroidManifest } = require('@expo/config-plugins');

module.exports = function withOrangePosBoot(config) {
  return withAndroidManifest(config, (mod) => {
    const manifest = mod.modResults.manifest;
    const permissions = manifest['uses-permission'] ?? (manifest['uses-permission'] = []);
    const permission = 'android.permission.RECEIVE_BOOT_COMPLETED';
    if (!permissions.some((item) => item.$['android:name'] === permission)) {
      permissions.push({ $: { 'android:name': permission } });
    }

    const application = manifest.application?.[0];
    if (!application) throw new Error('Android manifest is missing its application element.');
    const receivers = application.receiver ?? (application.receiver = []);
    const receiverName = 'com.orangepos.boot.OrangePosBootReceiver';
    let receiver = receivers.find((item) => item.$?.['android:name'] === receiverName);
    if (!receiver) {
      receiver = {
        $: {
          'android:name': receiverName,
          'android:enabled': 'true',
          'android:exported': 'false',
        },
        'intent-filter': [{ action: [{ $: { 'android:name': 'android.intent.action.BOOT_COMPLETED' } }] }],
      };
      receivers.push(receiver);
    } else {
      const filters = receiver['intent-filter'] ?? (receiver['intent-filter'] = []);
      if (!filters.some((filter) => filter.action?.some((action) => action.$?.['android:name'] === 'android.intent.action.BOOT_COMPLETED'))) {
        filters.push({ action: [{ $: { 'android:name': 'android.intent.action.BOOT_COMPLETED' } }] });
      }
    }

    const activities = application.activity ?? [];
    const mainActivity = activities.find((activity) => {
      const name = activity.$?.['android:name'] ?? '';
      return name === '.MainActivity' || name.endsWith('.MainActivity');
    });
    if (!mainActivity) throw new Error('Android manifest is missing the Expo MainActivity.');
    const filters = mainActivity['intent-filter'] ?? (mainActivity['intent-filter'] = []);
    const homeFilterExists = filters.some((filter) =>
      filter.action?.some((action) => action.$?.['android:name'] === 'android.intent.action.MAIN') &&
      filter.category?.some((category) => category.$?.['android:name'] === 'android.intent.category.HOME') &&
      filter.category?.some((category) => category.$?.['android:name'] === 'android.intent.category.DEFAULT'),
    );
    if (!homeFilterExists) {
      filters.push({
        action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }],
        category: [
          { $: { 'android:name': 'android.intent.category.HOME' } },
          { $: { 'android:name': 'android.intent.category.DEFAULT' } },
        ],
      });
    }
    return mod;
  });
};
