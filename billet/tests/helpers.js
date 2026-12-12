// [module billet] Ouverture des pages de la billetterie dans le navigateur de test : fichier local, faux serveur du
// module (billet/fake-api.js), aucun accès réseau.
const path = require("path");
const { test: base, expect } = require("@playwright/test");
const installBilletFakeApi = require("../fake-api");
const data = require("./data");

const PAGE = "file://" + path.resolve(__dirname, "..", "index.html");
const ADMIN = "file://" + path.resolve(__dirname, "..", "admin.html");
const ENTREES = "file://" + path.resolve(__dirname, "..", "entrees", "index.html");
const GESTION = { "admin@example.org": "toutes", "gestion@example.org": "toutes", "concert@example.org": ["b1"] };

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
  // ouvrirAdmin(adresse, { user, gestion, data }) : back-office, connecté avec user (défaut : administrateur)
  ouvrirAdmin: async ({ page }, use) => {
    await page.route(/^https?:\/\//, route => route.abort());
    await use(async (hash = "", { user = "admin@example.org", gestion = GESTION, data: d = data } = {}) => {
      await page.addInitScript(installBilletFakeApi, { data: d, user, gestion });
      await page.goto(ADMIN + hash);
      await expect(page.locator("#ba-chargement")).toHaveCount(0);
      return page;
    });
  },
  // ouvrirEntrees(suite, { user, google, gestion, data }) : application Entrées (suite : « ?code=…#rejoindre », « #evenements »…)
  ouvrirEntrees: async ({ page }, use) => {
    await page.route(/^https?:\/\//, route => route.abort());
    await use(async (suite = "", { user = null, google = "orga@example.org", gestion = GESTION, data: d = data } = {}) => {
      await page.addInitScript(installBilletFakeApi, { data: d, user, gestion, google });
      await page.goto(ENTREES + suite);
      await expect(page.locator("#en-chargement")).toHaveCount(0);
      return page;
    });
  },
});

// Règle le nombre de billets d'un tarif avec les boutons « + » / « − » (le nombre ne se saisit pas)
async function quantite(page, nom, n) {
  const v = +(await page.getByLabel("Nombre de billets « " + nom + " »").textContent());
  for (let i = v; i < n; i++) await page.getByRole("button", { name: "Un billet « " + nom + " » de plus" }).click();
  for (let i = v; i > n; i--) await page.getByRole("button", { name: "Un billet « " + nom + " » de moins" }).click();
}

// Règle de mise en page : un bouton principal est le plus à droite de sa ligne, collé au bord droit de son conteneur
async function aDroite(loc) {
  const r = await loc.evaluate(b => {
    const p = b.parentElement, cs = getComputedStyle(p), pr = p.getBoundingClientRect(), br = b.getBoundingClientRect();
    const voisins = [...p.querySelectorAll(".btn")].filter(x => x.offsetParent && Math.abs(x.getBoundingClientRect().top - br.top) < 4);
    return { ecart: Math.round(pr.right - parseFloat(cs.paddingRight) - parseFloat(cs.borderRightWidth) - br.right), dernier: voisins.every(x => x.getBoundingClientRect().right <= br.right + 1) };
  });
  expect(r).toEqual({ ecart: 0, dernier: true });
}

// Real WebM video (half a second, recorded from a canvas in the page): the preview can play it
async function videoWebm(page) {
  const b64 = await page.evaluate(async () => {
    const c = document.createElement("canvas"); c.width = 360; c.height = 120;
    const g = c.getContext("2d"), flux = c.captureStream(25), rec = new MediaRecorder(flux, { mimeType: "video/webm" }), morceaux = [];
    rec.ondataavailable = e => morceaux.push(e.data);
    const fin = new Promise(ok => { rec.onstop = ok; });
    rec.start();
    for (let i = 0; i < 12; i++) { g.fillStyle = i % 2 ? "#d00" : "#00d"; g.fillRect(0, 0, 360, 120); await new Promise(r => setTimeout(r, 40)); }
    rec.stop(); await fin;
    const buf = await new Blob(morceaux, { type: "video/webm" }).arrayBuffer();
    let s = ""; new Uint8Array(buf).forEach(x => { s += String.fromCharCode(x); }); return btoa(s);
  });
  return { name: "boucle.webm", mimeType: "video/webm", buffer: Buffer.from(b64, "base64") };
}

module.exports = { test, expect, data, quantite, aDroite, videoWebm };
