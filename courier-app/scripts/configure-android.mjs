import fs from 'node:fs';
import path from 'node:path';

const root = path.join('android', 'app', 'src', 'main');
const manifest = path.join(root, 'AndroidManifest.xml');
if (!fs.existsSync(manifest)) throw Error('AndroidManifest.xml missing; run npx cap add android first');
const permissions = [
  'ACCESS_COARSE_LOCATION', 'ACCESS_FINE_LOCATION', 'ACCESS_NETWORK_STATE', 'CAMERA',
  'FOREGROUND_SERVICE', 'FOREGROUND_SERVICE_LOCATION', 'POST_NOTIFICATIONS'
];
let xml = fs.readFileSync(manifest, 'utf8');
const missing = permissions.filter(name => !xml.includes(`android:name="android.permission.${name}"`));
if (missing.length) {
  xml = xml.replace('<application', missing.map(name => `<uses-permission android:name="android.permission.${name}" />`).join('\n    ') + '\n    <application');
}
if (!xml.includes('android:name=".CourierLocationService"')) {
  xml = xml.replace('</application>', '    <service android:name=".CourierLocationService" android:exported="false" android:foregroundServiceType="location" />\n    </application>');
}
fs.writeFileSync(manifest, xml);

const java = path.join(root, 'java', 'tj', 'burger', 'courier');
for (const file of ['CourierLocationService.java', 'CourierTrackingPlugin.java']) {
  fs.copyFileSync(path.join('native', 'android', file), path.join(java, file));
}
// Системное уведомление использует те же переводы, что и приложение.
const locale = code => JSON.parse(fs.readFileSync(path.join('..', 'mobile-shared', 'locales', code + '.json'), 'utf8'));
const [ru, tg] = [locale('ru'), locale('tg')];
const notifications = {
  channel: 'GPS-и расонидан',
  title: 'GPS-и расонидан фаъол аст',
  message: 'Мавқеи шумо барои фармоиши фаъол фиристода мешавад.',
  stop: 'Қатъ кардани GPS',
};
const translations = Object.entries(notifications).map(([name, key]) =>
  `    static String ${name}(boolean tajik) { return tajik ? ${JSON.stringify(tg[key] || key)} : ${JSON.stringify(ru[key])}; }`
).join('\n');
fs.writeFileSync(path.join(java, 'CourierStrings.java'),
  'package tj.burger.courier;\n\nfinal class CourierStrings {\n' + translations + '\n}\n');
const activity = path.join(java, 'MainActivity.java');
const source = fs.readFileSync(activity, 'utf8');
if (!source.includes('registerPlugin(CourierTrackingPlugin.class)')) {
  fs.writeFileSync(activity, source.replace(/extends BridgeActivity\s*\{/, `extends BridgeActivity {
    @Override
    public void onCreate(android.os.Bundle savedInstanceState) {
        registerPlugin(CourierTrackingPlugin.class);
        super.onCreate(savedInstanceState);
    }
`));
}
console.log('Courier foreground location service, notifications and camera configured.');

// Версия сборки сохраняется при повторной генерации проекта Capacitor.
const gradle = path.join('android', 'app', 'build.gradle');
const build = fs.readFileSync(gradle, 'utf8');
fs.writeFileSync(gradle, build.replace(/\bversionCode\s+[12]\b/, 'versionCode 3')
  .replace(/\bversionName\s+"(?:1\.0|1\.1\.0)"/, 'versionName "1.2.0"'));
