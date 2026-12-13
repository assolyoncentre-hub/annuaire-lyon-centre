// [module billet] Outils des parcours de la billetterie.
// Chaque personne a son appareil (contexte de navigateur) ; comme sur /dev/, les données de la billetterie vivent dans
// le navigateur : on les fait passer d'un appareil à l'autre (passer()), comme le ferait la vraie base.
const { test, expect, visiter, connecter, onglet } = require("../../parcours/helpers");

const DONNEES = "billet-dev:donnees-v3";

// Données de la billetterie d'un appareil à l'autre ; la page d'arrivée est rechargée
async function passer(de, vers) {
  const d = await de.evaluate(k => localStorage.getItem(k), DONNEES);
  await vers.evaluate(([k, v]) => localStorage.setItem(k, v), [DONNEES, d]);
  await vers.reload();
}
const local = d => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);

async function bureau(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "fr-FR", reducedMotion: "reduce", baseURL: test.info().project.use.baseURL });
  await ctx.route(u => /^https?:/.test(u.href) && !/^https?:\/\/127\.0\.0\.1[:/]/.test(u.href), r => r.abort());
  return ctx.newPage();
}

// --- 10. Le gestionnaire (nouvel appareil) se connecte, crée et publie une billetterie depuis l'onglet Billetterie ; tarifs : [[nom, prix en euros]] ; code : [code, pourcentage] ; jauge : jauge totale (places restantes affichées).
// Renvoie le back-office (cadre) et le lien à diffuser.
async function creerBilletterie(gestion, { nom, slug, theme, tarifs, code = null, jauge = null }) {
  await visiter(gestion);
  await connecter(gestion, "admin@example.org");
  await onglet(gestion, "Billetterie");
  const bo = gestion.frameLocator("#billet-cadre");
  await bo.getByRole("link", { name: "Nouvelle billetterie" }).click();
  await bo.getByLabel("Nom de l'événement").fill(nom);
  await expect(bo.getByLabel("Adresse web")).toHaveValue(slug);
  const maintenant = new Date();
  await bo.getByLabel("Début", { exact: true }).fill(local(maintenant));
  await bo.getByLabel("Fin", { exact: true }).fill(local(new Date(maintenant.getTime() + 3 * 36e5)));
  await bo.getByLabel(/^Thème/).fill(theme); // seul titre de la page d'achat (le nom de l'événement n'y figure pas)
  await bo.getByLabel("Code postal").fill("69002");
  await bo.getByLabel("Ville").fill("Lyon");
  await bo.getByRole("button", { name: "Créer la billetterie" }).click();
  await expect(bo.locator("#ba-toast")).toHaveText("Billetterie créée : ajoutez maintenant ses tarifs");

  // Catalogue : tarifs, code promo
  for (const [t, prix] of tarifs) {
    await bo.getByRole("button", { name: "Ajouter un tarif" }).click();
    await bo.getByLabel("Nom du tarif").fill(t);
    await bo.getByLabel("Prix (€)").fill(prix);
    await bo.getByRole("dialog").getByRole("button", { name: "Enregistrer" }).click();
    await expect(bo.getByRole("dialog")).toBeHidden();
  }
  if (code) {
    await bo.getByRole("button", { name: "Ajouter un code" }).click();
    await bo.getByLabel("Code", { exact: true }).fill(code[0]);
    await bo.getByRole("spinbutton", { name: "Pourcentage" }).fill(code[1]);
    await bo.getByRole("dialog").getByRole("button", { name: "Enregistrer" }).click();
    await expect(bo.locator("#ba-codes")).toContainText(code[0]);
  }
  // Jauges et limites
  if (jauge) {
    await bo.getByRole("link", { name: "3. Jauges et limites" }).click();
    await bo.getByLabel("Limite : Jauge totale").fill(String(jauge));
    await bo.getByLabel("Afficher les places restantes : Jauge totale").check();
    await bo.locator("#ba-enregistrer").click();
    await expect(bo.locator("#ba-toast")).toHaveText("Limites enregistrées");
  }

  // Publication, puis le lien à diffuser
  await bo.getByRole("link", { name: "1. La billetterie" }).click();
  await bo.getByLabel("État").selectOption("public");
  await bo.getByRole("button", { name: "Enregistrer" }).click();
  await expect(bo.locator("#ba-toast")).toHaveText("Modifications enregistrées");
  await bo.getByRole("link", { name: "Diffuser" }).click();
  const lien = await bo.locator("#ba-lien").inputValue();
  expect(lien).toMatch(new RegExp("billet/\\?e=" + slug + "$"));
  return { bo, lien };
}

// L'acheteur ouvre sur son appareil le lien diffusé (les données de la billetterie arrivent d'abord)
async function ouvrirLien(de, page, lien) {
  await page.goto("./billet/");
  await passer(de, page);
  await page.goto(lien.replace(/^.*\/billet\//, "./billet/"));
}

module.exports = { DONNEES, passer, local, bureau, creerBilletterie, ouvrirLien };
