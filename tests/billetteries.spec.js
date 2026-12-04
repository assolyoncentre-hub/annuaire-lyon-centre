// Onglet « Billetteries » de l'administration : tableau de bord des événements HelloAsso, en lecture seule
// (fonction « billetteries », imitée par le faux serveur avec les données de tests/data.js).
const { test, expect, ADMIN, calls } = require("./helpers");
const axePath = require.resolve("axe-core/axe.min.js");
const audit = async page => {
  await page.addScriptTag({ path: axePath });
  const r = await page.evaluate(() => axe.run({ exclude: [[".bi-choix .chip"], [".bi-chaine .en-carte.conf .n"]] }, { // puces (texte blanc sur la couleur de la conférence) et total (chiffre à sa couleur) : contraste faible assumé
     runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] }));
  return r.violations.map(v => v.id + " : " + v.help + " (" + v.nodes.map(n => n.target.join(" ")).slice(0, 3).join(", ") + ")");
};

test("billetteries : sélection des conférences, indicateurs, détail d'un événement, participants et export @mobile", async ({ open, page }) => {
  await open({ user: ADMIN, hash: "#admin/billetteries" });
  await expect(page.locator("#tab-billetteries")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#admin-tools")).toBeHidden();
  await expect(page.locator("#add-btn")).toBeHidden();
  const carte = l => page.locator(".en-carte", { hasText: l }).locator(".n");
  // Sélection multiple : les conférences Lyon Centre seulement (la plus récente en tête), toutes cochées au départ
  const puce = n => page.locator(".bi-choix .chip", { hasText: n });
  await expect(page.locator(".bi-choix .chip")).toHaveText(["2027 – Pass week-end", "2027 – Dîner des intervenants", "2026 – Inspire le monde"]);
  await expect(page.locator('.bi-choix .chip[aria-pressed="true"]')).toHaveCount(3);
  await expect(page.locator(".bi-choix .chip", { hasText: "Concert" })).toHaveCount(0); // autres billetteries : jamais affichées
  // La chaîne total › payants › avec réduction › invitations (billet à 0 €, sans les annulés) : une par conférence cochée
  const SLUG = { "Pass week-end": "pelerinage-fourviere", "Dîner": "diner-paroissial", "Inspire": "kermesse" };
  const chaine = n => page.locator(".bi-conf", { has: page.locator('[data-bi-ouvrir="' + SLUG[n] + '"]') });
  const maillon = (n, l) => chaine(n).locator(".bi-chaine .en-carte", { hasText: l }).locator(".n");
  await expect(page.locator(".bi-conf")).toHaveCount(3);
  await expect(page.locator(".bi-conf-t b")).toHaveText(["2027", "2027", "2026"]); // juste l'année
  await expect(chaine("Dîner").locator(".en-carte.conf")).toHaveCSS("border-top-color", "rgb(244, 114, 48)"); // contour à la couleur de la conférence
  await expect(maillon("Dîner", "Billets HelloAsso")).toHaveText("5");
  // Payants (plein tarif) + avec réduction (tarif Enfant, moins cher) + invitations = total
  await expect(maillon("Dîner", "Payants")).toHaveText("3");
  await expect(chaine("Dîner").locator(".en-carte", { hasText: "Avec réduction" })).toContainText("1Avec réduction");
  await expect(chaine("Dîner").locator(".en-carte", { hasText: "Invitations" })).toContainText("1Invitations · 20 %");
  await expect(maillon("Inspire", "Billets HelloAsso")).toHaveText("2");
  await expect(chaine("Pass week-end").locator(".en-carte", { hasText: "Invitations" }).locator(".l")).toHaveText("Invitations"); // 0 % : pas affiché
  // Interrupteur Billets / Recettes : les mêmes parts en euros (options comprises), l'égalité tient toujours
  const vue = page.getByRole("switch", { name: "Afficher le revenu plutôt que le nombre de billets" });
  await vue.click();
  await expect(vue).toHaveAttribute("aria-checked", "true");
  await expect(page.locator("#bi-chaine h2")).toHaveText("Billetterie");
  // En revenu, les dons s'ajoutent : le total est le « collecté » de HelloAsso (45 + 5 + 20 = 70 €) ; pas de carte Invitations (toujours 0 €)
  await expect(maillon("Dîner", "Recettes HelloAsso")).toHaveText(/^70\s€$/);
  await expect(maillon("Dîner", "Dons")).toHaveText(/^20\s€$/);
  await chaine("Dîner").locator(".en-carte", { hasText: "Dons" }).click();
  const popDons = page.getByRole("dialog", { name: "Dons" });
  await expect(popDons.locator("thead th")).toHaveText(["Nom", "Prénom", "E-mail du payeur", "Don", "Montant", "Date d'achat"]);
  await expect(popDons.locator("tbody tr")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await chaine("Dîner").locator(".en-carte.conf").click();
  await expect(page.getByRole("dialog", { name: "Billets et dons" }).locator("tbody tr")).toHaveCount(6);
  await expect(page.locator("#bi-m-resume")).toHaveText(/^5 billets et 1 don · 70\s€ payés/);
  await page.keyboard.press("Escape");
  await expect(maillon("Dîner", "Payants")).toHaveText(/^45\s€$/);
  await expect(maillon("Dîner", "Avec réduction")).toHaveText(/^5\s€$/);
  await expect(chaine("Dîner").locator(".en-carte", { hasText: "Invitations" })).toHaveCount(0);
  await vue.click();
  await expect(maillon("Dîner", "Billets HelloAsso")).toHaveText("5");
  await expect(chaine("Dîner").locator(".en-carte", { hasText: "Dons" })).toHaveCount(0); // les dons : en revenu seulement
  await expect(page.locator(".bi-chaine .bi-ecart")).toHaveCount(0); // pas de variation avec l'édition précédente
  // Un clic sur une carte ouvre le tableau des billets qu'elle compte : participant, payeur, tarif, prix payé, commande
  await chaine("Dîner").locator(".en-carte", { hasText: "Avec réduction" }).click();
  const pop = page.getByRole("dialog", { name: "Avec réduction" });
  await expect(pop).toBeVisible();
  await expect(pop.locator("#bi-m-title")).toBeFocused();
  await expect(pop.locator("thead th")).toHaveText(["Nom", "Prénom", "E-mail du payeur", "Tarif", "Réduction", "Prix payé", "Don de la commande", "Billets de la commande", "Date d'achat", "Mon code postal"]);
  await expect(pop.locator("tbody tr")).toHaveCount(1);
  await expect(pop.locator("tbody tr").first()).toContainText("Garnier");
  await expect(pop.locator("tbody tr").first()).toContainText("antoine@example.org");
  await expect(pop.locator("tbody tr").first()).toContainText("Enfant");
  await expect(pop.locator("tbody tr td.num").last()).toHaveText("3"); // commande de 3 billets
  await page.keyboard.press("Escape");
  await expect(pop).toBeHidden();
  await expect(chaine("Dîner").locator(".en-carte", { hasText: "Avec réduction" })).toBeFocused();
  await chaine("Dîner").locator(".en-carte.conf").click();
  await expect(page.getByRole("dialog", { name: "Tous les billets" }).locator("tbody tr")).toHaveCount(5);
  // Les questions de la billetterie deviennent des colonnes, et le tableau se télécharge en CSV
  await expect(page.locator("#bi-modal thead")).toContainText("Régime alimentaire");
  await expect(page.locator("#bi-modal thead")).toContainText("Mon code postal");
  await expect(page.locator("#bi-modal tbody")).toContainText("Végétarien");
  // Don fait dans la même commande : rappelé sur ses 3 billets, compté une fois au total
  await expect(page.locator("#bi-modal tbody tr", { hasText: "Léa" })).toContainText(/20\s€/);
  await expect(page.locator("#bi-modal tfoot")).toContainText(/Total\s*50\s€\s*20\s€\s*5/);
  const [dlCarte] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Télécharger (CSV)" }).click()]);
  expect(dlCarte.suggestedFilename()).toBe("billetterie-diner-paroissial-total.csv");
  const csvCarte = require("fs").readFileSync(await dlCarte.path(), "utf8").split("\r\n");
  expect(csvCarte).toHaveLength(6); // titres + 5 billets
  expect(csvCarte[0]).toContain('"Payeur"');
  expect(csvCarte[0]).toContain('"Régime alimentaire"');
  expect(csvCarte.join("\n")).toContain('"Roux";"Claire";"antoine@example.org";"Antoine Garnier";"Adulte"');
  expect(await audit(page)).toEqual([]);
  await page.getByRole("button", { name: "Fermer" }).click();
  await expect(page.locator("#bi-modal")).toBeHidden();
  // Fidélité : une barre par édition (la plus ancienne à gauche), revenus de l'édition précédente et nouveaux
  const fid = page.locator("#bi-fidelite svg");
  await expect(fid.locator("rect")).toHaveCount(6);
  // Participants reconnus par prénom et nom (« CLAIRE Roux » = « Claire Roux »), et avec le même payeur à une faute près
  // (« Magalie Delaforet » = « Magali de Laforêt ») : les 2 de 2026 reviennent au Dîner
  await expect(fid).toHaveAttribute("aria-label", /Dîner des intervenants : 5 participants, dont 2 revenus \(100 % des 2 de l'édition précédente\) et 3 nouveaux/);
  await expect(fid).toContainText("1re édition");
  // Survoler la fidélité n'affiche pas la bulle du graphique des billets cumulés
  await fid.hover();
  await expect(page.locator("#bi-rythme .bi-bulle")).toBeHidden();
  // Payeurs reconnus par e-mail (majuscules ignorées) ou par nom ; un payeur compte une fois pour plusieurs billets
  const inter = page.getByRole("switch", { name: "Compter par payeur plutôt que par participant" });
  await expect(inter).toHaveAttribute("aria-checked", "false");
  await inter.click();
  await expect(inter).toHaveAttribute("aria-checked", "true");
  await expect(fid).toHaveAttribute("aria-label", /Dîner des intervenants : 3 payeurs, dont 2 revenus \(100 % des 2 de l'édition précédente\) et 1 nouveaux/);
  await inter.click();
  // D'où viennent-ils ? Département lu dans la réponse « code postal » : 69100 et « 69002 Lyon » → Rhône, 1000 → Ain (zéro
  // perdu), 20090 → Corse-du-Sud, « Lyon » → non renseigné
  const origine = page.locator("#bi-origine");
  await expect(origine.locator(".bi-phrase")).toHaveText("Rhône (69) : 50 % des participants.");
  await expect(origine.locator(".bi-dep li .nm")).toHaveText(["Rhône", "Ain", "Corse-du-Sud", "Isère", "Non renseigné ou étranger"]);
  await expect(origine.locator('path[data-dep="69"]')).toHaveClass("on");
  await expect(origine.locator('path[data-dep="75"]')).not.toHaveClass("on");
  await expect(origine.locator(".bi-dep-d > .bi-m")).toHaveText("7 codes postaux reconnus sur 8 participants.");
  // Billets cumulés : une courbe par conférence, du premier billet vendu au jour J
  await expect(page.locator("#bi-rythme path")).toHaveCount(3);
  await expect(page.locator("#bi-rythme svg text").first()).toBeAttached();
  await expect(page.locator("#bi-rythme svg")).toContainText("−1 mois");
  await expect(page.locator("#bi-rythme svg")).toContainText("Jour J");
  // Par tarif : regroupé sur la sélection, avec le total
  const ligneTarif = page.locator("#bi-tarifs .bi-tarif:not(.bi-th)");
  await expect(ligneTarif.locator("span:first-child")).toHaveText(["Adulte", "Repas", "Enfant (moins de 12 ans)", "Participation", "Total"]);
  await expect(ligneTarif.filter({ hasText: "Adulte" })).toContainText(/50 %4\s*45\s€/);
  await expect(ligneTarif.filter({ hasText: "Total" })).toContainText(/8\s*99\s€/);
  expect(await audit(page)).toEqual([]);

  // Une seule conférence : les chiffres suivent la sélection (au moins une reste cochée)
  await puce("Pass week-end").click();
  await puce("Inspire le monde").click();
  await puce("Dîner des intervenants").click();
  await expect(puce("Dîner des intervenants")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".bi-conf")).toHaveCount(1);
  await expect(maillon("Dîner", "Billets HelloAsso")).toHaveText("5");
  await expect(page.locator("#bi-rythme path")).toHaveCount(1);
  await expect(page.locator("#bi-fidelite")).toHaveCount(0); // fidélité : seulement à partir de deux conférences cochées

  // Détail : tarifs, participants (annulé en fin de liste), dons à part
  await page.locator('.bi-conf-t[data-bi-ouvrir="diner-paroissial"]').click();
  await expect(page.locator(".bi-tete h2")).toContainText("Dîner des intervenants");
  await expect(page.locator(".bi-tete")).toContainText("Salle Saint-Paul");
  await expect(carte("Billets vendus")).toHaveText("5");
  await expect(carte("Billets et options")).toHaveText(/^50\s€$/);
  await expect(carte("Dons")).toHaveText(/^20\s€$/);
  await expect(carte("Commandes")).toHaveText("3");
  const tarif = n => page.locator(".bi-tarif:not(.bi-th)", { hasText: n });
  await expect(tarif("Adulte")).toContainText("4");
  await expect(tarif("Enfant")).toContainText("5 €");
  await expect(page.locator("#bi-participants h2")).toHaveText("Participants · 5");
  await expect(page.locator("#bi-liste .bi-p b")).toHaveText(["Antoine Garnier", "Bernard Michaud", "Claire Roux", "Léa Garnier", "Magali de Laforêt", "Quentin Blanc"]);
  await expect(page.locator(".bi-p", { hasText: "Claire Roux" })).toContainText("Payé par Antoine Garnier");
  await expect(page.locator(".bi-p", { hasText: "Antoine Garnier" }).first()).toContainText("Régime alimentaire : Végétarien");
  await expect(page.locator(".bi-p", { hasText: "Quentin Blanc" })).toContainText("Annulé");
  await expect(page.locator(".bi-p", { hasText: "Bernard Michaud" })).toContainText("Inscrit à la main");
  expect(await audit(page)).toEqual([]);

  // Recherche dans les participants (payeur compris)
  await page.locator("#bi-q").fill("garnier");
  await expect(page.locator("#bi-liste .bi-p b")).toHaveText(["Antoine Garnier", "Claire Roux", "Léa Garnier"]);
  await expect(page.locator("#bi-q")).toBeFocused();
  await page.locator("#bi-q").fill("");

  // Export CSV : une ligne par billet ou don
  const [dl] = await Promise.all([page.waitForEvent("download"), page.locator('[data-bi="csv"]').click()]);
  expect(dl.suggestedFilename()).toBe("billetterie-diner-paroissial.csv");
  const csv = require("fs").readFileSync(await dl.path(), "utf8");
  expect(csv.split("\r\n")).toHaveLength(8);
  expect(csv).toContain('"Garnier";"Léa";"Enfant (moins de 12 ans)";"5,00";"Payé"');

  // Retour à la liste ; lecture seule : seulement des lectures
  await page.locator('[data-bi="retour"]').click();
  await expect(page.locator("#bi-chaine")).toBeVisible();
  // Lecture seule : uniquement des lectures de la fonction
  expect(new Set((await calls(page, "billetteries")).map(c => c.arg))).toEqual(new Set([null, "diner-paroissial", "pelerinage-fourviere", "kermesse"]));
});

test("billetteries : clés API pas encore enregistrées", async ({ open, page }) => {
  await open({ user: ADMIN, hash: "#admin/contacts" });
  await page.evaluate(() => { window.__S.billetteriesNonConfigure = true; });
  await page.locator("#tab-billetteries").click();
  await expect(page.locator(".en-depot h2")).toHaveText("Connecter HelloAsso");
  await expect(page.locator(".bi-etapes")).toContainText("HELLOASSO_CLIENT_SECRET");
  await page.evaluate(() => { window.__S.billetteriesNonConfigure = false; });
  await page.locator('[data-bi="actualiser"]').click();
  await expect(page.locator("#bi-chaine")).toBeVisible();
});

test("billetteries : réservées aux administrateurs", async ({ open, page }) => {
  await open({ user: { email: "damien@example.org" }, hash: "#admin/billetteries" });
  await expect(page.locator("#tab-billetteries")).toBeHidden();
  expect(await calls(page, "billetteries")).toEqual([]);
});
