// Parcours utilisateur de bout en bout : `npm run parcours` (hors de `npm test`).
// Ils jouent le site exact de la version de test /dev/ (scripts/site.sh … demo : faux serveur, données fictives gardées
// dans le navigateur, paiement simulé), servi sur ce poste. Aucun appel à la vraie base, à Stripe, à Brevo ni à Google.
const { defineConfig, devices } = require("@playwright/test");

// Port réglable (PARCOURS_PORT) : deux lancements en même temps sur ce poste ne se gênent pas
const PORT = Number(process.env.PARCOURS_PORT) || 8123, DOSSIER = "_parcours/" + PORT;
module.exports = defineConfig({
  testDir: ".",
  testMatch: ["parcours/**/*.spec.js", "billet/parcours/**/*.spec.js"], // [module billet] parcours de la billetterie
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  timeout: 90_000,
  outputDir: "_parcours-resultats/" + PORT, // à part de test-results/, que `npm test` vide
  use: {
    baseURL: `http://127.0.0.1:${PORT}/`,
    locale: "fr-FR", reducedMotion: "reduce", actionTimeout: 10_000,
    trace: process.env.CI ? "on-first-retry" : "retain-on-failure",
  },
  // Site préparé comme en ligne dans _parcours/ (ignoré par git), puis servi sans cache
  webServer: {
    command: `rm -rf ${DOSSIER} && bash scripts/site.sh . ${DOSSIER} parcours demo && python3 -m http.server ${PORT} --bind 127.0.0.1 --directory ${DOSSIER}`,
    url: `http://127.0.0.1:${PORT}/`,
    reuseExistingServer: false,
    stdout: "ignore",
  },
  projects: [
    { name: "ordinateur", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 } } },
    // Sur téléphone (Android et iPhone), seuls les parcours marqués @mobile
    { name: "téléphone", grep: /@mobile/, use: { ...devices["Pixel 7"] } },
    { name: "iphone", grep: /@mobile/, use: { ...devices["iPhone 14"] } },
  ],
});
