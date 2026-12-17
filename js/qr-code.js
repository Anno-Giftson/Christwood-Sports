// Renders a QR code into a host element. Uses the bundled qrcodejs library;
// falls back to the pass text when the browser cannot render a canvas.
(function (global) {
  "use strict";

  function render(host, text, options = {}) {
    if (!host) return false;
    const value = String(text || "");
    if (!value) return false;
    const size = Math.max(120, Math.min(480, Number(options.width) || 240));
    host.innerHTML = "";
    try {
      if (typeof global.QRCode === "function" && global.QRCode.CorrectLevel) {
        new global.QRCode(host, {
          text: value,
          width: size,
          height: size,
          colorDark: options.colorDark || "#0f172a",
          colorLight: options.colorLight || "#ffffff",
          correctLevel: global.QRCode.CorrectLevel.M
        });
        return true;
      }
    } catch (error) {
      console.warn("Could not render QR code:", error.message);
    }
    return false;
  }

  global.CswQr = { render };
})(window);
