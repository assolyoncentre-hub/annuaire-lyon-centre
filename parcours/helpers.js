// Parcours utilisateur : outils communs. Le site est celui de la version de test (faux serveur, code 123456),
// servi par playwright.parcours.config.js ; tout appel hors de ce poste (polices, CDN) est coupé.
const { test: base, expect } = require("@playwright/test");

const CODE = "123456";

const test = base.extend({
  context: async ({ context }, use) => {
    await context.route(url => !/^https?:\/\/127\.0\.0\.1[:/]/.test(url.href) && /^https?:/.test(url.href), route => route.abort());
    await use(context);
  },
});

// Ouvre le site comme un visiteur qui tape l'adresse (hash : « #entraide »…)
async function visiter(page, hash = "") {
  await page.goto("./" + hash);
  await expect(page.locator("#count")).not.toHaveText(/Chargement/);
}

// Saisit l'adresse et le code dans l'écran de connexion déjà affiché
async function saisirCode(page, email) {
  await page.getByLabel("Votre adresse e-mail").fill(email);
  await page.locator("#otp-send").click();
  await expect(page.locator("#otp-code-form")).toBeVisible();
  await page.locator("#otp-code").fill(CODE);
}

// Connexion par le bouton du compte, en haut à droite
async function connecter(page, email) {
  await page.locator("#admin-link").click();
  await expect(page.locator("#admin-login")).toBeVisible();
  await saisirCode(page, email);
  await expect(page.locator("#admin-login")).toBeHidden();
  await expect(page.locator("#admin-label")).not.toHaveText("Connexion");
}

// Menu du compte → Se déconnecter
async function deconnecter(page) {
  await page.locator("#admin-link").click();
  await page.getByRole("button", { name: "Se déconnecter" }).click();
  await expect(page.locator("#admin-label")).toHaveText("Connexion");
}

// Création d'un compte depuis l'écran de connexion déjà affiché : adresse inconnue, code, profil obligatoire, bienvenue
async function creerCompte(page, { email, civilite = "Madame", prenom, nom, telephone = "" }) {
  await saisirCode(page, email);
  await expect(page.locator("#creation-view")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Mon profil" }).first()).toBeVisible();
  const profil = page.locator("#creation-view");
  await profil.getByLabel("Civilité").selectOption(civilite);
  await profil.getByLabel("Prénom", { exact: true }).fill(prenom);
  await profil.getByLabel("Nom", { exact: true }).fill(nom);
  if (telephone) await profil.getByLabel(/Téléphone/).fill(telephone);
  await profil.getByLabel(/J'accepte/).check();
  await profil.getByRole("button", { name: "Créer mon compte" }).click();
  await expect(page.locator("#cr-titre")).toHaveText(`Bienvenue ${prenom} !`);
  await page.locator("#cr-continuer").click();
  await expect(page.locator("#creation-view")).toBeHidden();
  await expect(page.locator("#admin-label")).toHaveText(prenom);
}

// Ouvre un onglet du haut (Propositions, Entraide, Leaders, Billetterie, Administration)
async function onglet(page, nom) {
  const lien = page.locator("#sw-prop, #sw-entr, #sw-serv, #sw-billet, #sw-admin").filter({ hasText: nom });
  await lien.click();
  await expect(lien).toHaveAttribute("aria-current", "page");
}

// Administration : choisit une liste (Staffs, Pôles, Contacts, Messages…), menu à gauche ou liste déroulante sur téléphone
async function adminListe(page, nom) {
  await onglet(page, "Admin");
  const sel = page.locator("#admin-nav-sel");
  if (await sel.isVisible()) await sel.selectOption(nom.toLowerCase());
  else await page.getByRole("tab", { name: nom }).click();
}

module.exports = { adminListe, test, expect, CODE, visiter, saisirCode, creerCompte, connecter, deconnecter, onglet };
