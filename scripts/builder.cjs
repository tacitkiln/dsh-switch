"use strict";
const fs = require("node:fs");
const path = require("node:path");
const recovery = { from:"installer/offline-recovery", to:"offline-recovery", filter:["RECOVERY.*.txt"] };
module.exports = {
  appId:"org.dshswitch.desktop", productName:"DSH Switch", asar:true, npmRebuild:false,
  electronDist:"node_modules/electron/dist", electronFuses:{ runAsNode:true },
  electronLanguages:["en-US","zh-CN","fr","ru","es-ES"],
  directories:{ output:path.join(process.env.DSH_PACKAGE_SESSION,"out"), buildResources:"assets/icons" },
  files:["package.json","src/**/*","locales/*.json","assets/icons/icon.ico"],
  extraResources:[{ from:process.env.DSH_PACKAGE_SESSION, to:"engine", filter:["win-helper.exe"] }, { from:"src/engine", to:"engine" }, { from:"locales", to:"locales" }],
  extraFiles:[recovery],
  win:{ icon:"assets/icons/icon.ico", signExecutable:false, target:["nsis","zip"],
    artifactName:"DSH-Switch-${version}-win-${arch}-portable.${ext}" },
  nsis:{
    oneClick:false, perMachine:false, allowElevation:false, packElevateHelper:false, createDesktopShortcut:"always", createStartMenuShortcut:true,
    shortcutName:"DSH Switch", installerIcon:"assets/icons/icon.ico", uninstallerIcon:"assets/icons/icon.ico",
    installerSidebar:"assets/icons/nsis-sidebar.bmp", installerHeader:"assets/icons/nsis-header.bmp",
    installerLanguages:["en_US","zh_CN","fr_FR","ru_RU","es_ES"], differentialPackage:false,
    useZip:true, preCompressedFileExtensions:[], script:"installer/setup.nsi", include:"installer/installer.nsh",
    artifactName:"DSH-Switch-Setup-${version}-win-${arch}.${ext}"
  },
  afterPack({ appOutDir }) {
    fs.copyFileSync(path.join(process.env.DSH_PACKAGE_SESSION,"helper-locator.cjs"),
      path.join(appOutDir,"resources/engine/core/helper-locator.cjs"));
    // Remove only shipped files. Unknown files in the install directory survive.
    const lines = [];
    function visit(dir) {
      for (const entry of fs.readdirSync(dir, { withFileTypes:true })) {
        const file = path.join(dir, entry.name);
        const rel = path.relative(appOutDir, file);
        if (/["$\r\n]/.test(rel)) throw Error("Invalid installer filename");
        if (entry.isDirectory()) {
          visit(file);
          lines.push('RMDir "$INSTDIR\\' + rel + '"');
        } else {
          lines.push('IfFileExists "$INSTDIR\\' + rel + '" 0 +4', 'ClearErrors',
            'Delete "$INSTDIR\\' + rel + '"', 'IfErrors removalFailed');
        }
      }
    }
    visit(appOutDir);
    fs.writeFileSync(path.join(process.env.DSH_PACKAGE_SESSION,"remove.nsh"), lines.join("\r\n"));
  }
};
