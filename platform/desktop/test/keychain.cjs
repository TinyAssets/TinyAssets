// A computer's keychain in the desktop app's end-to-end test (`app.e2e.mjs`), loaded into the
// app's main process before its entry (`-r`), as Electron's `safeStorage` answers where the OS
// has a store: no CI runner has one. Its seal is plain text with a mark, `KEYCHAIN_SEAL` the
// one the store seals with now and `KEYCHAIN_ROTATED` one sealed under a key the system has
// since rotated, which opens and says to seal again. Anything else does not open, as a reset
// keychain's or a cut-short file's would not. With `KEYCHAIN_LOCKED` set it opens but refuses to
// seal, as a locked macOS keychain, or one whose prompt the owner refused, does.
"use strict";
const { safeStorage } = require("electron");

const { KEYCHAIN_SEAL: SEAL, KEYCHAIN_ROTATED: ROTATED, KEYCHAIN_LOCKED: LOCKED } = process.env;
if (!SEAL || !ROTATED) {
  throw new Error("the test keychain is given its two marks");
}

Object.assign(safeStorage, {
  isAsyncEncryptionAvailable: async () => true,
  getSelectedStorageBackend: () => "gnome_libsecret",
  encryptStringAsync: async (text) => {
    if (LOCKED) {
      throw new Error("the keychain is locked");
    }
    return Buffer.from(`${SEAL}${text}`);
  },
  decryptStringAsync: async (sealed) => {
    const text = sealed.toString("utf8");
    for (const [mark, shouldReEncrypt] of [[SEAL, false], [ROTATED, true]]) {
      if (text.startsWith(mark)) {
        return { result: text.slice(mark.length), shouldReEncrypt };
      }
    }
    throw new Error("Error while decrypting the ciphertext provided to " +
                    "safeStorage.decryptString.");
  },
});
