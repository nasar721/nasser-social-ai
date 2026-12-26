import { readFile, writeFile } from 'node:fs/promises';

const manifestPath = 'android/app/src/main/AndroidManifest.xml';
let xml = await readFile(manifestPath, 'utf8');
const activityPattern = /<activity\b(?=[^>]*android:name="[^"]*MainActivity")[\s\S]*?<\/activity>/;
const match = xml.match(activityPattern);
if (!match) throw new Error('MainActivity declaration was not found in AndroidManifest.xml');

const callbackFilter = [
  '            <intent-filter>',
  '                <action android:name="android.intent.action.VIEW" />',
  '                <category android:name="android.intent.category.DEFAULT" />',
  '                <category android:name="android.intent.category.BROWSABLE" />',
  '                <data android:scheme="com.nasar721.nassersocialai" android:host="auth" android:pathPrefix="/callback" />',
  '            </intent-filter>'
].join('\n');
if (!xml.includes('android:scheme="com.nasar721.nassersocialai"')) {
  xml = xml.replace(activityPattern, match[0].replace('</activity>', callbackFilter + '\n        </activity>'));
  await writeFile(manifestPath, xml);
}
console.log('Android OAuth deep-link intent filter is configured.');
