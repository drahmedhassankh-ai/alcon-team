// Copies browser builds of the libraries into www/vendor and fills www/config.js from env.
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const vendor = path.join(root, 'www', 'vendor');
fs.mkdirSync(vendor, { recursive: true });

const files = [
  ['@supabase/supabase-js/dist/umd/supabase.js', 'supabase.js', true],
  ['@capacitor/core/dist/capacitor.js', 'capacitor.js', false],
  ['@capacitor/local-notifications/dist/plugin.js', 'local-notifications.js', false],
  ['@capacitor/filesystem/dist/plugin.js', 'filesystem.js', false],
  ['@capacitor/share/dist/plugin.js', 'share.js', false]
];

for (const [src, dst, required] of files) {
  const from = path.join(root, 'node_modules', src);
  const to = path.join(vendor, dst);
  if (fs.existsSync(from)) {
    fs.copyFileSync(from, to);
    console.log('✓', src);
  } else if (required) {
    console.error('✗ missing required file', src);
    process.exit(1);
  } else {
    fs.writeFileSync(to, `/* ${src} not found */\n`);
    console.warn('! missing optional file', src);
  }
}

const url = (process.env.SUPABASE_URL || '').trim();
const key = (process.env.SUPABASE_ANON_KEY || '').trim();
if (url && key) {
  const cfg = path.join(root, 'www', 'config.js');
  fs.writeFileSync(cfg, `window.FALCON_CONFIG = ${JSON.stringify({ SUPABASE_URL: url.replace(/\/$/, ''), SUPABASE_ANON_KEY: key }, null, 2)};\n`);
  console.log('✓ config.js filled from environment');
} else {
  console.log('i SUPABASE_URL / SUPABASE_ANON_KEY not set — the app will ask for them on first launch');
}
