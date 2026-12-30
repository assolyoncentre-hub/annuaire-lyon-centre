// Faux serveur injecté dans la page avant ses scripts (window.__api, utilisé à la place de Supabase).
// Il reproduit les réponses de la base : lectures publiques sans e-mails, règles d'accès, enregistrements.
// window.__S contient les données (modifiables par les tests), window.__calls la liste des appels.
module.exports = function installFakeApi({ data, user, acces, desactives, billetGestionnaires }) {
  const S = JSON.parse(JSON.stringify(data));
  let n = 0;
  for (const r of [...S.contacts, ...S.responsables]) r.id = "r" + n++;
  // Identifiants des nouveaux enregistrements : à la suite des plus grands déjà présents. Les données gardées par la
  // version de test en contiennent d'une visite précédente ; repartir de zéro créait des doublons (un message
  // supprimé « introuvable », parce qu'un autre message portait le même identifiant)
  for (const [, k] of JSON.stringify(S).matchAll(/"id":"[a-z]+(\d+)"/g)) n = Math.max(n, Number(k) + 1);
  window.__S = S;
  window.__calls = [];
  const log = (name, arg) => window.__calls.push({ name, arg });
  const clone = x => JSON.parse(JSON.stringify(x));
  let session = user ? { user: { id: "u1", email: user.email, user_metadata: { full_name: user.name || "" } } } : null;
  // Droits : S.acces (par e-mail : "admin", "leaders" ou "aucun", et fiches hors annuaire), sinon « leaders » pour
  // tout contact de l'annuaire, sinon aucun
  S.acces = acces || (user && user.admin ? [{ email: user.email.toLowerCase(), droit: "admin", prenom: "", nom: "", billetteries: !!user.billetteries }] : []);
  const isContact = e => [...S.contacts, ...S.responsables].some(r => (r.email || "").toLowerCase() === e);
  // Comptes désactivés (comme la table comptes_desactives) : plus aucun droit, donc plus de connexion
  S.desactives ||= (desactives || []).map(email => ({ email, desactive_le: new Date().toISOString() }));
  const desactive = e => S.desactives.some(d => d.email === e);
  // [module billet] Gestionnaires de la billetterie de la paroisse (comme billet.gestionnaires, toutes les billetteries) :
  // indépendants de acces ; user.billet en ajoute la personne connectée
  S.billetGestionnaires ||= [...(billetGestionnaires || []), ...(user?.billet ? [user.email.toLowerCase()] : [])]; // [module billet]
  // Paroissiens vérifiés (comme la table paroissiens_verifies et _paroissien_verifie)
  S.verifies = (S.verifies || []).map(v => typeof v === "string" ? { email: v, verifie_le: new Date().toISOString() } : v);
  const verifie = e => !!e && S.verifies.some(v => v.email === String(e).trim().toLowerCase());
  // Mon profil : toute personne connectée qui a un droit (annuaire ou entraide), comme acces_autorise
  const profilMoi = () => {
    const e = session?.user.email.toLowerCase();
    if (!e || desactive(e) || (!droitDe(e) && !S.acces.find(x => x.email === e && (x.entraide_voir || x.entraide_moderer)))) throw new Error("Accès refusé.");
    return e;
  };
  const droitDe = e => {
    if (desactive(e)) return null;
    const a = S.acces.find(x => x.email === e);
    if (a) return a.droit === "aucun" ? null : a.droit;
    return isContact(e) ? "leaders" : null;
  };
  const droit = () => session ? droitDe(session.user.email.toLowerCase()) : null;
  const admin = () => droit() === "admin";
  const guard = () => { if (!admin()) throw new Error("refusé (règles d'accès)"); };
  const guardRead = () => { if (!droit()) throw new Error("refusé (règles d'accès)"); };
  // Entraide : droit « voir » ou « modérer » sur la ligne « acces » (fiche contact) ; dates relatives à l'ouverture de la page
  S.entraide ||= [];
  S.entraideConversations ||= [];
  S.entraideMessages ||= [];
  delete S.entraideReponses; // ancienne maquette
  for (const x of [...S.entraideConversations, ...S.entraideMessages]) if (!x.le) x.le = new Date(Date.now() - (x.heures || 0) * 3600000).toISOString();
  const entrDe = e => { if (desactive(e)) return null; const a = S.acces.find(x => x.email === e); return a?.entraide_moderer ? "moderer" : a?.entraide_voir ? "voir" : null; };
  const entrMoi = () => session ? entrDe(session.user.email.toLowerCase()) : null;
  // Billetteries : droit à part (colonne « billetteries » de acces), indépendant du droit sur l'annuaire
  const bilMoi = () => { const e = session?.user.email.toLowerCase(); return !!e && !desactive(e) && !!S.acces.find(x => x.email === e)?.billetteries; };
  const guardVoir = () => { if (!entrMoi()) throw new Error("Accès réservé."); };
  const guardRef = () => { if (entrMoi() !== "moderer") throw new Error("Accès réservé aux modérateurs de l'entraide."); };
  // Signal « en direct » (comme le déclencheur entraide_signaler de la base) ; window.__entraideSignal() le simule.
  // La promesse renvoyée se résout une fois les écoutes rechargées (le faux serveur répond sans minuterie) : un test
  // peut l'attendre au lieu d'une attente fixe
  const ecoutes = new Set();
  const signal = () => new Promise(ok => setTimeout(() => { for (const l of ecoutes) l.onMaj(); setTimeout(ok); }));
  window.__entraideSignal = signal;
  // Messagerie : seuls l'auteur de la demande et la personne qui propose son aide voient la conversation
  const entrEmail = () => session.user.email.toLowerCase();
  const entrAuteurConv = c => S.entraide.find(d => d.id === c.demande)?.auteur || "";
  // Messages masqués par la modération : absents pour l'autre participant ; leur auteur les reçoit sans texte (masque: true)
  const entrMsgs = (conv, moi) => S.entraideMessages.filter(m => m.conversation === conv && (!m.masque || m.auteur === moi)).sort((a, b) => a.le.localeCompare(b.le))
    .map(m => ({ id: m.id, texte: m.masque ? "" : m.texte, le: m.le, moi: m.auteur === moi, modifie: !!m.modifie, masque: !!m.masque }));
  const entrPrenom = e => S.acces.find(a => a.email === e)?.prenom || [...S.contacts, ...S.responsables].find(r => (r.email || "").toLowerCase() === e)?.prenom
    || e.split("@")[0].replace(/^./, x => x.toUpperCase());
  // Demande masquée par la modération : invisible de tous (sauf modération), conversations comprises
  const entrMasquee = id => !!S.entraide.find(d => d.id === id)?.masquee;
  const entrConvMasquee = c => entrMasquee(c?.demande);
  const entrMonMessage = id => {
    const m = S.entraideMessages.find(x => x.id === id && x.auteur === entrEmail());
    const c = m && S.entraideConversations.find(x => x.id === m.conversation);
    if (!m || m.masque || c?.declinee || entrConvMasquee(c)) throw new Error("Message introuvable.");
    return m;
  };
  const ago = j => new Date(Date.now() - j * 86400000).toISOString();
  // Dates des demandes fixées une fois pour toutes (et gardées par la version de test) : sinon, recalculées à chaque
  // lecture, elles avançaient avec l'heure du dernier rechargement
  for (const d of S.entraide) {
    d.cree ??= Date.now() - (d.jours || 0) * 86400000;
    if (d.close == null && d.statut === "pourvue") d.close = Date.now() - ((d.jours || 0) - 1) * 86400000;
    if (d.publieAt == null && !d.jamaisPubliee && d.statut !== "a_valider" && d.statut !== "refusee") d.publieAt = Date.now() - (d.publie ?? d.jours ?? 0) * 86400000;
  }
  const entrRow = d => ({ id: d.id, created_at: d.cree ? new Date(d.cree).toISOString() : ago(d.jours || 0), prenom: d.prenom, telephone: d.telephone, besoin: d.besoin,
    quand: d.quand, quartier: d.quartier, statut: d.statut, publiee_le: d.jamaisPubliee ? null : d.publieAt ? new Date(d.publieAt).toISOString() : d.statut !== "a_valider" && d.statut !== "refusee" ? ago(d.publie ?? d.jours) : null,
    close_le: d.close ? new Date(d.close).toISOString() : d.statut === "pourvue" ? ago(d.jours - 1) : null,
    masquee_le: d.masquee ? new Date(d.masquee).toISOString() : null });
  const norm = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  // Annuaire public : seule la civilité « Père » apparaît, devant le prénom
  const publicName = r => ({ prenom: (r.civilite === "Père" ? "Père " : "") + r.prenom, nom: r.nom });
  const byPos = (a, b) => a.position - b.position;
  const saveRows = (table, key, id, people) => {
    S[table] = S[table].filter(r => r[key] !== id).concat(people.map((p, i) => ({ id: "r" + n++, ...p, [key]: id, position: i })));
  };

  window.__api = {
    // Entraide : mêmes règles que les fonctions entraide_* de la base
    async entraide() {
      guardVoir(); log("entraide");
      return S.entraide.filter(d => d.statut === "publiee" && !d.masquee).map(d => ({ id: d.id, prenom: d.prenom, quartier: d.quartier, besoin: d.besoin, quand: d.quand, publie_le: entrRow(d).publiee_le, verifie: verifie(d.auteur),
        propositions: S.entraideConversations.filter(c => c.demande === d.id && !c.declinee).length })) // nombre seulement : les conversations restent privées
        .sort((a, b) => b.publie_le.localeCompare(a.publie_le));
    },
    async entraidePourvues() {
      guardVoir(); log("entraidePourvues");
      return S.entraide.filter(d => d.statut === "pourvue" && !d.masquee).map(entrRow).filter(d => d.publiee_le && Date.now() - new Date(d.close_le) < 30 * 86400000)
        .map(d => ({ id: d.id, prenom: d.prenom, quartier: d.quartier, besoin: d.besoin, quand: d.quand, publie_le: d.publiee_le, close_le: d.close_le, verifie: verifie(S.entraide.find(x => x.id === d.id)?.auteur) }))
        .sort((a, b) => b.close_le.localeCompare(a.close_le));
    },
    async entraideDemander(d) {
      guardVoir(); log("entraideDemander", d);
      if (d.p_site) return null;
      if (!d.p_accord) throw new Error("Votre accord est nécessaire pour publier la demande.");
      if (String(d.p_besoin || "").trim().length < 3) throw new Error("Décrivez en quelques mots ce dont vous avez besoin.");
      // Prénom : celui de ma fiche s'il y en a un (le prénom envoyé est alors ignoré), comme entraide_demander
      const prenom = (await this.entraideMaFiche()).prenom || String(d.p_prenom || "").trim();
      if (!prenom) throw new Error("Indiquez votre prénom.");
      // Téléphone facultatif (le formulaire ne le demande plus), vérifié s'il est donné
      let t = String(d.p_telephone || "").replace(/[\s.()\/-]/g, "") || null;
      if (t?.startsWith("00")) t = "+" + t.slice(2); else if (/^0[1-9]\d{8}$/.test(t || "")) t = "+33" + t.slice(1);
      if (t && !/^\+[1-9]\d{7,14}$/.test(t)) throw new Error("Numéro de téléphone invalide (exemple : 06 12 34 56 78).");
      const moi = session.user.email.toLowerCase();
      if (S.entraide.filter(x => x.statut === "a_valider" && ((t && x.telephone === t) || x.auteur === moi)).length >= 3) throw new Error("Vous avez déjà plusieurs demandes en attente : un référent va les relire très vite.");
      const id = "e" + n++;
      signal();
      S.entraide.push({ id, auteur: session.user.email.toLowerCase(), prenom, telephone: t, besoin: d.p_besoin.trim(), quand: (d.p_quand || "").trim(), quartier: (d.p_quartier || "").trim(), statut: "a_valider", jours: 0, cree: Date.now() });
      return id;
    },
    async droitEntraide() { return entrMoi(); },
    // Comme mon_droit_billetteries : case « billetteries » de ma fiche d'accès, compte actif
    async droitBilletteries() { return bilMoi(); },
    // [module billet] Comme billet_mon_droit : « toutes » pour un gestionnaire de toutes les billetteries, compte actif
    async droitBillet() { const e = session?.user.email.toLowerCase(); return e && !desactive(e) && S.billetGestionnaires.includes(e) ? "toutes" : null; }, // [module billet]
    // Comme entraide_retirer : l'auteur supprime sa demande en attente de validation, ou publiée tant qu'aucun message n'a été échangé
    async entraideRetirer(id) {
      guardVoir(); log("entraideRetirer", id);
      const d = S.entraide.find(x => x.id === id);
      if (!d || d.auteur !== entrEmail() || d.masquee) throw new Error("Demande introuvable.");
      if (!["a_valider", "publiee"].includes(d.statut)) throw new Error("Cette demande n'est plus en cours.");
      const convs = S.entraideConversations.filter(c => c.demande === id).map(c => c.id);
      if (S.entraideMessages.some(m => convs.includes(m.conversation))) throw new Error("Quelqu'un vous a déjà répondu : utilisez « C'est réglé ».");
      S.entraideConversations = S.entraideConversations.filter(c => c.demande !== id);
      S.entraide = S.entraide.filter(x => x !== d);
      signal();
    },
    // Comme entraide_regler : « C'est réglé », par l'auteur d'une demande publiée (elle devient pourvue)
    async entraideRegler(id) {
      guardVoir(); log("entraideRegler", id);
      const d = S.entraide.find(x => x.id === id);
      if (!d || d.auteur !== entrEmail() || d.masquee) throw new Error("Demande introuvable.");
      if (d.statut !== "publiee") throw new Error("Cette demande n'est plus en cours.");
      d.publieAt = new Date(entrRow(d).publiee_le).getTime(); // garde sa date de publication
      d.statut = "pourvue"; d.close = Date.now();
      signal();
    },
    // Comme entraide_ma_fiche : mes prénom, nom et téléphone (fiche d'accès, sinon contact d'un staff, sinon responsable de pôle)
    async entraideMaFiche() {
      if (!session) throw new Error("refusé (règles d'accès)");
      log("entraideMaFiche");
      const e = entrEmail(), mien = r => (r.email || "").toLowerCase() === e, a = S.acces.find(mien) || {};
      const autres = [...S.contacts, ...S.responsables].filter(mien);
      const champ = k => (a[k] || "").trim() || autres.map(r => (r[k] || "").trim()).find(Boolean) || null;
      return { prenom: champ("prenom"), nom: champ("nom"), telephone: champ("telephone"), verifie: verifie(e) };
    },
    // Messagerie : mêmes règles que entraide_mes_demandes, entraide_mes_aides, entraide_ecrire… de la base
    async entraideMesDemandes() {
      guardVoir(); log("entraideMesDemandes");
      const moi = entrEmail();
      return S.entraide.filter(d => d.auteur === moi && !d.masquee).map(d => { const r = entrRow(d); return {
        id: d.id, prenom: d.prenom, besoin: d.besoin, quand: d.quand, quartier: d.quartier, statut: d.statut, created_at: r.created_at,
        conversations: S.entraideConversations.filter(c => c.demande === d.id).sort((a, b) => a.le.localeCompare(b.le))
          .map(c => ({ id: c.id, prenom: c.prenom, verifie: verifie(c.aidant), declinee: !!c.declinee, messages: entrMsgs(c.id, moi) })) }; })
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
    },
    async entraideMesAides() {
      guardVoir(); log("entraideMesAides");
      const moi = entrEmail();
      return S.entraideConversations.filter(c => c.aidant === moi && !entrConvMasquee(c)).sort((a, b) => a.le.localeCompare(b.le))
        .map(c => ({ id: c.id, demande_id: c.demande, declinee: !!c.declinee, messages: entrMsgs(c.id, moi) }));
    },
    async entraideEcrire(texte, cible) {
      guardVoir(); log("entraideEcrire", { texte, ...cible });
      const moi = entrEmail(), t = String(texte || "").trim();
      if (!t) throw new Error("Écrivez votre message.");
      if (t.length > 2000) throw new Error("Le message doit faire 2000 caractères au maximum.");
      let c;
      if (!cible.p_conversation) {
        const d = S.entraide.find(x => x.id === cible.p_demande);
        if (!d || d.statut !== "publiee" || d.masquee) throw new Error("Cette demande n'est plus en cours.");
        if (d.auteur === moi) throw new Error("Vous ne pouvez pas proposer votre aide sur votre propre demande.");
        c = S.entraideConversations.find(x => x.demande === d.id && x.aidant === moi);
        if (!c) S.entraideConversations.push(c = { id: "c" + n++, demande: d.id, aidant: moi, prenom: entrPrenom(moi), le: new Date().toISOString() });
      } else {
        c = S.entraideConversations.find(x => x.id === cible.p_conversation);
        if (!c || ![c.aidant, entrAuteurConv(c)].includes(moi) || entrConvMasquee(c)) throw new Error("Conversation introuvable.");
      }
      if (c.declinee) throw new Error("Cette conversation est terminée.");
      const id = "m" + n++;
      S.entraideMessages.push({ id, conversation: c.id, auteur: moi, texte: t, le: new Date().toISOString() });
      signal();
      return id;
    },
    async entraideMessageModifier(id, texte) {
      guardVoir(); log("entraideMessageModifier", { id, texte });
      const t = String(texte || "").trim();
      if (!t) throw new Error("Écrivez votre message.");
      const m = entrMonMessage(id);
      if (m.texte !== t) { m.texte = t; m.modifie = true; signal(); }
    },
    async entraideMessageSupprimer(id) {
      guardVoir(); log("entraideMessageSupprimer", id);
      const m = entrMonMessage(id);
      S.entraideMessages = S.entraideMessages.filter(x => x !== m);
      if (!S.entraideMessages.some(x => x.conversation === m.conversation)) S.entraideConversations = S.entraideConversations.filter(c => c.id !== m.conversation);
      signal();
    },
    async entraideDecliner(conv, declinee) {
      guardVoir(); log("entraideDecliner", { conv, declinee });
      const c = S.entraideConversations.find(x => x.id === conv);
      if (!c || entrAuteurConv(c) !== entrEmail() || entrConvMasquee(c)) throw new Error("Conversation introuvable.");
      c.declinee = !!declinee; signal();
    },
    async entraideModeration() { guardRef(); return S.entraide.map(entrRow).sort((a, b) => b.created_at.localeCompare(a.created_at)); },
    // Comme entraide_moderation_verifiees : identifiants des demandes dont l'auteur est vérifié
    async entraideModerationVerifiees() { guardRef(); return S.entraide.filter(d => verifie(d.auteur)).map(d => d.id); },
    async entraideModifier(id, c) {
      guardRef(); log("entraideModifier", { id, ...c });
      const d = S.entraide.find(x => x.id === id);
      if (!d) throw new Error("Demande introuvable.");
      if (c.p_statut && c.p_statut !== d.statut) {
        d.statut = c.p_statut;
        if (c.p_statut === "publiee") { d.publie = 0; d.publieAt = Date.now(); }
        d.close = ["pourvue", "refusee"].includes(c.p_statut) ? Date.now() : null;
      }
      for (const [k, f] of [["p_prenom", "prenom"], ["p_besoin", "besoin"], ["p_quand", "quand"], ["p_quartier", "quartier"]]) {
        if (c[k] != null && (String(c[k]).trim() || (f !== "prenom" && f !== "besoin"))) d[f] = String(c[k]).trim();
      }
      signal();
      return entrRow(d);
    },
    // Comme entraide_moderation_conversations : toutes les conversations et leurs messages, masqués compris
    async entraideModerationConversations() {
      guardRef(); log("entraideModerationConversations");
      return [...S.entraideConversations].sort((a, b) => a.le.localeCompare(b.le)).map(c => {
        const d = S.entraide.find(x => x.id === c.demande);
        return { id: c.id, demande_id: c.demande, prenom: c.prenom, verifie: verifie(c.aidant), declinee: !!c.declinee,
          messages: S.entraideMessages.filter(m => m.conversation === c.id).sort((a, b) => a.le.localeCompare(b.le))
            .map(m => ({ id: m.id, prenom: m.auteur === c.aidant ? c.prenom : d?.prenom || "", verifie: verifie(m.auteur), texte: m.texte, le: m.le, modifie: !!m.modifie, masque: !!m.masque })) };
      });
    },
    // Comme entraide_masquer_message : la modération masque (ou réaffiche) un message
    async entraideMasquerMessage(id, masque) {
      guardRef(); log("entraideMasquerMessage", { id, masque });
      const m = S.entraideMessages.find(x => x.id === id);
      if (!m) throw new Error("Message introuvable.");
      m.masque = masque ? m.masque || Date.now() : null;
      signal();
    },
    // Comme entraide_masquer : la modération masque (ou réaffiche) une demande déjà visible (publiée ou terminée)
    async entraideMasquer(id, masquee) {
      guardRef(); log("entraideMasquer", { id, masquee });
      const d = S.entraide.find(x => x.id === id);
      if (!d) throw new Error("Demande introuvable.");
      if (masquee && d.statut === "a_valider") throw new Error("Une demande à valider n'est visible de personne.");
      d.masquee = masquee ? d.masquee || Date.now() : null;
      signal();
      return entrRow(d);
    },
    async entraideSupprimer(id) { guardRef(); log("entraideSupprimer", id); const i = S.entraide.findIndex(x => x.id === id); if (i < 0) throw new Error("Demande introuvable."); S.entraide.splice(i, 1); S.entraideConversations = S.entraideConversations.filter(c => c.demande !== id); signal(); }, // conversations effacées avec (on delete cascade)
    // En direct : comme le canal privé « entraide » de la base (écoute réservée aux comptes avec un droit Entraide)
    async entraideEnDirect(onMaj, onEtat) {
      log("entraideEnDirect");
      if (!entrMoi()) { setTimeout(() => onEtat(false)); return () => {}; }
      const l = { onMaj };
      ecoutes.add(l); setTimeout(() => onEtat(true));
      return () => ecoutes.delete(l);
    },
    async loadPublic() {
      log("loadPublic");
      return { poles: clone(S.poles), services: S.services.map(s => ({ ...s, nb_contacts: S.contacts.filter(c => c.service_id === s.id).length })) };
    },
    async contacts(id) { log("contacts", id); if (S.services.find(s => s.id === id)?.masque) return []; return S.contacts.filter(c => c.service_id === id).sort(byPos).map(publicName); },
    async responsables(id) { log("responsables", id); return S.responsables.filter(c => c.pole_id === id).sort(byPos).map(publicName); },
    async searchPeople(q) {
      log("searchPeople", q);
      const terms = norm(q).split(/[^a-z0-9]+/).filter(Boolean);
      if (terms.join("").length < 2) return [];
      const hit = r => { const w = norm((r.civilite === "Père" ? "Père " : "") + r.prenom + " " + r.nom).split(/[^a-z0-9]+/); return terms.every(t => w.some(x => x.startsWith(t))); };
      return [...S.contacts.filter(hit).map(r => ({ service_id: r.service_id, pole_id: null })),
        ...S.responsables.filter(hit).map(r => ({ service_id: null, pole_id: r.pole_id }))];
    },
    async sendMessage(m) {
      log("sendMessage", m);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m.email)) throw new Error("Merci de remplir tous les champs obligatoires avec une adresse e-mail valide.");
      S.messages.unshift({ ...m, id: "m" + n++, created_at: new Date().toISOString(), envoye: false, erreur: "Envoi d'e-mails non configuré",
        services: m.service_id ? { name: S.services.find(s => s.id === m.service_id).name } : null,
        poles: m.pole_id ? { name: S.poles.find(p => p.id === m.pole_id).name } : null });
      return { ok: true, envoye: false };
    },
    authNeeded: () => true,
    async session() { return session; },
    async onAuth(cb) { window.__authCb = cb; },
    // Connexion par code : le bon code est toujours 123456
    async canSignIn(email) { const e = email.toLowerCase(); log("canSignIn", email); return !!droitDe(e) || !!entrDe(e); },
    // Comme hook_avant_creation_compte : toute adresse, sauf un compte désactivé
    async sendCode(email) { log("sendCode", email); if (desactive(email.toLowerCase())) throw new Error("Ce compte a été désactivé."); },
    // Lien de l'e-mail : l'empreinte « lien-ok » connecte damien@example.org
    async verifyLink(hash) {
      log("verifyLink", hash);
      if (hash !== "lien-ok") throw new Error("Token has expired or is invalid");
      session = { user: { id: "u-lien", email: "damien@example.org", user_metadata: {} } };
      window.__authCb?.(session);
    },
    async verifyCode(email, code) {
      log("verifyCode", { email, code });
      if (code !== "123456") throw new Error("Token has expired or is invalid");
      session = { user: { id: "u-" + email, email, user_metadata: {} } };
      window.__authCb?.(session);
    },
    // Bouton Google simulé : un clic compte comme une demande de connexion
    async googleButton(el) {
      el.innerHTML = '<button type="button">Se connecter avec Google</button>';
      el.firstChild.onclick = () => log("signIn");
    },
    async signOut() { log("signOut"); session = null; },
    async droit() { return droit(); },
    async photos() { guardRead(); return Object.entries(S.photos || {}).map(([email, data]) => ({ email, data })); },
    async photoGrande(email) { guardRead(); log("photoGrande", email); const e = email.toLowerCase(); return (S.grandes || {})[e] || (S.photos || {})[e] || null; },
    async savePhoto(email, data, grand) {
      guard(); log("savePhoto", { email, data, grand });
      S.photos ||= {}; S.grandes ||= {};
      const e = email.toLowerCase();
      if (data) { S.photos[e] = data; S.grandes[e] = grand || null; } else { delete S.photos[e]; delete S.grandes[e]; }
    },
    async loadAdmin() { guardRead(); return { contacts: clone(S.contacts), responsables: clone(S.responsables) }; },
    async messages() { guard(); return clone(S.messages); },
    async saveService(s, people) {
      guard(); log("saveService", { s, people });
      const i = S.services.findIndex(x => x.id === s.id); i < 0 ? S.services.push(s) : (S.services[i] = s);
      saveRows("contacts", "service_id", s.id, people);
    },
    async deleteService(id) { guard(); log("deleteService", id); S.services = S.services.filter(s => s.id !== id); S.contacts = S.contacts.filter(c => c.service_id !== id); },
    async savePole(p, people) {
      guard(); log("savePole", { p, people });
      const i = S.poles.findIndex(x => x.id === p.id); i < 0 ? S.poles.push(p) : (S.poles[i] = p);
      saveRows("responsables", "pole_id", p.id, people);
    },
    async deletePole(id) { guard(); if (S.services.some(s => s.pole_id === id)) throw new Error("pôle utilisé"); S.poles = S.poles.filter(p => p.id !== id); },
    async savePerson(fields, plan, d = "leaders") {
      guard(); log("savePerson", { fields, plan, droit: d });
      const e = (fields.email || "").toLowerCase() || null, ancien = (fields.ancien_email || "").toLowerCase() || null;
      const moi = session.user.email.toLowerCase();
      const avant = S.acces.find(a => a.email === (ancien || e)) || {};
      let voir = !!avant.entraide_voir, moderer = !!avant.entraide_moderer;
      if ("entraide" in fields) { moderer = fields.entraide === "moderer"; voir = moderer || fields.entraide === "voir"; }
      if ([e, ancien].includes(moi) && (d !== "admin" || e !== ancien || voir !== !!avant.entraide_voir || moderer !== !!avant.entraide_moderer)) throw new Error("Vous ne pouvez pas modifier votre propre accès.");
      const { ancien_email, entraide, ...row } = fields;
      for (const kind of ["contacts", "responsables"]) {
        const pl = plan[kind] || {};
        S[kind] = S[kind].filter(r => !(pl.del || []).includes(r.id));
        for (const r of S[kind]) if ((pl.keep || []).includes(r.id)) Object.assign(r, row);
        for (const a of pl.add || []) S[kind].push({ id: "r" + n++, ...row, ...a });
      }
      if (ancien && ancien !== e) S.acces = S.acces.filter(a => a.email !== ancien);
      if (!e) return;
      const hors = !isContact(e);
      if (hors && d === "aucun" && !voir) throw new Error("Une personne sans staff ni pôle doit avoir un droit.");
      S.acces = S.acces.filter(a => a.email !== e);
      // Droit « billetteries » : pas sur la fiche, gardé tel quel (et la ligne avec lui)
      const bil = !!avant.billetteries;
      if (d !== "leaders" || hors || voir || bil) S.acces.push({ email: e, droit: d, civilite: row.civilite || null, prenom: row.prenom || "", nom: row.nom || "", telephone: row.telephone || null, entraide_voir: voir, entraide_moderer: moderer, billetteries: bil });
    },
    async acces() { guard(); return clone(S.acces).sort((a, b) => a.email.localeCompare(b.email)); },
    async saveAcces(email, d) {
      guard(); log("saveAcces", { email, droit: d });
      if (email === session.user.email.toLowerCase()) throw new Error("Vous ne pouvez pas modifier votre propre accès.");
      if (d) throw new Error("Réglez les droits depuis la fiche du contact.");
      S.acces = S.acces.filter(a => a.email !== email);
    },
    // Comme admin_comptes_desactives / admin_desactiver_compte
    async comptesDesactives() { guard(); return clone(S.desactives).sort((a, b) => a.email.localeCompare(b.email)); },
    async desactiverCompte(email, oui) {
      guard(); log("desactiverCompte", { email, oui });
      const e = (email || "").trim().toLowerCase();
      if (!e) throw new Error("Ce contact n'a pas d'adresse e-mail.");
      if (e === session.user.email.toLowerCase()) throw new Error("Vous ne pouvez pas désactiver votre propre compte.");
      if (oui) { if (!desactive(e)) S.desactives.push({ email: e, desactive_le: new Date().toISOString() }); }
      else S.desactives = S.desactives.filter(d => d.email !== e);
    },
    // Comme mon_etat_compte / creer_mon_compte : adresse vérifiée sans fiche → profil à remplir ; la fiche créée
    // n'a que le droit « Voir l'entraide »
    async etatCompte() {
      const e = session?.user.email.toLowerCase();
      if (!e) return null;
      if (desactive(e)) return "desactive";
      if (droitDe(e) || entrDe(e)) return "actif";
      if (S.acces.some(a => a.email === e) || [...S.contacts, ...S.responsables].some(r => (r.email || "").toLowerCase() === e)) return "sans_droit";
      return "a_creer";
    },
    async creerMonCompte(f) {
      log("creerMonCompte", f);
      if (await window.__api.etatCompte() !== "a_creer") throw new Error("Ce compte existe déjà ou ne peut pas être créé.");
      const civ = (f.civilite || "").trim() || null, pr = (f.prenom || "").trim(), no = (f.nom || "").trim(), tel = (f.telephone || "").trim() || null;
      if (!f.accord) throw new Error("Merci d'accepter la conservation de vos informations.");
      if (civ && !["Madame", "Monsieur", "Père"].includes(civ)) throw new Error("Civilité inconnue.");
      if (!pr || !no) throw new Error("Indiquez votre prénom et votre nom.");
      if (tel && !/^[+0-9 .()\/-]{6,30}$/.test(tel)) throw new Error("Numéro de téléphone invalide.");
      S.acces.push({ email: session.user.email.toLowerCase(), droit: "aucun", civilite: civ, prenom: pr, nom: no, telephone: tel, entraide_voir: true, entraide_moderer: false, accord_donnees_le: new Date().toISOString() });
    },
    // Comme mon_profil / mon_profil_enregistrer / mon_profil_photo : mes propres informations, sur toutes mes lignes
    // (staffs, pôles, fiche « acces ») ; e-mail, droits, responsabilités et vérification ne se changent pas ici
    async monProfil() {
      log("monProfil");
      const e = profilMoi(), a = S.acces.find(x => x.email === e);
      const mes = l => l.filter(r => (r.email || "").toLowerCase() === e).sort((x, y) => (x.position ?? 0) - (y.position ?? 0));
      const c = mes(S.contacts), r = mes(S.responsables);
      const champ = k => [a, c[0], r[0]].map(x => String(x?.[k] ?? "").trim()).find(Boolean) || "";
      const noms = (l, k, src) => l.map(x => src.find(s => s.id === x[k])?.name).filter(Boolean).sort((x, y) => x.localeCompare(y, "fr"));
      return { email: e, civilite: champ("civilite") || null, prenom: champ("prenom"), nom: champ("nom"), telephone: champ("telephone"), verifie: verifie(e),
        staffs: noms(c, "service_id", S.services), poles: noms(r, "pole_id", S.poles), photo: (S.photos || {})[e] || null };
    },
    async monProfilEnregistrer(f) {
      log("monProfilEnregistrer", f);
      const e = profilMoi(), actuel = await window.__api.monProfil();
      const civ = (f.civilite || "").trim() || null, pr = (f.prenom || "").trim(), no = (f.nom || "").trim(), tel = (f.telephone || "").trim() || null;
      if (civ && !["Madame", "Monsieur", "Père"].includes(civ)) throw new Error("Civilité inconnue.");
      if (!pr && !no) throw new Error("Indiquez au moins un prénom ou un nom.");
      if (pr.length > 60 || no.length > 60) throw new Error("Prénom ou nom trop long.");
      if (tel && !/^[+0-9 .()\/-]{6,30}$/.test(tel)) throw new Error("Numéro de téléphone invalide.");
      if (actuel.verifie && (pr !== actuel.prenom || no !== actuel.nom))
        throw new Error("Votre identité a été vérifiée : pour corriger votre prénom ou votre nom, contactez un administrateur.");
      for (const r of [...S.contacts, ...S.responsables, ...S.acces]) if ((r.email || "").toLowerCase() === e) Object.assign(r, { civilite: civ, prenom: pr, nom: no, telephone: tel });
    },
    async monProfilPhoto(data, grand) {
      const e = profilMoi(); log("monProfilPhoto", { data, grand });
      S.photos ||= {}; S.grandes ||= {};
      if (!data) { delete S.photos[e]; delete S.grandes[e]; return; }
      if (!/^data:image\/(jpeg|png|webp);base64,/.test(data)) throw new Error("Format de photo non pris en charge.");
      S.photos[e] = data; S.grandes[e] = grand || null;
    },
    // Comme admin_paroissiens_verifies / admin_verifier_paroissien
    async paroissiensVerifies() { guard(); return clone(S.verifies).sort((a, b) => a.email.localeCompare(b.email)); },
    async verifierParoissien(email, oui) {
      guard(); log("verifierParoissien", { email, oui });
      const e = (email || "").trim().toLowerCase();
      if (!e) throw new Error("Ce contact n'a pas d'adresse e-mail.");
      if (oui) { if (!verifie(e)) S.verifies.push({ email: e, verifie_le: new Date().toISOString() }); }
      else S.verifies = S.verifies.filter(v => v.email !== e);
    },
    // Comme admin_import_enoria : seuls les comptes connus, actifs et pas encore vérifiés sont vérifiés, avec une ligne d'historique
    async importEnoria(exportDu, lignes, comptes) {
      guard(); log("importEnoria", { exportDu, lignes, comptes });
      if (!Array.isArray(comptes) || comptes.length > 5000) throw new Error("Liste de comptes invalide.");
      const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
      const d = exportDu ? new Date(exportDu + "T12:00:00") : null;
      const origine = "Import Enoria" + (d ? " (export du " + d.getDate() + " " + MOIS[d.getMonth()] + " " + d.getFullYear() + ")" : "");
      let nb = 0;
      for (const c of comptes) {
        const e = String(c?.email || "").trim().toLowerCase(), m = String(c?.motif || "").trim().slice(0, 200);
        if (!e.includes("@")) continue;
        const connu = S.acces.some(a => a.email === e) || [...S.contacts, ...S.responsables].some(r => (r.email || "").toLowerCase() === e);
        if (!connu || desactive(e) || verifie(e)) continue;
        S.verifies.push({ email: e, verifie_le: new Date().toISOString() });
        noter(e, "compte", "Paroissien·ne vérifié·e", "Non", "Oui", origine + (m ? " : " + m : "") + ".");
        nb++;
      }
      (S.importsEnoria ||= []).push({ le: new Date().toISOString(), par: session.user.email.toLowerCase(), export_du: exportDu, lignes, verifies: nb });
      return nb;
    },
    // Comme api.js : base (billetteries_liste / billetteries_detail) et lecture en direct de HelloAsso réunies, droit
    // « billetteries » : liste des billetteries, ou détail d'une billetterie (slug) avec une ligne par billet ou don.
    // S.helloassoErreur : HelloAsso ne répond pas, les billetteries marquées « direct » manquent à la liste ;
    // S.helloassoErreurDetail : le détail de celles-ci échoue
    async billetteries(slug) {
      if (!bilMoi()) throw new Error("Accès réservé."); log("billetteries", slug || null);
      const jour = j => j == null ? null : new Date(Date.now() + j * 86400000).toISOString();
      const lignes = b => (b.lignes || []).map(l => ({ options: [], champs: [], code: null, ...clone(l), le: jour(l.jours), jours: undefined }));
      const chiffres = ls => {
        const v = ls.filter(l => l.etat === "paye" || l.etat === "inscrit"), billets = v.filter(l => l.type === "billet");
        return { billets: billets.length, commandes: new Set(v.map(l => l.commande)).size, montant: billets.reduce((s, l) => s + l.montant, 0),
          dons: v.filter(l => l.type === "don").reduce((s, l) => s + l.montant, 0), annules: ls.filter(l => l.etat === "annule").length,
          derniere: v.reduce((m, l) => l.le && (!m || l.le > m) ? l.le : m, null) };
      };
      const fiche = b => ({ slug: b.slug, titre: b.titre, etat: b.etat, debut: jour(b.debut), fin: jour(b.fin), url: "https://www.helloasso.com/associations/association-lyon-centre/evenements/" + b.slug });
      const lu_le = new Date().toISOString(), organisation = "association-lyon-centre";
      // Seules les billetteries de la Conférence Lyon Centre (titre, majuscules et accents ignorés)
      const retenue = b => /conference lyon centre/.test(String(b.titre).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase());
      if (!slug) return { organisation, billetteries: S.billetteries.filter(b => retenue(b) && !(b.direct && S.helloassoErreur)).map(b => ({ ...fiche(b), ...chiffres(lignes(b)) })), lu_le,
        ...(S.helloassoErreur ? { helloasso_erreur: S.helloassoErreur } : {}) };
      const b = S.billetteries.find(x => x.slug === slug && retenue(x));
      if (!b) throw new Error("Billetterie introuvable.");
      if (b.direct && S.helloassoErreurDetail) throw new Error(S.helloassoErreurDetail);
      const ls = lignes(b);
      return { organisation, billetterie: { ...fiche(b), ...chiffres(ls), lieu: b.lieu || null, vente_debut: jour(b.vente_debut), vente_fin: jour(b.vente_fin),
        tarifs: clone(b.tarifs || []).map(t => ({ libre: false, ...t })) }, lignes: ls, lu_le };
    },
    // Comme admin_dernier_import_enoria
    async dernierImportEnoria() {
      guard();
      const i = (S.importsEnoria || []).at(-1);
      return i ? { le: i.le, export_du: i.export_du, lignes: i.lignes, verifies: i.verifies, par_prenom: entrPrenom(i.par) || null } : null;
    },
    async reorder(kind, rows) { guard(); log("reorder", { kind, rows }); for (const r of rows) S[kind].find(x => x.id === r.id).ordre = r.ordre; },
    // Comme admin_historique : historique d'une personne (2 ans), avec l'activité de l'entraide et ses connexions
    async adminHistorique(email) {
      guard(); log("adminHistorique", email);
      const e = String(email || "").trim().toLowerCase(), moi = session.user.email.toLowerCase();
      const d2 = d => d ? new Date(d).toISOString() : null;
      const ev = S.historique.filter(h => h.email === e).map(h => ({ ...h }));
      const ajouter = (le, evenement, avant, apres, details, auteur) => le && ev.push({ le: d2(le), famille: "entraide", evenement, avant, apres, details, auteur });
      for (const d of S.entraide.filter(x => x.auteur === e)) {
        const r = entrRow(d), b = "« " + d.besoin + " »";
        ajouter(r.created_at, "Demande d'aide déposée", null, null, b + (d.quand ? " · Quand\u00a0? " + d.quand : ""), e);
        ajouter(r.publiee_le, "Demande d'aide publiée", "À valider", "Publiée", b, null);
        if (d.statut === "pourvue") ajouter(r.close_le, "Demande d'aide réglée", "Publiée", "C'est réglé", b, e);
        ajouter(r.masquee_le, "Demande d'aide masquée par la modération", null, null, b, null);
      }
      for (const c of S.entraideConversations.filter(x => x.aidant === e)) {
        const d = S.entraide.find(x => x.id === c.demande);
        if (d) ajouter(c.le, "« Je peux aider » sur la demande de " + d.prenom, null, null, "« " + d.besoin + " »", e);
      }
      for (const m of S.entraideMessages.filter(x => x.auteur === e)) {
        const c = S.entraideConversations.find(x => x.id === m.conversation), d = c && S.entraide.find(x => x.id === c.demande);
        if (d) ajouter(m.le, "A écrit à " + (d.auteur === e ? c.prenom : d.prenom), null, null, (d.auteur === e ? "Dans sa demande « " : "Dans la demande de " + d.prenom + " « ") + d.besoin + " »", e);
      }
      const limite = Date.now() - 2 * 365.25 * 86400000;
      return {
        depuis: "2026-11-16", premiere_connexion: e === moi ? new Date(Date.now() - 30 * 86400000).toISOString() : null, derniere_connexion: e === moi ? new Date().toISOString() : null,
        evenements: ev.filter(x => new Date(x.le) > limite).sort((a, b) => b.le.localeCompare(a.le) || (b.ordre ?? 0) - (a.ordre ?? 0)).slice(0, 500)
          .map(({ le, famille, evenement, avant = null, apres = null, details = null, auteur }) => ({ le, famille, evenement, avant, apres, details,
            auteur_prenom: auteur ? entrPrenom(auteur) : null, auteur_lui: auteur === e, auteur_admin: !!auteur && S.acces.some(a => a.email === auteur && a.droit === "admin") })),
      };
    },
  };

  // Historique des comptes (comme la table historique_comptes et ses déclencheurs) : chaque enregistrement compare l'état
  // des personnes avant et après, et note les différences, avec la personne connectée comme auteur
  S.historique ||= [];
  const LIB_DROIT = { admin: "Administrateur", leaders: "Leader", aucun: "Paroissien" };
  const libEntr = a => a?.entraide_moderer ? "Modérer" : a?.entraide_voir ? "Voir" : "Aucun";
  const vide = v => v == null || String(v).trim() === "" ? null : String(v).trim();
  const etat = () => {
    const m = new Map(), pers = e => { if (!m.has(e)) m.set(e, { staffs: [], poles: [] }); return m.get(e); };
    for (const [liste, k, src, cle] of [[S.contacts, "staffs", S.services, "service_id"], [S.responsables, "poles", S.poles, "pole_id"]])
      for (const r of liste) { const e = (r.email || "").trim().toLowerCase(); if (!e) continue; const p = pers(e); p[k].push(src.find(x => x.id === r[cle])?.name || ""); p.profil ||= r; }
    for (const a of S.acces) { const p = pers(a.email); p.acces = a; p.profil = a; }
    for (const e of Object.keys(S.photos || {})) pers(e).photo = S.photos[e];
    for (const v of S.verifies) pers(v.email).verifie = true;
    for (const d of S.desactives) pers(d.email).desactive = true;
    return JSON.parse(JSON.stringify([...m]));
  };
  const noter = (email, famille, evenement, avant = null, apres = null, details = null) =>
    S.historique.push({ email, le: new Date().toISOString(), ordre: n++, auteur: session?.user.email.toLowerCase() || null, famille, evenement, avant, apres, details });
  const comparer = (av, ap) => {
    av = new Map(av); ap = new Map(ap);
    const existe = x => !!x && (!!x.acces || x.staffs.length > 0 || x.poles.length > 0);
    const droitDeLui = x => existe(x) ? LIB_DROIT[x.acces?.droit || (x.staffs.length || x.poles.length ? "leaders" : "")] || null : null;
    const PROFIL = [["civilite", "Civilité modifiée"], ["prenom", "Prénom modifié"], ["nom", "Nom modifié"], ["telephone", "Téléphone modifié"]];
    for (const e of new Set([...av.keys(), ...ap.keys()])) {
      const o = av.get(e), nv = ap.get(e), cree = !existe(o) && existe(nv);
      if (cree) { if (nv.acces?.accord_donnees_le) noter(e, "compte", "Compte créé", null, null, "Conservation des données acceptée"); else if (!nv.staffs.length && !nv.poles.length) noter(e, "compte", "Contact créé"); }
      if (existe(o) && !existe(nv)) { noter(e, "compte", "Contact supprimé"); continue; }
      if (existe(o) && existe(nv)) for (const [k, l] of PROFIL) if (vide(o.profil?.[k]) !== vide(nv.profil?.[k])) noter(e, "profil", l, vide(o.profil?.[k]), vide(nv.profil?.[k]));
      if (existe(nv) && !(cree && nv.acces?.accord_donnees_le)) {
        if (droitDeLui(o) !== droitDeLui(nv)) noter(e, "droits", "Droit sur l'annuaire modifié", droitDeLui(o), droitDeLui(nv));
        if (libEntr(o?.acces) !== libEntr(nv?.acces)) noter(e, "droits", "Droit Entraide modifié", libEntr(o?.acces), libEntr(nv?.acces));
      }
      for (const [k, quoi] of [["staffs", "Staff"], ["poles", "Responsable de pôle"]]) {
        const a = o?.[k] || [], b = nv?.[k] || [];
        for (const x of a.filter(x => !b.includes(x))) noter(e, "droits", quoi + " retiré", x, null);
        for (const x of b.filter(x => !a.includes(x))) noter(e, "droits", quoi + " ajouté", null, x);
      }
      if (!o?.photo && nv?.photo) noter(e, "profil", "Photo ajoutée"); else if (o?.photo && !nv?.photo) noter(e, "profil", "Photo retirée"); else if (o?.photo !== nv?.photo) noter(e, "profil", "Photo modifiée");
      if (!!o?.verifie !== !!nv?.verifie) noter(e, "compte", "Paroissien·ne vérifié·e", o?.verifie ? "Oui" : "Non", nv?.verifie ? "Oui" : "Non");
      if (!!o?.desactive !== !!nv?.desactive) noter(e, "compte", nv?.desactive ? "Compte désactivé" : "Compte réactivé");
    }
  };
  for (const k of ["savePerson", "saveAcces", "desactiverCompte", "verifierParoissien", "savePhoto", "creerMonCompte", "monProfilEnregistrer", "monProfilPhoto", "saveService", "savePole", "deleteService", "deletePole"]) {
    const f = window.__api[k];
    window.__api[k] = async function (...args) {
      const av = etat(), r = await f.apply(this, args);
      if (k === "savePerson") { // changement d'adresse : l'historique suit la personne
        const a = vide(args[0]?.ancien_email)?.toLowerCase(), nv = vide(args[0]?.email)?.toLowerCase();
        if (a && nv && a !== nv) {
          for (const h of S.historique) if (h.email === a) h.email = nv;
          noter(nv, "compte", "E-mail modifié", a, nv);
          const i = av.findIndex(([x]) => x === a); if (i >= 0) av[i][0] = nv;
        }
      }
      comparer(av, etat());
      return r;
    };
  }
};
