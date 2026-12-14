// What the page may ask the program for: the bundled firmware and a stock
// backup. Everything else goes through WebHID in the page itself.
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("soulDesktop", {
  readBundled: (rel) => ipcRenderer.invoke("read-bundled", rel),
  downloadStock: (vid, boot) => ipcRenderer.invoke("download-stock", vid, boot),
});
