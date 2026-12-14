// electron-builder afterPack hook: put the Soul HE icon and name on the
// program's own .exe. electron-builder normally does this with rcedit, which
// needs Windows (or wine); resedit does the same in plain JavaScript.
const fs = require("fs");
const path = require("path");
const R = require("resedit");

function setIcon(exePath, icoPath, version) {
  const exe = R.NtExecutable.from(fs.readFileSync(exePath), { ignoreCert: true });
  const res = R.NtExecutableResource.from(exe);
  const ico = R.Data.IconFile.from(fs.readFileSync(icoPath));
  const groups = R.Resource.IconGroupEntry.fromEntries(res.entries);
  const id = groups.length ? groups[0].id : 1, lang = groups.length ? groups[0].lang : 1033;
  R.Resource.IconGroupEntry.replaceIconsForResource(res.entries, id, lang, ico.icons.map((i) => i.data));
  const vi = R.Resource.VersionInfo.fromEntries(res.entries)[0];
  const [maj, min, pat] = version.split(".").map(Number);
  const lng = vi.getAllLanguagesForStringValues()[0] || { lang: 1033, codepage: 1200 };
  vi.setStringValues(lng, {
    CompanyName: "SoulTweaks", FileDescription: "Soul HE", ProductName: "Soul HE",
    InternalName: "Soul HE", OriginalFilename: "Soul HE.exe", FileVersion: version, ProductVersion: version,
    LegalCopyright: "SoulTweaks. GPL-3.0 (Electron: MIT)",
  });
  vi.setFileVersion(maj, min, pat, 0, lng.lang);
  vi.setProductVersion(maj, min, pat, 0, lng.lang);
  vi.outputToResourceEntries(res.entries);
  res.outputResource(exe);
  fs.writeFileSync(exePath, Buffer.from(exe.generate()));
}

module.exports = async (context) => {
  if (context.electronPlatformName !== "win32") return;
  const name = context.packager.appInfo.productFilename + ".exe";
  setIcon(path.join(context.appOutDir, name), path.join(__dirname, "build", "icon.ico"), context.packager.appInfo.version);
  console.log(`  • Soul HE icon and version info set on ${name}`);
};
module.exports.setIcon = setIcon;
