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
    { id: "b5", slug: "rassemblement-de-printemps", nom: "Rassemblement de printemps", type_campagne: "Retraite", etat: "public", duree: "plusieurs",
      presentation: "Trois jours de louange, d'enseignements et de rencontres.", sous_theme: "Venez comme vous êtes", debut: jour(40, 19), fin: jour(42, 17),
      lieu_nom: "Domaine de l'Exemple", lieu_code_postal: "69890", lieu_ville: "La Tour-de-Salvagny", contact_email: "rassemblement@example.org",
      places_restantes_affichees: true, couleur: "#7a3e9d", jeton_prive: "z" },
  ],
  // Dates de l'événement et formules (parcours en étapes) : la formule des trois jours couvre les deux dates
  dates: [
    { id: "d1", billetterie_id: "b5", nom: "Vendredi", debut: jour(40, 19), fin: jour(40, 23), places: 4 },
    { id: "d2", billetterie_id: "b5", nom: "Samedi + Dimanche", debut: jour(41, 9), fin: jour(42, 17), places: 300 },
  ],
  formules: [
    { id: "f1", billetterie_id: "b5", nom: "Samedi + Dimanche", description: "Enseignements, ateliers et veillée.\nRepas non compris.", ordre: 1, date_ids: ["d2"] },
    { id: "f2", billetterie_id: "b5", nom: "Vendredi + Samedi + Dimanche", description: "Tout le rassemblement, dès la soirée d'ouverture du vendredi.", ordre: 2, date_ids: ["d1", "d2"] },
    { id: "f3", billetterie_id: "b5", nom: "Vendredi seul", description: "Soirée d'ouverture : concert et louange.", ordre: 3, date_ids: ["d1"] },
  ],
  tarifs: [
    { id: "t1", billetterie_id: "b1", nom: "Adulte", type: "fixe", montant_centimes: 1200, ordre: 1 },
    { id: "t2", billetterie_id: "b1", nom: "Enfant (moins de 12 ans)", type: "fixe", montant_centimes: 500, ordre: 2, quantite_max: 10, quantite_restante_affichee: true },
    { id: "t3", billetterie_id: "b1", nom: "Soutien", description: "Pour soutenir la chorale", type: "libre", montant_centimes: 0, minimum_centimes: 1500, ordre: 3 },
    { id: "t4", billetterie_id: "b1", nom: "Ancien tarif", type: "fixe", montant_centimes: 900, actif: false },
    { id: "t5", billetterie_id: "b2", nom: "Servant", type: "gratuit", montant_centimes: 0 },
    { id: "t6", billetterie_id: "b4", nom: "Entrée", type: "gratuit", montant_centimes: 0 },
    { id: "t11", billetterie_id: "b5", formule_id: "f1", nom: "Tarif normal", type: "fixe", montant_centimes: 6000, ordre: 1 },
    { id: "t12", billetterie_id: "b5", formule_id: "f1", nom: "Tarif moins de 30 ans", type: "fixe", montant_centimes: 4000, ordre: 2 },
    { id: "t13", billetterie_id: "b5", formule_id: "f1", nom: "PMR", type: "fixe", montant_centimes: 4000, ordre: 3 },
    { id: "t14", billetterie_id: "b5", formule_id: "f2", nom: "Tarif normal", type: "fixe", montant_centimes: 8000, ordre: 4 },
    { id: "t15", billetterie_id: "b5", formule_id: "f2", nom: "Tarif moins de 30 ans", type: "fixe", montant_centimes: 5500, ordre: 5 },
    { id: "t16", billetterie_id: "b5", formule_id: "f2", nom: "PMR", type: "fixe", montant_centimes: 5500, ordre: 6 },
    { id: "t17", billetterie_id: "b5", formule_id: "f3", nom: "Tarif normal", type: "fixe", montant_centimes: 2500, ordre: 7 },
    { id: "t18", billetterie_id: "b5", formule_id: "f3", nom: "Tarif moins de 30 ans", type: "fixe", montant_centimes: 1500, ordre: 8 },
    { id: "t19", billetterie_id: "b5", formule_id: "f3", nom: "PMR", type: "fixe", montant_centimes: 1500, ordre: 9 },
  ],
  options: [
    { id: "o1", billetterie_id: "b1", nom: "Vin chaud", type: "fixe", prix_centimes: 300, ordre: 1, tarif_ids: ["t1", "t3"] },
    { id: "o2", billetterie_id: "b1", nom: "Programme imprimé", type: "gratuit", prix_centimes: 0, ordre: 2, tarif_ids: ["t1"] },
    { id: "o3", billetterie_id: "b5", nom: "Carré Or", description: "Places réservées devant la scène.", type: "fixe", prix_centimes: 2000, ordre: 1,
      tarif_ids: ["t11", "t12", "t13", "t14", "t15", "t16", "t17", "t18", "t19"] },
  ],
  questions: [
    { id: "q1", billetterie_id: "b1", intitule: "Allergies ou régime particulier", type: "texte_court", ordre: 1, tarif_ids: [], option_ids: ["o1"] },
    // Une question de chaque type de longueur (rassemblement) : la largeur des champs suit la réponse attendue
    { id: "q2", billetterie_id: "b5", intitule: "Téléphone", type: "telephone", ordre: 2, tarif_ids: ["t11"], option_ids: [] },
    { id: "q3", billetterie_id: "b5", intitule: "Code postal", type: "code_postal", ordre: 3, tarif_ids: ["t11"], option_ids: [] },
    { id: "q4", billetterie_id: "b5", intitule: "Date de naissance", type: "date", ordre: 4, tarif_ids: ["t11"], option_ids: [] },
    { id: "q5", billetterie_id: "b5", intitule: "Paroisse", type: "liste", valeurs: ["Saint-Nizier", "Saint-Bonaventure", "Autre"], ordre: 5, tarif_ids: ["t11"], option_ids: [] },
    { id: "q6", billetterie_id: "b5", intitule: "Un mot pour l'équipe", type: "texte_long", ordre: 6, tarif_ids: ["t11"], option_ids: [] },
  ],
  codes_promo: [
    { id: "k1", billetterie_id: "b1", code: "CHORALE", reduction_type: "pourcent", valeur: 50, tarif_ids: ["t1"] },
  ],
  commandes: [
    { id: "c1", numero: 1001, billetterie_id: "b1", etat: "validee", code_promo_id: "k1", payeur_prenom: "Claire", payeur_nom: "Exemple", payeur_email: "claire@example.org", cree_le: jour(-3) },
    { id: "c2", numero: 1002, billetterie_id: "b4", etat: "validee", payeur_prenom: "Marc", payeur_nom: "Exemple", payeur_email: "marc@example.org", cree_le: jour(-2) },
  ],
  // Codes fixes : les QR de démo restent les mêmes d'un navigateur à l'autre
  participants: [
    { id: "p1", prenom: "Léo", nom: "Exemple", commande_id: "c1", tarif_id: "t2", etat: "valide", code_qr: "d3e0c0de000000000000000000000000c001", code_court: "DEMQ2AAA" },
    { id: "p2", prenom: "Claire", nom: "Exemple", commande_id: "c1", tarif_id: "t1", etat: "valide", code_qr: "d3e0c0de000000000000000000000000c002", code_court: "DEMQ2BBB" },
    { id: "p3", prenom: "Marc", nom: "Exemple", commande_id: "c2", tarif_id: "t6", etat: "valide", code_qr: "d3e0c0de000000000000000000000000c003", code_court: "DEMQ2CCC" },
    { id: "p4", prenom: "Anne", nom: "Exemple", commande_id: "c2", tarif_id: "t6", etat: "valide", code_qr: "d3e0c0de000000000000000000000000c004", code_court: "DEMQ2DDD" },
  ],
  options_choisies: [{ participant_id: "p2", option_id: "o1", montant_centimes: 300 }],
  reponses: [],
};
