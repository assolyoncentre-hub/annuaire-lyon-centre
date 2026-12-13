// Parcours 1 : un visiteur trouve un staff, lui écrit ; un administrateur retrouve le message.
const { test, expect, visiter, connecter, onglet } = require("./helpers");

test("visiteur : recherche, message à un staff, reçu dans l'administration @mobile", async ({ page }) => {
  await visiter(page);
  // Rien de privé n'est affiché au public
  await expect(page.locator("body")).not.toContainText("@example.org");
  await expect(page.locator("body")).not.toContainText("06 39 98");

  // Il cherche « baptême », ouvre la carte et voit qui contacter
  await page.getByPlaceholder("Rechercher un staff, une personne…").fill("bapt");
  const carte = page.locator(".card", { has: page.getByRole("heading", { name: "Baptême bébé", exact: true }) });
  await expect(carte).toBeVisible();
  await page.waitForTimeout(500); // le temps de lire les résultats (voir le bug connu plus bas)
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
  await onglet(page, "Admin");
  if (await page.locator("#admin-nav-sel").isVisible()) await page.locator("#admin-nav-sel").selectOption({ label: "Messages" });
  else await page.locator("#tab-messages").click();
  const message = page.locator(".msg-row", { hasText: "Jeanne Parcours" });
  await expect(message).toContainText("Madame Jeanne Parcours");
  await expect(message).toContainText("Baptême bébé");
});

// Bug connu, trouvé par ce parcours : la réponse de la recherche par nom (150 ms puis la base) redessine toute la
// grille, ce qui referme une section « Qui contacter ? » ouverte entre-temps. Ce test passera au rouge une fois
// le bug corrigé : retirer alors test.fail et la pause du parcours ci-dessus.
test("bug connu : « Qui contacter ? » ouvert juste après la recherche se referme tout seul @mobile", async ({ page }) => {
  test.fail();
  await visiter(page);
  await page.getByPlaceholder("Rechercher un staff, une personne…").fill("bapt");
  const carte = page.locator(".card", { has: page.getByRole("heading", { name: "Baptême bébé", exact: true }) });
  await carte.getByText("Qui contacter ?").click();
  await page.waitForTimeout(800);
  await expect(carte.locator("details")).toHaveAttribute("open", "", { timeout: 1000 });
});
