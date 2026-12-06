// [module billet] Données fictives de la billetterie (tests et version de test). Dépôt public : rien de réel.
// Dates relatives au jour du test, pour que les événements restent à venir.
// jour(n, h) : dans n jours, à h heures (heure de Paris en hiver)
const jour = (n, h = 20) => { const d = new Date(Date.now() + n * 864e5); d.setUTCHours(h - 1, 0, 0, 0); return d.toISOString(); };

module.exports = {
  billetteries: [
    { id: "b1", slug: "concert-de-noel", nom: "Concert de Noël", type_campagne: "Concert", etat: "public",
      presentation: "Chants de Noël par la chorale de la paroisse, suivis d'un vin chaud sur le parvis.",
      description: "Programme : chants traditionnels et pièces pour orgue.\nOuverture des portes 30 minutes avant le début.",
      duree: "journee", debut: jour(12), fin: jour(12, 22), lieu_nom: "Église Saint-Exemple", lieu_adresse: "1 place de l'Exemple",
      lieu_code_postal: "69002", lieu_ville: "Lyon", lieu_pays: "France", jauge: 120, places_restantes_affichees: true,
      contact_email: "billetterie@example.org", contact_telephone: "06 39 98 00 01", couleur: "#0060aa",
      don_propose: true, don_suggere_centimes: 500, jeton_prive: "a1b2c3" },
    { id: "b2", slug: "retraite-des-servants", nom: "Retraite des servants", etat: "prive", duree: "plusieurs",
      debut: jour(30), fin: jour(32), jeton_prive: "jeton-prive-retraite" },
    { id: "b3", slug: "brouillon-kermesse", nom: "Kermesse (brouillon)", etat: "brouillon", debut: jour(60), jeton_prive: "x" },
    { id: "b4", slug: "veillee-complete", nom: "Veillée de prière", etat: "public", debut: jour(5), jauge: 2, places_restantes_affichees: true, jeton_prive: "y" },
  ],
  tarifs: [
    { id: "t1", billetterie_id: "b1", nom: "Adulte", type: "fixe", montant_centimes: 1200, ordre: 1 },
    { id: "t2", billetterie_id: "b1", nom: "Enfant (moins de 12 ans)", type: "fixe", montant_centimes: 500, ordre: 2, quantite_max: 10, quantite_restante_affichee: true },
    { id: "t3", billetterie_id: "b1", nom: "Soutien", description: "Pour soutenir la chorale", type: "libre", montant_centimes: 0, minimum_centimes: 1500, ordre: 3 },
    { id: "t4", billetterie_id: "b1", nom: "Ancien tarif", type: "fixe", montant_centimes: 900, actif: false },
    { id: "t5", billetterie_id: "b2", nom: "Servant", type: "gratuit", montant_centimes: 0 },
    { id: "t6", billetterie_id: "b4", nom: "Entrée", type: "gratuit", montant_centimes: 0 },
  ],
  options: [
    { id: "o1", billetterie_id: "b1", nom: "Vin chaud", type: "fixe", prix_centimes: 300, ordre: 1, tarif_ids: ["t1", "t3"] },
    { id: "o2", billetterie_id: "b1", nom: "Programme imprimé", type: "gratuit", prix_centimes: 0, ordre: 2, tarif_ids: ["t1"] },
  ],
  questions: [
    { id: "q1", billetterie_id: "b1", intitule: "Allergies ou régime particulier", type: "texte_court", ordre: 1, tarif_ids: [], option_ids: ["o1"] },
  ],
  codes_promo: [
    { id: "k1", billetterie_id: "b1", code: "CHORALE", reduction_type: "pourcent", valeur: 50, tarif_ids: ["t1"] },
  ],
  commandes: [
    { id: "c1", billetterie_id: "b1", etat: "validee", code_promo_id: "k1" },
    { id: "c2", billetterie_id: "b4", etat: "validee" },
  ],
  participants: [
    { id: "p1", commande_id: "c1", tarif_id: "t2", etat: "valide" },
    { id: "p2", commande_id: "c1", tarif_id: "t1", etat: "valide" },
    { id: "p3", commande_id: "c2", tarif_id: "t6", etat: "valide" },
    { id: "p4", commande_id: "c2", tarif_id: "t6", etat: "valide" },
  ],
  options_choisies: [{ participant_id: "p2", option_id: "o1", montant_centimes: 300 }],
  reponses: [],
};
