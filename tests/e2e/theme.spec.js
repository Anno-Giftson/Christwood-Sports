const { test, expect } = require("@playwright/test");

test.describe("Theme color scheme", () => {
  test("a saved light theme keeps native controls light on a dark OS", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.addInitScript(() => localStorage.setItem("csw-theme", "light"));
    await page.goto("/index.html", { waitUntil: "domcontentloaded" });

    const theme = await page.evaluate(() => {
      const input = document.getElementById("login-email");
      const card = document.querySelector("#login-modal > div");
      const parse = (value) => value.match(/\d+/g).map(Number);
      return {
        dark: document.documentElement.classList.contains("dark"),
        colorScheme: document.documentElement.style.colorScheme,
        inputBg: parse(getComputedStyle(input).backgroundColor),
        cardBg: parse(getComputedStyle(card).backgroundColor),
      };
    });

    expect(theme.dark).toBe(false);
    expect(theme.colorScheme).toBe("light");
    expect(theme.inputBg).toEqual(theme.cardBg);
    expect(theme.inputBg[0]).toBeGreaterThan(200);
  });
});
