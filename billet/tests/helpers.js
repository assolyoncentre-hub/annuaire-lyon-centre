// [module billet] Ouverture des pages de la billetterie dans le navigateur de test : fichier local, faux serveur du
// module (billet/fake-api.js), aucun accès réseau.
const path = require("path");
const { test: base, expect } = require("@playwright/test");
const installBilletFakeApi = require("../fake-api");
const data = require("./data");

const PAGE = "file://" + path.resolve(__dirname, "..", "index.html");

const test = base.extend({
  // ouvrir(requête, { data }) : charge la page publique avec « ?e=… » ; data remplace les données fictives
  ouvrir: async ({ page }, use) => {
    await page.route(/^https?:\/\//, route => route.abort());
    await use(async (requete = "", options = {}) => {
      await page.addInitScript(installBilletFakeApi, { data: options.data || data });
      await page.goto(PAGE + requete);
      await expect(page.locator("#bt-chargement")).toHaveCount(0);
      return page;
    });
  },
});

module.exports = { test, expect, data };
