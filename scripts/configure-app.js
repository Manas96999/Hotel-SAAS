const fs = require('fs');
const path = require('path');
let sharp = null;
try {
  sharp = require('sharp');
} catch {
  console.warn('sharp not found, falling back to direct icon copy');
}

const target = (process.argv[2] || 'pos').toLowerCase();

const configs = {
  pos: {
    appId: 'com.whitebliss.pos',
    appName: 'Bliss POS',
    url: 'https://food-qr-gilt.vercel.app/pos',
    scheme: 'com.whitebliss.pos',
    iconSrc: 'icon-pos-512.png'
  },
  captain: {
    appId: 'com.hotelwhitebliss.captain',
    appName: 'Bliss Captain',
    url: 'https://food-qr-gilt.vercel.app/captain',
    scheme: 'com.hotelwhitebliss.captain',
    iconSrc: 'icon-captain-512.png'
  },
  admin: {
    appId: 'com.whitebliss.admin',
    appName: 'Bliss Admin',
    url: 'https://food-qr-gilt.vercel.app/admin/dashboard',
    scheme: 'com.whitebliss.admin',
    iconSrc: 'icon-owner-512.png'
  }
};

const cfg = configs[target];
if (!cfg) {
  console.error(`Unknown target: ${target}. Use 'pos', 'captain', or 'admin'.`);
  process.exit(1);
}

const rootDir = path.resolve(__dirname, '..');

// 1. Update root capacitor.config.json
const capConfigPath = path.join(rootDir, 'capacitor.config.json');
let capConfig = {};
try {
  capConfig = JSON.parse(fs.readFileSync(capConfigPath, 'utf8'));
} catch (e) {
  capConfig = { webDir: "apk-web", bundledWebRuntime: false };
}

capConfig.webDir = "apk-web";
capConfig.appId = cfg.appId;
capConfig.appName = cfg.appName;
capConfig.server = {
  url: cfg.url,
  cleartext: true
};
capConfig.android = {
  allowMixedContent: true,
  captureInput: true,
  webContentsDebuggingEnabled: false
};

fs.writeFileSync(capConfigPath, JSON.stringify(capConfig, null, 2));
console.log(`✓ Updated root capacitor.config.json for ${cfg.appName} -> ${cfg.url}`);

// 2. Update android/app/src/main/res/values/strings.xml
const stringsPath = path.join(rootDir, 'android/app/src/main/res/values/strings.xml');
if (fs.existsSync(stringsPath)) {
  const stringsContent = `<?xml version='1.0' encoding='utf-8'?>
<resources>
    <string name="app_name">${cfg.appName}</string>
    <string name="title_activity_main">${cfg.appName}</string>
    <string name="package_name">${cfg.appId}</string>
    <string name="custom_url_scheme">${cfg.scheme}</string>
</resources>
`;
  fs.writeFileSync(stringsPath, stringsContent);
  console.log(`✓ Updated strings.xml with app_name: "${cfg.appName}" and package_name: "${cfg.appId}"`);
}

// 3. Update android/app/build.gradle applicationId
const gradlePath = path.join(rootDir, 'android/app/build.gradle');
if (fs.existsSync(gradlePath)) {
  let gradleContent = fs.readFileSync(gradlePath, 'utf8');
  gradleContent = gradleContent.replace(
    /applicationId\s+["'][^"']+["']/,
    `applicationId "${cfg.appId}"`
  );
  const runNumber = parseInt(process.env.GITHUB_RUN_NUMBER || '', 10);
  if (Number.isFinite(runNumber) && runNumber > 0) {
    gradleContent = gradleContent.replace(/versionCode\s+\d+/, `versionCode ${runNumber}`);
    gradleContent = gradleContent.replace(/versionName\s+["'][^"']+["']/, `versionName "1.0.${runNumber}"`);
  }
  fs.writeFileSync(gradlePath, gradleContent);
  console.log(`✓ Updated build.gradle with applicationId: "${cfg.appId}"`);
}

// 4. Update android/app/src/main/assets/capacitor.config.json
const assetsCapPath = path.join(rootDir, 'android/app/src/main/assets/capacitor.config.json');
if (fs.existsSync(assetsCapPath)) {
  fs.writeFileSync(assetsCapPath, JSON.stringify(capConfig, null, 2));
  console.log(`✓ Updated android assets capacitor.config.json`);
}

// 5. Update Android Mipmap App Icons for the target app
async function updateAndroidIcons() {
  const srcIcon = path.join(rootDir, 'public', 'icons', cfg.iconSrc);
  const resDir = path.join(rootDir, 'android', 'app', 'src', 'main', 'res');

  if (fs.existsSync(srcIcon) && fs.existsSync(resDir)) {
    const mipmaps = {
      'mipmap-mdpi': 48,
      'mipmap-hdpi': 72,
      'mipmap-xhdpi': 96,
      'mipmap-xxhdpi': 144,
      'mipmap-xxxhdpi': 192
    };

    for (const [folder, size] of Object.entries(mipmaps)) {
      const targetFolder = path.join(resDir, folder);
      if (fs.existsSync(targetFolder)) {
        for (const fileName of ['ic_launcher.png', 'ic_launcher_round.png', 'ic_launcher_foreground.png']) {
          const outPath = path.join(targetFolder, fileName);
          if (sharp) {
            await sharp(srcIcon).resize(size, size).toFile(outPath);
          } else {
            fs.copyFileSync(srcIcon, outPath);
          }
        }
      }
    }
    const anyDpiDir = path.join(resDir, 'mipmap-anydpi-v26');
    for (const xmlName of ['ic_launcher.xml', 'ic_launcher_round.xml']) {
      const xmlPath = path.join(anyDpiDir, xmlName);
      if (fs.existsSync(xmlPath)) fs.unlinkSync(xmlPath);
    }
    const drawableV24 = path.join(resDir, 'drawable-v24', 'ic_launcher_foreground.xml');
    if (fs.existsSync(drawableV24)) fs.unlinkSync(drawableV24);
    console.log(`✓ Updated Android launcher icons for ${cfg.appName} using ${cfg.iconSrc}`);
  } else {
    throw new Error(`Missing icon source or res dir: ${srcIcon}`);
  }
}

updateAndroidIcons().then(() => {
  console.log(`\n🎉 Successfully configured build target for: ${cfg.appName} (${cfg.appId})\n`);
}).catch((err) => {
  console.error(err);
  process.exit(1);
});
