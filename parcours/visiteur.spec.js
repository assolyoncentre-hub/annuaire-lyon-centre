// Parcours 1 : un visiteur trouve un staff, lui écrit ; un administrateur retrouve le message.
const { test, expect, adminListe, visiter, connecter } = require("./helpers");

// Compte les recherches par nom terminées (window.__recherches), avec un délai de réseau, pour le test du bug corrigé plus bas
const rechercheSuivie = (page, delai = 0) => page.evaluate(d => {
  const f = window.__api.searchPeople;
  window.__recherches = 0;
  window.__api.searchPeople = async (...a) => {
    try { await new Promise(r => setTimeout(r, d)); return await f.apply(window.__api, a); } finally { setTimeout(() => window.__recherches++, 50); }
  };
}, delai);

// Choix d'un pôle dans l'annuaire public : sur téléphone, les filtres sont repliés derrière « Filtrer par pôle »
async function pole(page, nom) {
  const replie = page.locator(".filt-toggle[aria-controls='filters']");
  if (await replie.isVisible() && (await replie.getAttribute("aria-expanded")) !== "true") await replie.click();
  await page.locator("#filters .chip", { hasText: nom }).click();
}

test("visiteur : filtre par pôle, recherche, message à un staff, reçu dans l'administration @mobile", async ({ page }) => {
  await visiter(page);
  // Rien de privé n'est affiché au public
  await expect(page.locator("body")).not.toContainText("@example.org");
  await expect(page.locator("body")).not.toContainText("06 39 98");

  // Il parcourt d'abord le pôle « Le dimanche » : ses staffs et ses responsables (noms seulement)
  await pole(page, "Le dimanche");
  await expect(page.locator("#resp p")).toContainText("Responsables du pôle :");
  await expect(page.locator(".card .tag")).toHaveText(Array(await page.locator(".card").count()).fill("Le dimanche"));
  await expect(page.locator("#resp")).not.toContainText("@");
  await pole(page, "Tous");
  await expect(page.locator("#resp p")).toHaveCount(0);

  // Puis il cherche « baptême », ouvre la carte et voit qui contacter
  await page.getByPlaceholder("Rechercher un staff, une personne…").fill("bapt");
  const carte = page.locator(".card", { has: page.getByRole("heading", { name: "Baptême bébé", exact: true }) });
  await expect(carte).toBeVisible();
  await carte.getByText("Qui contacter ?").click();
  await expect(carte.locator(".contact li").first()).toHaveText("Damien de LAFORÊT");
  await expect(carte).not.toContainText("@");

  // Il écrit un message, oublie la civilité, puis l'envoie
  await carte.getByRole("button", { name: /Message/ }).click();
  const fenetre = page.locator("#modal");
  await expect(fenetre).toBeVisible();
  await expect(fenetre).toContainText("Damien de LAFORÊT et Magali de LAFORÊT");
  await fenetre.getByLabel("Mon prénom").fill("Jeanne");
  await fenetre.getByLabel("Mon nom").fill("Parcours");
  await fenetre.getByLabel("Mon adresse e-mail").fill("jeanne.parcours@example.org");
  await fenetre.getByLabel("Message", { exact: true }).fill("Bonjour, nous aimerions faire baptiser notre fille au printemps.");
  await fenetre.getByRole("button", { name: /Envoyer/ }).click();
  await expect(fenetre).toBeVisible(); // civilité manquante
  await fenetre.getByLabel("Civilité").selectOption("Madame");
  await fenetre.getByRole("button", { name: /Envoyer/ }).click();
  await expect(fenetre).toBeHidden();
  await expect(page.locator("#toast")).toBeVisible();

  // Un administrateur se connecte et le retrouve dans les messages
  await connecter(page, "admin@example.org");
  await adminListe(page, "Messages");
  const message = page.locator(".msg-row", { hasText: "Jeanne Parcours" });
  await expect(message).toContainText("Madame Jeanne Parcours");
  await expect(message).toContainText("Baptême bébé");
});

// Bug corrigé, trouvé par ce parcours : la réponse de la recherche par nom (150 ms puis la base) redessinait toute la
// grille, ce qui refermait une section « Qui contacter ? » ouverte entre-temps.
test("« Qui contacter ? » ouvert juste après la recherche reste ouvert @mobile", async ({ page }) => {
  await visiter(page);
  await page.getByPlaceholder("Rechercher un staff, une personne…").fill("bapt");
  const carte = page.locator(".card", { has: page.getByRole("heading", { name: "Baptême bébé", exact: true }) });
  await carte.getByText("Qui contacter ?").click();
  await page.waitForTimeout(800);
  await expect(carte.locator("details")).toHaveAttribute("open", "", { timeout: 1000 });
});

// Bug corrigé, trouvé par ce parcours : la réponse de la recherche par nom (150 ms après la frappe, plus le réseau)
// redessinait la grille si les noms du « Qui contacter ? » ouvert étaient arrivés entre-temps : le bouton « Message » était
// remplacé, et un clic ou un toucher à ce moment perdu (vu sur iPhone), comme le focus clavier.
test("la réponse de la recherche par nom laisse en place le bouton « Message » déjà affiché @mobile", async ({ page }) => {
  await visiter(page);
  await rechercheSuivie(page, 400); // réseau lent : la recherche répond après l'arrivée des noms
  await page.getByPlaceholder("Rechercher un staff, une personne…").fill("bapt");
  const carte = page.locator(".card", { has: page.getByRole("heading", { name: "Baptême bébé", exact: true }) });
  await carte.getByText("Qui contacter ?").click();
  await expect(carte.locator(".contact li").first()).toHaveText("Damien de LAFORÊT");
  await page.evaluate(() => { window.__bouton = document.querySelector(".contact[open] .msg"); });
  await page.waitForFunction(() => window.__recherches > 0);
  expect(await page.evaluate(() => window.__bouton.isConnected), "le bouton « Message » est resté le même").toBe(true);
});
