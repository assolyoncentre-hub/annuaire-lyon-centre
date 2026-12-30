// Données de test entièrement fictives (le dépôt est public : aucun vrai nom ni vraie adresse ici).
// Elles couvrent les cas particuliers : particules (« de », « do »), nom collé (« Delorme »),
// civilité « Père », personne présente dans plusieurs staffs, staff sans leader, pôle jamais réordonné.
module.exports = {
  poles: [
    { id: "croissance", name: "Croissance dans la foi", ordre: 10 },
    { id: "dimanche", name: "Le dimanche", ordre: 20 },
    { id: "solidarite", name: "Solidarité", ordre: 30 },
    { id: "jeunes", name: "Jeunes", ordre: 40 },
  ],
  services: [
    { id: "bapteme", name: "Baptême bébé", pole_id: "croissance", description: "Préparation au baptême des tout-petits.", ordre: 10 },
    { id: "catechumenat", name: "Catéchuménat", pole_id: "croissance", description: "Préparation des adultes au baptême.", ordre: 20 },
    { id: "forever", name: "Forever", pole_id: "croissance", description: "Trois soirées à deux.", ordre: 30, pour_qui: "Couples fiancés ou mariés" },
    { id: "accueil", name: "Accueil", pole_id: "dimanche", description: "Accueillir les paroissiens à la messe.", ordre: null },
    { id: "louange", name: "Louange", pole_id: "dimanche", description: "", ordre: null },
    { id: "sacristie", name: "Sacristie", pole_id: "dimanche", description: "", ordre: null },
    { id: "maraudes", name: "Maraudes", pole_id: "solidarite", description: "Maraudes auprès des plus fragiles.", ordre: null },
    { id: "scouts", name: "Scouts et Guides", pole_id: "jeunes", description: "Aventure scoute.", ordre: null },
    { id: "spot", name: "Spot", pole_id: "jeunes", description: "Groupe des étudiants.", ordre: null },
    { id: "kt", name: "KT Kids", pole_id: "jeunes", description: "", ordre: null },
  ],
  contacts: [
    { service_id: "bapteme", civilite: "Monsieur", prenom: "Damien", nom: "de Laforêt", email: "damien@example.org", telephone: "06 39 98 10 21", position: 0 },
    { service_id: "bapteme", civilite: "Madame", prenom: "Magali", nom: "de Laforêt", email: "magali@example.org", position: 1 },
    { service_id: "catechumenat", civilite: null, prenom: "Antoine", nom: "Garnier", email: "antoine@example.org", position: 0 },
    { service_id: "forever", civilite: null, prenom: "Cyril", nom: "Delorme", email: "cyril@example.org", position: 0 },
    { service_id: "forever", civilite: null, prenom: "Julia", nom: "Delorme", email: "julia@example.org", position: 1 },
    { service_id: "accueil", civilite: null, prenom: "Tanya", nom: "Roux", email: "tanya@example.org", position: 0 },
    { service_id: "accueil", civilite: null, prenom: "Antoine", nom: "Garnier", email: null, position: 1 },
    { service_id: "louange", civilite: null, prenom: "Quentin", nom: "Blanc", email: "quentin@example.org", position: 0 },
    { service_id: "sacristie", civilite: null, prenom: "Jean", nom: "Brunet", email: "jean@example.org", telephone: "06 39 98 31 62", position: 0 },
    { service_id: "maraudes", civilite: null, prenom: "Sébastien", nom: "Allard", email: "sebastien@example.org", position: 0 },
    { service_id: "scouts", civilite: null, prenom: "Paule et Yann", nom: "Mikoua", email: "mikoua@example.org", position: 0 },
    { service_id: "spot", civilite: "Père", prenom: "Jean", nom: "Dupuis", email: "pere.jean@example.org", telephone: "+33 6 39 98 22 05", position: 0 },
  ],
  responsables: [
    { pole_id: "dimanche", civilite: null, prenom: "Emmanuel", nom: "Moreau", email: "emmanuel@example.org", position: 0 },
    { pole_id: "dimanche", civilite: null, prenom: "Delphine", nom: "Moreau", email: "delphine@example.org", position: 1 },
    { pole_id: "dimanche", civilite: null, prenom: "Claire", nom: "Vannier", email: "claire@example.org", position: 2 },
    { pole_id: "dimanche", civilite: null, prenom: "Stanislas", nom: "Vannier", email: "stanislas@example.org", position: 3 },
    { pole_id: "solidarite", civilite: null, prenom: "Jean", nom: "Brunet", email: "jean@example.org", position: 0 },
    { pole_id: "jeunes", civilite: null, prenom: "Alexia", nom: "do Carmo", email: "alexia@example.org", position: 0 },
  ],
  messages: [],
  // Entraide : demandes fictives (statut, ancienneté en jours). Numéros de la tranche 06 39 98 réservée aux fictions.
  entraide: [
    { id: "e1", prenom: "Jeanne", telephone: "+33639980001", quartier: "Croix-Rousse", besoin: "Me conduire chez le médecin, je ne peux pas me déplacer seule.", quand: "Jeudi 14 h", statut: "publiee", jours: 0 },
    { id: "e2", auteur: "admin@example.org", prenom: "Paul", telephone: "+33639980002", quartier: "", besoin: "Changer une ampoule au plafond de la cuisine, je n'ai pas d'escabeau.", quand: "Cette semaine", statut: "publiee", jours: 1 },
    { id: "e3", auteur: "marie@example.org", prenom: "Marie", telephone: "+33639980003", quartier: "Presqu'île", besoin: "Porter des courses lourdes depuis le marché.", quand: "Samedi matin", statut: "publiee", jours: 2 },
    { id: "e4", prenom: "Bernard", telephone: "+33639980004", quartier: "Saint-Jean", besoin: "Monter un meuble livré en kit : une armoire deux portes, notice comprise mais je n'y arrive pas seul.", quand: "Le week-end prochain", statut: "publiee", jours: 3 },
    { id: "e5", prenom: "Monique", telephone: "+33639980005", quartier: "Terreaux", besoin: "Apprendre à faire un appel vidéo avec mes petits-enfants.", quand: "", statut: "publiee", jours: 5 },
    { id: "e6", prenom: "Henri", telephone: "+33639980006", quartier: "Fourvière", besoin: "M'accompagner à la messe du dimanche, je marche difficilement.", quand: "Dimanche 10 h 30", statut: "a_valider", jours: 0 },
    { id: "e7", auteur: "admin@example.org", prenom: "Colette", telephone: "+33639980007", quartier: "Guillotière", besoin: "Réparer un robinet qui fuit dans la salle de bains.", quand: "Avant vendredi", statut: "a_valider", jours: 1 },
    { id: "e8", auteur: "admin@example.org", prenom: "Gérard", telephone: "+33639980008", quartier: "Ainay", besoin: "Transporter des cartons de livres jusqu'à la bibliothèque paroissiale.", quand: "Mardi", statut: "pourvue", jours: 8 },
  ],
  // Billetteries HelloAsso (direct : lue en direct, et non importée dans la base) : dates en jours par rapport à aujourd'hui, montants en
  // centimes. Une ligne par billet ou don (etat : paye, inscrit, annule). Noms et adresses fictifs.
  billetteries: [
    { slug: "diner-paroissial", titre: "Conférence Lyon Centre 2027 – Dîner des intervenants", direct: true, etat: "publiee", debut: 12, fin: 12, lieu: "Salle Saint-Paul, 3 place Gerson, 69005 Lyon",
      vente_debut: -20, vente_fin: 10,
      tarifs: [{ id: 1, nom: "Adulte", prix: 1500, type: "billet" }, { id: 2, nom: "Enfant (moins de 12 ans)", prix: 500, type: "billet" }, { id: 3, nom: "Don à la paroisse", prix: 0, libre: true, type: "don" }],
      lignes: [
        { id: 101, type: "billet", etat: "paye", tarif: "Adulte", prenom: "Antoine", nom: "Garnier", montant: 1500, payeur: { prenom: "Antoine", nom: "Garnier", email: "antoine@example.org" }, commande: 9001, jours: -9,
          options: [{ nom: "Covoiturage", montant: 0 }], champs: [{ nom: "Régime alimentaire", reponse: "Végétarien" }, { nom: "Mon code postal", reponse: "69003" }] },
        { id: 102, champs: [{ nom: "Mon code postal", reponse: "69100" }], type: "billet", etat: "paye", tarif: "Adulte", prenom: "Claire", nom: "Roux", montant: 1500, payeur: { prenom: "Antoine", nom: "Garnier", email: "antoine@example.org" }, commande: 9001, jours: -9 },
        { id: 103, champs: [{ nom: "Mon code postal", reponse: "69003" }], type: "billet", etat: "paye", tarif: "Enfant (moins de 12 ans)", prenom: "Léa", nom: "Garnier", montant: 500, payeur: { prenom: "Antoine", nom: "Garnier", email: "antoine@example.org" }, commande: 9001, jours: -9 },
        { id: 104, type: "don", etat: "paye", tarif: "Don à la paroisse", prenom: "Antoine", nom: "Garnier", montant: 2000, payeur: { prenom: "Antoine", nom: "Garnier", email: "antoine@example.org" }, commande: 9001, jours: -9 },
        { id: 105, champs: [{ nom: "Mon code postal", reponse: "1000" }], type: "billet", etat: "paye", tarif: "Adulte", prenom: "Magali", nom: "de Laforêt", montant: 1500, payeur: { prenom: "Magali", nom: "de Laforêt", email: "magali@example.org" }, commande: 9002, jours: -4 },
        { id: 106, champs: [{ nom: "Mon code postal", reponse: "Lyon" }], type: "billet", etat: "inscrit", tarif: "Adulte", prenom: "Bernard", nom: "Michaud", montant: 0, payeur: { prenom: "Bernard", nom: "Michaud", email: "" }, commande: 9003, jours: -2, code: "INTERVENANT" },
        { id: 107, type: "billet", etat: "annule", tarif: "Adulte", prenom: "Quentin", nom: "Blanc", montant: 1500, payeur: { prenom: "Quentin", nom: "Blanc", email: "quentin@example.org" }, commande: 9004, jours: -3 },
      ] },
    { slug: "pelerinage-fourviere", titre: "Conférence Lyon Centre 2027 – Pass week-end", direct: true, etat: "privee", debut: 40, fin: 41, lieu: "Basilique de Fourvière, 69005 Lyon",
      tarifs: [{ id: 4, nom: "Participation", prix: 2500, type: "billet" }],
      lignes: [
        { id: 201, champs: [{ nom: "Mon code postal", reponse: "38000" }], type: "billet", etat: "paye", tarif: "Participation", prenom: "Cyril", nom: "Delorme", montant: 2500, payeur: { prenom: "Cyril", nom: "Delorme", email: "cyril@example.org" }, commande: 9101, jours: -1 },
      ] },
    { slug: "concert-noel", titre: "Concert de Noël", etat: "brouillon", debut: 22, fin: 22, tarifs: [], lignes: [] },
    { slug: "kermesse", titre: "Conférence Lyon Centre 2026 – Inspire le monde", etat: "publiee", debut: -160, fin: -160, lieu: "Cour de l'école Saint-Jean, 69005 Lyon",
      tarifs: [{ id: 5, nom: "Repas", prix: 1200, type: "billet" }],
      lignes: [
        { id: 301, champs: [{ nom: "Mon code postal", reponse: "69002 Lyon" }], type: "billet", etat: "paye", tarif: "Repas", prenom: "Magalie", nom: "Delaforet", montant: 1200, payeur: { prenom: "Magalie", nom: "Delaforet", email: "magali@example.org" }, commande: 9201, jours: -170 },
        { id: 302, champs: [{ nom: "Mon code postal", reponse: "20090" }], type: "billet", etat: "paye", tarif: "Repas", prenom: "CLAIRE", nom: "Roux", montant: 1200, payeur: { prenom: "Antoine", nom: "Garnier", email: "Antoine@example.org" }, commande: 9202, jours: -165 },
      ] },
  ],
  // Paroissiens vérifiés (comme la table paroissiens_verifies) : badge à côté de leur prénom dans l'entraide
  verifies: ["marie@example.org", "damien@example.org"],
  // Messagerie : une conversation par personne qui propose son aide (aidant : son e-mail), messages datés en heures
  entraideConversations: [
    { id: "c1", demande: "e2", aidant: "damien@example.org", prenom: "Damien", heures: 20 },
    { id: "c2", demande: "e2", aidant: "claire@example.org", prenom: "Claire", heures: 6 },
    { id: "c3", demande: "e8", aidant: "thomas@example.org", prenom: "Thomas", heures: 200 },
    { id: "c4", demande: "e3", aidant: "admin@example.org", prenom: "Admin", heures: 5 },
  ],
  entraideMessages: [
    { id: "m1", conversation: "c1", auteur: "damien@example.org", texte: "Bonjour ! J'ai un escabeau, je peux passer jeudi en fin de journée.", heures: 20 },
    { id: "m2", conversation: "c1", auteur: "damien@example.org", texte: "Vers 18 h, ça vous irait ?", heures: 19.5 },
    { id: "m3", conversation: "c2", auteur: "claire@example.org", texte: "Si jeudi ne convient pas, je suis disponible samedi matin.", heures: 6 },
    { id: "m4", conversation: "c3", auteur: "thomas@example.org", texte: "Je peux transporter les cartons mardi avec ma voiture.", heures: 200 },
    { id: "m5", conversation: "c4", auteur: "admin@example.org", texte: "Je passe au marché samedi, je peux porter vos courses.", heures: 5 },
    { id: "m6", conversation: "c4", auteur: "marie@example.org", texte: "Merci beaucoup ! Rendez-vous à 10 h devant l'entrée ?", heures: 3 },
  ],
};
