// Reads the Soul AT32 file that goes on a keyboard. On chips with no room for
// everything there are two (devices.mjs `setup`, small.mjs soulPart): "setup"
// finds the keys, "everyday" has every feature. Which one goes on is decided
// by one thing: does the keyboard know its keys?
//
// This program is free software: you can redistribute it and/or modify it under
// the terms of the GNU General Public License as published by the Free Software
// Foundation, either version 3 of the License, or (at your option) any later
// version. See <https://www.gnu.org/licenses/>.

export const partFor = (setUp) => (setUp ? "everyday" : "setup");

// What the owner is told while it goes on. why: "keys" (the key finder is
// wanted), "full" (the keys are found, the rest follows), else an update
export const partTitle = (why, name, version) => (why === "keys" ? "Getting Soul ready to find your keys" : why === "full" ? `Putting the full ${name} ${version} on` : `Updating to ${name} ${version}`);

export async function sha256hex(bytes) {
  if (globalThis.crypto?.subtle) {
    const h = await crypto.subtle.digest("SHA-256", bytes);
    return [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, "0")).join("");
  }
  const { createHash } = await import("node:crypto");
  return createHash("sha256").update(bytes).digest("hex");
}

async function bytesOf(file, desktop) {
  if (desktop?.readBundled) { const b = await desktop.readBundled(file); return b?.byteLength ? new Uint8Array(b) : null; }
  const r = await fetch(file, { cache: "no-store" });
  return r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
}

export async function checked(bytes, want, file) {
  if (!bytes) return bytes;
  if (want && (await sha256hex(bytes)) !== want)
    throw new Error(`This program's copy of ${file} is damaged. Get Soul HE again. Nothing was changed.`);
  return bytes;
}

// fw: the entry in devices.mjs. -> { ...fw, file, part, bytes }: part says
// which one it really is ("everyday" too where there is only one).
// No setup file in this program: the everyday one goes on instead (released
// builds from before there were two find keys as well), unless the key finder
// is what it is for (must). A file that is there but damaged is not passed over:
// the caller's own check stops on it.
export async function readPart(fw, part, { desktop = null, must = false } = {}) {
  if (part === "setup" && fw.setup) {
    const bytes = await checked(await bytesOf(fw.setup, desktop).catch(() => null), fw.setupSha256, fw.setup);
    if (bytes) return { ...fw, file: fw.setup, part: "setup", bytes };
    if (must) throw new Error("This program does not have the file with the key finder in it. Get the newest Soul HE and try again. Nothing was changed.");
  }
  const bytes = await checked(await bytesOf(fw.file, desktop), fw.sha256, fw.file);
  if (!bytes) throw new Error(`This program does not have its own copy of ${fw.name || "Soul AT32"} ${fw.version}. Get Soul HE again. Nothing was changed.`);
  return { ...fw, part: "everyday", bytes };
}
