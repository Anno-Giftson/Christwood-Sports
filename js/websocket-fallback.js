    // Gracefully fall back (instead of crashing) if a sandbox blocks WebSockets. Realtime works normally everywhere else.
    (function() {
      try {
        const OriginalWebSocket = window.WebSocket;
        if (OriginalWebSocket) {
          window.WebSocket = function(url, protocols) {
            try {
              return new OriginalWebSocket(url, protocols);
            } catch (err) {
              if (err.name === 'SecurityError' || (err.message && err.message.includes('Canvas'))) {
                console.warn('WebSocket connection blocked by Canvas environment. Realtime live-sync disabled gracefully.');
                return {
                  readyState: 3, // CLOSED
                  close: function() {},
                  send: function() {},
                  addEventListener: function() {},
                  removeEventListener: function() {},
                  dispatchEvent: function() { return true; }
                };
              }
              throw err;
            }
          };
          window.WebSocket.prototype = OriginalWebSocket.prototype;
          window.WebSocket.CONNECTING = OriginalWebSocket.CONNECTING;
          window.WebSocket.OPEN = OriginalWebSocket.OPEN;
          window.WebSocket.CLOSING = OriginalWebSocket.CLOSING;
          window.WebSocket.CLOSED = OriginalWebSocket.CLOSED;
        }
      } catch(e) {}
    })();
