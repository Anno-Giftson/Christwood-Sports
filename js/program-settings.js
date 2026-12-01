    const ProgramSettingsTools = (() => {
      function parseResourceLinks(value) {
        const text = String(value || "");
        const links = [];
        if (text.length > 4000) {
          return { valid: false, error: "Public resource links must be 4,000 characters or fewer.", links: [] };
        }

        for (const [index, rawLine] of text.split(/\r?\n/).entries()) {
          const line = rawLine.trim();
          if (!line) continue;
          const divider = line.indexOf("|");
          if (divider <= 0) {
            return { valid: false, error: `Resource line ${index + 1} must use “label | URL” format.`, links: [] };
          }

          const label = line.slice(0, divider).trim();
          const rawUrl = line.slice(divider + 1).trim();
          if (!label || label.length > 120) {
            return { valid: false, error: `Resource line ${index + 1} needs a label of 1–120 characters.`, links: [] };
          }

          let url;
          try {
            url = new URL(rawUrl);
          } catch {
            return { valid: false, error: `Resource line ${index + 1} needs a valid http or https URL.`, links: [] };
          }
          if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
            return { valid: false, error: `Resource line ${index + 1} needs an http or https URL without embedded credentials.`, links: [] };
          }
          links.push({ label, url: url.href });
        }

        return { valid: true, error: "", links };
      }

      return { parseResourceLinks };
    })();

    if (typeof module !== "undefined" && module.exports) {
      module.exports = ProgramSettingsTools;
    }
