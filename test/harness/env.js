"use strict";

// The desktop app runs this proxy inside a hidden Electron window (src/renderer/index.ejs in
// http-interceptor-desktop-app) that has a `window` and a `<div id="root">`. Two dependencies
// read those while they load:
//   - @requestly/requestly-core calls document.getElementById("root") and, when there is no
//     root element, writes its constants onto window.RQ;
//   - node-forge parses window.location.href when a window exists.
// Plain Node has neither, so the proxy fails to load. These two stubs give it what the
// desktop window gives it: a root element (so requestly-core leaves window.RQ alone) and a
// file:// location like the background window's.
if (typeof globalThis.window === "undefined") {
  globalThis.window = { location: new URL("file:///requestly/background/index.html") };
}
if (typeof globalThis.document === "undefined") {
  globalThis.document = { getElementById: (id) => (id === "root" ? {} : null) };
}
