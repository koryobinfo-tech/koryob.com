// Capacitor regenerates android/ in CI; keep necessary foreground GPS permissions.
import fs from 'node:fs';
import path from 'node:path';
const file=path.join('android','app','src','main','AndroidManifest.xml');
if(!fs.existsSync(file))throw new Error('AndroidManifest.xml not generated. Run npx cap add android first.');
let xml=fs.readFileSync(file,'utf8');
const additions=[
  'android.permission.ACCESS_COARSE_LOCATION',
  'android.permission.ACCESS_FINE_LOCATION'
].filter(permission=>!xml.includes('android:name="'+permission+'"'))
 .map(permission=>'<uses-permission android:name="'+permission+'" />').join('\n    ');
if(additions){
  if(!xml.includes('<application'))throw new Error('Invalid Android Manifest');
  xml=xml.replace('<application',additions+'\n    <application');
}
if(!xml.includes('android:windowSoftInputMode='))
  xml=xml.replace(/(<activity\b)/, '$1 android:windowSoftInputMode="adjustResize"');
fs.writeFileSync(file,xml);
console.log('Foreground location permissions configured.');

const java = path.join('android', 'app', 'src', 'main', 'java', 'tj', 'burger', 'delivery');
fs.copyFileSync(path.join('native', 'android', 'DeliveryPointPlugin.java'), path.join(java, 'DeliveryPointPlugin.java'));
const activity = path.join(java, 'MainActivity.java');
let source = fs.readFileSync(activity, 'utf8');
if (!source.includes('registerPlugin(DeliveryPointPlugin.class)')) {
  fs.writeFileSync(activity, source.replace(/extends BridgeActivity\s*\{/, `extends BridgeActivity {
    @Override
    public void onCreate(android.os.Bundle savedInstanceState) {
        registerPlugin(DeliveryPointPlugin.class);
        super.onCreate(savedInstanceState);
    }
`));
}

fs.copyFileSync(path.join('native','android','TfsTelegramLinkPlugin.java'),path.join(java,'TfsTelegramLinkPlugin.java'));
source=fs.readFileSync(activity,'utf8');
if(!source.includes('registerPlugin(TfsTelegramLinkPlugin.class)')){
  if(!source.includes('registerPlugin(DeliveryPointPlugin.class);'))throw new Error('MainActivity plugin registration missing');
  fs.writeFileSync(activity,source.replace('registerPlugin(DeliveryPointPlugin.class);','registerPlugin(DeliveryPointPlugin.class);\n        registerPlugin(TfsTelegramLinkPlugin.class);'));
}

// Версия сборки сохраняется при повторной генерации проекта Capacitor.
const gradle = path.join('android', 'app', 'build.gradle');
const build = fs.readFileSync(gradle, 'utf8');
fs.writeFileSync(gradle, build.replace(/\bversionCode\s+[12]\b/, 'versionCode 3')
  .replace(/\bversionName\s+"(?:1\.0|1\.1\.0)"/, 'versionName "1.2.0"'));
