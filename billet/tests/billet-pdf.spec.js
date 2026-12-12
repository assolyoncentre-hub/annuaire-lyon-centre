// [module billet] Billet PDF A4 d'un participant, généré à la volée depuis la liste des participants du back-office.
const fs = require("fs");
const { test, expect, data } = require("./helpers");

function donnees() {
  const d = JSON.parse(JSON.stringify(data));
  const b = d.billetteries.find(x => x.id === "b1");
  b.presentation = "Fragile";
  b.sous_theme = "Ce qui nous rend humains";
  b.infos_pratiques = "Accès\nMétro ligne A : arrêt Perrache\nTramway T1 ou T2 : arrêt Sainte-Blandine\n\nHoraires\nAccueil dès 19 h 30.";
  b.contact_email = "contact@example.org";
  return d;
}

test("liste des participants : billet PDF de chacun, généré à la volée", async ({ ouvrirAdmin, page }) => {
  await ouvrirAdmin("#b/b1/participants", { data: donnees() });
  const telechargement = page.waitForEvent("download");
  await page.getByRole("button", { name: "Billet PDF de Claire Exemple" }).click();
  const fichier = await telechargement;
  expect(fichier.suggestedFilename()).toBe("billet-1001-1-claire-exemple.pdf");
  const octets = fs.readFileSync(await fichier.path());
  expect(octets.subarray(0, 5).toString()).toBe("%PDF-");
  if (process.env.BILLET_PDF) fs.writeFileSync(process.env.BILLET_PDF, octets);
  await expect(page.getByRole("button", { name: "Billet PDF de Claire Exemple" })).toHaveText("PDF");
  // Une page A4, le rang du billet dans la commande et ses options (Vin chaud, payante : bandeau or)
  const d = await page.evaluate(async () => {
    const x = await window.__billetApi.adminBillet("p2");
    const doc = await window.billetPdf.creer(x);
    return { x, pages: doc.getNumberOfPages(), taille: [doc.internal.pageSize.getWidth(), doc.internal.pageSize.getHeight()] };
  });
  expect(d.pages).toBe(1);
  expect(d.taille.map(Math.round)).toEqual([210, 297]);
  expect(d.x).toMatchObject({ rang: 1, total: 2, commande: { numero: 1001 }, participant: { prenom: "Claire", code_court: "DEMQ2BBB", options: [{ nom: "Vin chaud", montant_centimes: 300 }] } });
});

test("billet PDF : refusé pour un billet annulé ou sans le droit de gérer la billetterie", async ({ ouvrirAdmin, page }) => {
  const d = donnees();
  d.participants.find(x => x.id === "p1").etat = "annule";
  await ouvrirAdmin("#b/b1/participants", { data: d });
  await expect(page.getByRole("button", { name: "Billet PDF de Léo Exemple" })).toHaveCount(0);
  await expect(page.evaluate(() => window.__billetApi.adminBillet("p1"))).rejects.toThrow(/pas valable/);
  await expect(page.evaluate(() => window.__billetApi.adminBillet("p3"))).resolves.toMatchObject({ participant: { prenom: "Marc" } });
});

test("billet PDF : refusé à qui ne gère pas la billetterie", async ({ ouvrirAdmin, page }) => {
  await ouvrirAdmin("", { user: "concert@example.org", data: donnees() });
  await expect(page.evaluate(() => window.__billetApi.adminBillet("p3"))).rejects.toThrow();
  await expect(page.evaluate(() => window.__billetApi.adminBillet("p1"))).resolves.toMatchObject({ participant: { prenom: "Léo" } });
});
