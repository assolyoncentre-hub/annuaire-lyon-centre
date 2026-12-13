// Tests du site : `npm test` (navigateur Chromium, sans réseau, avec un faux serveur).
const { defineConfig, devices } = require("@playwright/test");

module.exports = defineConfig({
  testDir: ".",
  // [module billet] tests de la billetterie de la paroisse (billet/tests) en plus de ceux de l'annuaire
  testMatch: ["tests/**/*.spec.js", "billet/tests/**/*.spec.js"],
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  // Animations coupées (réglage « réduire les animations », respecté par le site) : tests plus rapides et stables.
  // Trace : enregistrer celle de chaque test coûte ~20 % du temps de la suite, surtout ses instantanés du DOM. En CI,
  // trace complète au nouvel essai d'un test en échec (téléversée avec test-results/) ; en local, gardée en cas d'échec
  // mais sans instantanés du DOM (actions, captures, console et réseau restent) : `--trace=on` pour la trace complète.
  use: {
    locale: "fr-FR", reducedMotion: "reduce",
    trace: process.env.CI ? "on-first-retry" : { mode: "retain-on-failure", snapshots: false },
  },
  projects: [
    { name: "ordinateur", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 } } },
    // Sur téléphone, seuls les tests marqués @mobile
    { name: "téléphone", grep: /@mobile/, use: { ...devices["Pixel 7"] } },
  ],
});
