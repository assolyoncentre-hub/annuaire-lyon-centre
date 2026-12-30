// Tableau de bord des Conférences Lyon Centre (#billetteries, droit « billetteries », ouvert depuis l'onglet Billetterie), en lecture seule
// (fonction « billetteries », imitée par le faux serveur avec les données de tests/data.js).
const { test, expect, ADMIN, calls } = require("./helpers");
const BIL = { ...ADMIN, billetteries: true }; // administrateur avec le droit « billetteries »
const axePath = require.resolve("axe-core/axe.min.js");
const audit = async page => {
  await page.addScriptTag({ path: axePath });
  const r = await page.evaluate(() => axe.run({ exclude: [[".bi-choix .chip"], [".bi-chaine .en-carte.conf .n"]] }, { // puces (texte blanc sur la couleur de la conférence) et total (chiffre à sa couleur) : contraste faible assumé
     runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] }));
  return r.violations.map(v => v.id + " : " + v.help + " (" + v.nodes.map(n => n.target.join(" ")).slice(0, 3).join(", ") + ")");
};

test("billetteries : sélection des conférences, indicateurs, pop-in des cartes et export @mobile", async ({ open, page }) => {
  await open({ user: BIL, hash: "#admin/billetteries" }); // ancienne adresse, dans l'Administration
  await expect(page).toHaveURL(/#billetteries$/);
  await expect(page.locator("#h1")).toHaveText("Billetterie");
  // Plus d'onglet CLC : le tableau de bord s'ouvre depuis l'onglet Billetterie (bouton « Tableau de bord »), avec un retour
  expect(await page.locator("#switch a:not([hidden])").evaluateAll(l => l.map(a => a.id))).toEqual(["sw-prop", "sw-serv", "sw-admin"]);
  await expect(page.locator("#bil-view .bi-retour")).toHaveAttribute("href", "#billet");
  await expect(page.locator("#tab-billetteries")).toHaveCount(0);
  const carte = l => page.locator(".en-carte", { hasText: l }).locator(".n");
  // Sélection multiple : les conférences Lyon Centre seulement (la plus récente en tête), toutes cochées au départ
  const puce = n => page.locator(".bi-choix .chip", { hasText: n });
  await expect(page.locator(".bi-choix .chip")).toHaveText(["2027 – Pass week-end", "2027 – Dîner des intervenants", "2026 – Inspire le monde"]);
  await expect(page.locator('.bi-choix .chip[aria-pressed="true"]')).toHaveCount(3);
  await expect(page.locator(".bi-choix .chip", { hasText: "Concert" })).toHaveCount(0); // autres billetteries : jamais affichées
  // La chaîne total › payants › avec réduction › invitations (billet à 0 €, sans les annulés) : une par conférence cochée
  const SLUG = { "Pass week-end": "pelerinage-fourviere", "Dîner": "diner-paroissial", "Inspire": "kermesse" };
  const chaine = n => page.locator('.bi-conf[data-bi-conf="' + SLUG[n] + '"]');
  const maillon = (n, l) => chaine(n).locator(".bi-chaine .en-carte", { hasText: l }).locator(".n");
  await expect(page.locator(".bi-conf")).toHaveCount(3);
  await expect(page.locator(".bi-conf-t b")).toHaveText(["2027", "2027", "2026"]); // juste l'année
  await expect(chaine("Dîner").locator(".en-carte.conf")).toHaveCSS("border-top-color", "rgb(244, 114, 48)"); // contour à la couleur de la conférence
  await expect(maillon("Dîner", "Billets")).toHaveText("5");
  // Payants (plein tarif) + avec réduction (tarif Enfant, moins cher) + invitations = total
  await expect(maillon("Dîner", "Payants")).toHaveText("3");
  await expect(chaine("Dîner").locator(".en-carte", { hasText: "Avec réduction" })).toContainText("1Avec réduction");
  await expect(chaine("Dîner").locator(".en-carte", { hasText: "Invitations" })).toContainText("1Invitations · 20 %");
  await expect(maillon("Inspire", "Billets")).toHaveText("2");
  await expect(chaine("Pass week-end").locator(".en-carte", { hasText: "Invitations" }).locator(".l")).toHaveText("Invitations"); // 0 % : pas affiché
  // Interrupteur Billets / Recettes : les mêmes parts en euros (options comprises), l'égalité tient toujours
  const vue = page.getByRole("switch", { name: "Afficher le revenu plutôt que le nombre de billets" });
  await vue.click();
  await expect(vue).toHaveAttribute("aria-checked", "true");
  await expect(page.locator("#bi-chaine h2")).toHaveText("Billetterie");
  // En revenu, les dons s'ajoutent : le total est le « collecté » de HelloAsso (45 + 5 + 20 = 70 €) ; pas de carte Invitations (toujours 0 €)
  await expect(maillon("Dîner", "Recettes")).toHaveText(/^70\s€$/);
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
  await expect(maillon("Dîner", "Billets")).toHaveText("5");
  await expect(chaine("Dîner").locator(".en-carte", { hasText: "Dons" })).toHaveCount(0); // les dons : en revenu seulement
  await expect(page.locator(".bi-chaine .bi-ecart")).toHaveCount(0); // pas de variation avec l'édition précédente
  // Un clic sur une carte ouvre le tableau des billets qu'elle compte : participant, payeur, tarif, prix payé, commande
  await chaine("Dîner").locator(".en-carte", { hasText: "Avec réduction" }).click();
  const pop = page.getByRole("dialog", { name: "Avec réduction" });
  await expect(pop).toBeVisible();
  await expect(pop.locator("#bi-m-title")).toBeFocused();
  await expect(pop.locator("thead th")).toHaveText(["Nom", "Prénom", "E-mail du payeur", "Tarif", "Prix payé", "Don de la commande", "Billets de la commande", "Date d'achat", "Mon code postal"]);
  await expect(pop.locator("tbody tr")).toHaveCount(1);
  await expect(pop.locator("tbody tr").first()).toContainText("GARNIER");
  await expect(pop.locator("tbody tr").first()).toContainText("antoine@example.org");
  await expect(pop.locator("tbody tr").first()).toContainText("Enfant");
  await expect(pop.locator("tbody tr td.num").last()).toHaveText("3"); // commande de 3 billets
  await page.keyboard.press("Escape");
  await expect(pop).toBeHidden();
  await expect(chaine("Dîner").locator(".en-carte", { hasText: "Avec réduction" })).toBeFocused();
  // Invitations : le code saisi à l'inscription dit pourquoi le billet est à 0 €
  await chaine("Dîner").locator(".en-carte", { hasText: "Invitations" }).click();
  const popInv = page.getByRole("dialog", { name: "Invitations" });
  await expect(popInv.locator("thead th").nth(4)).toHaveText("Code");
  await expect(popInv.locator("tbody tr").first()).toContainText("INTERVENANT");
  await page.keyboard.press("Escape");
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
  expect(csvCarte.join("\n")).toContain('"ROUX";"Claire";"antoine@example.org";"Antoine GARNIER";"Adulte"');
  expect(await audit(page)).toEqual([]);
  // Interrupteur Participants / Payeurs : une ligne par payeur, ses billets regroupés, d'autres colonnes
  const modeCarte = page.getByRole("switch", { name: "Regrouper par payeur plutôt qu'une ligne par participant" });
  await expect(modeCarte).toHaveAttribute("aria-checked", "false");
  await modeCarte.click();
  await expect(modeCarte).toHaveAttribute("aria-checked", "true");
  await expect(modeCarte).toBeFocused();
  await expect(page.locator("#bi-m-resume")).toHaveText(/^3 payeurs · 5 billets · 50\s€ payés/);
  await expect(page.locator("#bi-modal thead th")).toHaveText(["Nom", "Prénom", "E-mail", "Participants", "Tarifs", "Codes", "Montant payé", "Dons des commandes", "Billets", "Commandes", "Dernier achat"]);
  await expect(page.locator("#bi-modal tbody tr")).toHaveCount(3);
  const antoine = page.locator("#bi-modal tbody tr", { hasText: "antoine@example.org" });
  await expect(antoine).toContainText("Léa GARNIER");
  await expect(antoine).toContainText("2 × Adulte, 1 × Enfant");
  await expect(antoine).toContainText(/35\s€\s*20\s€\s*3\s*1/);
  await expect(page.locator("#bi-modal tfoot")).toContainText(/Total\s*50\s€\s*20\s€\s*5/);
  const [dlPay] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Télécharger (CSV)" }).click()]);
  expect(dlPay.suggestedFilename()).toBe("billetterie-diner-paroissial-total-payeurs.csv");
  expect(require("fs").readFileSync(await dlPay.path(), "utf8").split("\r\n")).toHaveLength(4); // titres + 3 payeurs
  expect(await audit(page)).toEqual([]);
  await modeCarte.click(); // retour aux participants pour la suite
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
  await expect(origine.locator(".bi-pied")).toHaveText("Département de chaque participant, d'après le code postal donné à l'inscription, sur les 3 conférences cochées : 7 codes postaux reconnus sur 8 participants.");
  // Explications en pied de chaque section d'indicateurs, plus sous le titre
  for (const id of ["bi-chaine", "bi-rythme", "bi-fidelite", "bi-origine"]) {
    await expect(page.locator("#" + id + " > .bi-pied")).toHaveCount(1);
    await expect(page.locator("#" + id + " .en-sec-t p")).toHaveCount(0);
  }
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
  await expect(maillon("Dîner", "Billets")).toHaveText("5");
  await expect(page.locator("#bi-rythme path")).toHaveCount(1);
  await expect(page.locator("#bi-fidelite")).toHaveCount(0); // fidélité : seulement à partir de deux conférences cochées

  // Lecture seule : uniquement des lectures de la fonction
  expect(new Set((await calls(page, "billetteries")).map(c => c.arg))).toEqual(new Set([null, "diner-paroissial", "pelerinage-fourviere", "kermesse"]));
});

test("billetteries : réservées au droit « billetteries », même pour un administrateur", async ({ open, page }) => {
  await open({ user: ADMIN, hash: "#billetteries" });
  await expect(page.locator("#sw-admin")).toBeVisible();
  await expect(page.locator("#admin-denied")).toContainText("n'a pas accès aux billetteries.");
  await expect(page.locator("#bil-view")).toBeHidden();
  expect(await calls(page, "billetteries")).toEqual([]);
  // Le faux serveur refuse aussi, comme la fonction
  expect(await page.evaluate(() => window.__api.billetteries().then(() => "lu", e => e.message))).toBe("Accès réservé.");
});

test("billetteries : un leader sans le droit n'a pas l'onglet", async ({ open, page }) => {
  await open({ user: { email: "damien@example.org" }, hash: "#billetteries" });
  await expect(page.locator("#admin-denied")).toContainText("n'a pas accès aux billetteries.");
  expect(await calls(page, "billetteries")).toEqual([]);
});

test("billetteries : le droit reste quand un administrateur modifie la fiche", async ({ open, page }) => {
  await open({ user: ADMIN, acces: [{ email: "admin@example.org", droit: "admin", prenom: "", nom: "" }, { email: "damien@example.org", droit: "leaders", billetteries: true }], hash: "#admin/contacts" });
  await page.evaluate(() => window.__api.savePerson({ email: "damien@example.org", ancien_email: "damien@example.org", prenom: "Damien", nom: "X" }, {}, "leaders"));
  expect(await page.evaluate(() => window.__S.acces.find(a => a.email === "damien@example.org")?.billetteries)).toBe(true);
});

test("billetteries : sections fantômes pendant le chargement, message sur la ligne des puces", async ({ open, page }) => {
  // Lecture du détail des conférences retenue jusqu'à la fin du test
  await page.addInitScript(() => { const t = setInterval(() => { const a = window.__api; if (!a) return; const f = a.billetteries; a.billetteries = s => s ? new Promise(() => {}) : f(s); clearInterval(t); }, 1); });
  await open({ user: BIL, hash: "#billetteries" });
  await expect(page.locator(".bi-choix .bi-attente")).toHaveText("Calcul des indicateurs…");
  await expect(page.locator(".bi-squelette")).toBeVisible();
  await expect(page.locator(".bi-squelette")).toHaveAttribute("aria-hidden", "true");
  await expect(page.locator("#bi-chaine")).toHaveCount(0);
  expect(await audit(page)).toEqual([]);
});

test("billetteries : avec réduction, un tableau par code de réduction @mobile", async ({ open, page }) => {
  await open({ user: BIL, hash: "#admin/contacts" });
  await page.evaluate(() => {
    const d = window.__S.billetteries.find(b => b.slug === "diner-paroissial");
    const payeur = { prenom: "Hugo", nom: "Lambert", email: "hugo.lambert@example.org" };
    d.lignes.push(
      { id: 190, type: "billet", etat: "paye", tarif: "Adulte", prenom: "Hugo", nom: "Lambert", montant: 1000, payeur, commande: 9090, jours: -3, code: "JEUNES" },
      { id: 191, type: "billet", etat: "paye", tarif: "Adulte", prenom: "Inès", nom: "Lambert", montant: 1000, payeur, commande: 9090, jours: -3, code: "JEUNES" },
      { id: 192, type: "billet", etat: "paye", tarif: "Adulte", prenom: "Jules", nom: "Petit", montant: 1200, payeur: { prenom: "Jules", nom: "Petit", email: "jules@example.org" }, commande: 9091, jours: -2, code: "FIDELE" });
  });
  await page.evaluate(() => { location.hash = "#billetteries"; });
  await page.locator('.bi-conf[data-bi-conf="diner-paroissial"] .en-carte', { hasText: "Avec réduction" }).click();
  const pop = page.getByRole("dialog", { name: "Avec réduction" });
  // Du code le plus utilisé au moins utilisé, puis les billets sans code ; chaque tableau a son total
  await expect(pop.locator(".bi-m-groupe")).toHaveText([/^Code JEUNES\s*2 billets · 20\s€ payés$/, /^Code FIDELE\s*1 billet · 12\s€ payés$/, /^Sans code : tarif moins cher que le plein tarif\s*1 billet · 5\s€ payés$/]);
  await expect(pop.locator("table")).toHaveCount(3);
  await expect(pop.locator("thead").first()).not.toContainText("Code");
  await expect(pop.locator("tfoot").first()).toContainText(/Total\s*20\s€/);
  // En vue Payeurs : les payeurs de chaque code
  await page.getByRole("switch", { name: "Regrouper par payeur plutôt qu'une ligne par participant" }).click();
  await expect(pop.locator("table").first().locator("tbody tr")).toHaveCount(1);
  await expect(pop.locator("table").first().locator("tbody tr")).toContainText("Hugo LAMBERT, Inès LAMBERT");
  // Le CSV reste d'un seul tenant, avec le code en colonne
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Télécharger (CSV)" }).click()]);
  const csv = require("fs").readFileSync(await dl.path(), "utf8");
  expect(csv.split("\r\n")[0]).toContain('"Codes"');
  expect(csv.split("\r\n")).toHaveLength(4); // titres + 3 payeurs
  expect(await audit(page)).toEqual([]);
});

test("billetteries : d'où viennent-ils, les 12 premiers départements, puis les autres regroupés", async ({ open, page }) => {
  await open({ user: BIL, hash: "#billetteries" });
  await expect(page.locator("#bi-origine")).toBeVisible();
  // 15 départements (01 à 15, de 15 participants à 1) et 2 codes illisibles
  const noms = await page.evaluate(() => {
    const billets = [];
    for (let i = 1; i <= 15; i++) for (let k = 0; k <= 15 - i; k++) billets.push({ champs: [{ nom: "Code postal", reponse: String(i).padStart(2, "0") + "100" }] });
    billets.push({ champs: [{ nom: "Code postal", reponse: "" }] }, { champs: [{ nom: "Code postal", reponse: "Lyon" }] });
    const div = document.createElement("div");
    div.innerHTML = bilOrigine([{ billets }]);
    return [...div.querySelectorAll(".bi-dep li")].map(li => li.querySelector(".c").textContent + "|" + li.querySelector(".nm").textContent + "|" + li.querySelector(".v b").textContent);
  });
  expect(noms).toHaveLength(14);
  expect(noms[0]).toBe("01|Ain|15");
  expect(noms[11]).toMatch(/^12\|/);
  expect(noms[12]).toBe("|3 autres départements|6"); // 13, 14 et 15 : 3 + 2 + 1 participants
  expect(noms[13]).toBe("|Non renseigné ou étranger|2");
});

test("billetteries : HelloAsso ne répond pas, les conférences de la base restent affichées", async ({ open, page }) => {
  await open({ user: BIL, hash: "#admin/contacts" });
  await page.evaluate(() => { window.__S.helloassoErreur = "HelloAsso est injoignable."; location.hash = "#billetteries"; });
  const alerte = page.locator("#bil-list .en-erreur"), puces = page.locator(".bi-choix .chip");
  await expect(alerte).toContainText("HelloAsso est injoignable.");
  await expect(puces).toHaveText(["2026 – Inspire le monde"]);
  await expect(page.locator(".bi-conf")).toHaveCount(1);
  // Liste lue, mais détail en échec : une seule tentative par conférence, puis « Réessayer »
  await page.evaluate(() => { window.__S.helloassoErreur = null; window.__S.helloassoErreurDetail = "HelloAsso 500"; });
  await alerte.getByRole("button", { name: "Réessayer" }).click();
  await expect(alerte).toContainText("HelloAsso 500");
  await expect(puces).toHaveText(["2026 – Inspire le monde"]);
  await expect(page.locator(".bi-conf")).toHaveCount(1);
  expect((await calls(page, "billetteries")).filter(c => c.arg === "diner-paroissial")).toHaveLength(1);
  await page.evaluate(() => { window.__S.helloassoErreurDetail = null; });
  await alerte.getByRole("button", { name: "Réessayer" }).click();
  await expect(alerte).toHaveCount(0);
  await expect(page.locator('.bi-choix .chip[aria-pressed="true"]')).toHaveCount(3);
  await expect(page.locator(".bi-conf")).toHaveCount(3);
});

test("billetteries : noms en capitales et prénoms en nom propre, dans les tableaux et le CSV", async ({ open, page }) => {
  await open({ user: BIL, hash: "#admin/contacts" });
  await page.evaluate(() => {
    const ls = window.__S.billetteries.find(b => b.slug === "diner-paroissial").lignes;
    Object.assign(ls.find(l => l.id === 102), { prenom: " marie-CLAIRE ", nom: "roux" });
    ls.find(l => l.id === 101).payeur = { prenom: "ANTOINE", nom: "garnier", email: "antoine@example.org" };
    location.hash = "#billetteries";
  });
  await page.locator('.bi-conf[data-bi-conf="diner-paroissial"] .en-carte.conf').click();
  const pop = page.locator("#bi-modal"), ligne = t => pop.locator("tbody tr", { hasText: t });
  const csv = async () => {
    const [d] = await Promise.all([page.waitForEvent("download"), page.click("#bi-m-csv")]);
    return require("fs").readFileSync(await d.path(), "utf8");
  };
  await expect(ligne("ROUX").locator("td").nth(1)).toHaveText("Marie-Claire");
  await expect(ligne("ROUX").locator(".bi-m")).toHaveText("Antoine GARNIER");
  await expect(ligne("de LAFORÊT").locator("td").nth(1)).toHaveText("Magali");
  // Même personne, saisie autrement : le payeur n'est pas répété
  await expect(pop.locator("tbody tr").filter({ has: page.locator("td:nth-child(2)", { hasText: /^Antoine$/ }) }).first().locator(".bi-m")).toHaveCount(0);
  expect(await csv()).toContain('"ROUX";"Marie-Claire";"antoine@example.org";"Antoine GARNIER"');
  await page.click("#bi-m-mode");
  await expect(ligne("antoine@example.org").locator("td").first()).toHaveText("GARNIER");
  await expect(ligne("antoine@example.org").locator("td.q")).toContainText("Marie-Claire ROUX");
  expect(await csv()).toContain('"GARNIER";"Antoine";"antoine@example.org"');
});
