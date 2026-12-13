// Couleurs des pôles, reprises d'egliselyoncentre.fr (bandeaux des événements, boutons, fonds et feuille de style du site)
const COLORS = { "Croissance dans la foi": "#009498", "Le dimanche": "#78d8da", "Équipes centrales": "#a4d4f8",
  "Jeunes": "#fa772f", "Prière, écoute et guérison": "#4760ff", "Écosystème": "#0060aa", "Solidarité": "#0e0f17", "Support": "#797881" };
const FALLBACK = ["#414e8a", "#df683d", "#535259", "#ffccbd"];
const api = window.__api || window.makeApi();
// Accueil (onglet maison) : seulement en version de test (faux serveur), pas encore en production
const ACCUEIL = !!window.__avecAccueil; // accueil mis de côté : seulement dans ses tests
let services = [], poles = {}, active = null, terms = [], shown = [];
// Les noms ne font pas partie de la liste publique : ils sont chargés à la demande, au clic
// (toute la liste, e-mails compris, seulement pour les administrateurs)
let contactsOf = {}, respOf = {};
// Administration : lignes brutes (avec leur id) des contacts de services et des responsables de pôles
let contactRows = [], respRows = [];

// Recherche plein texte sans accents ni casse, tous les mots doivent apparaître
const norm = s => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
// Une personne est {prenom, nom} ; nom de famille en capitales, particule initiale (de, d', do…) en minuscules
// La particule doit être un mot séparé (« de Laforcade ») ou un « d' » (« d'Ornano ») : « Delattre » n'en a pas
const PARTICLE = /^(?:(?:de|du|des|do|da)\s+|d['’]\s*)+/i;
const nomAff = n => { const nom = String(n ?? "").trim(), part = (nom.match(PARTICLE) || [""])[0]; return part.toLowerCase() + nom.slice(part.length).toUpperCase(); };
// Seule la civilité « Père » s'affiche (devant le prénom) ; Madame et Monsieur restent invisibles
const prenomAff = p => [p?.civilite === "Père" ? "Père" : "", p?.prenom].filter(Boolean).join(" ").trim();
const fullName = p => typeof p === "string" ? p : [prenomAff(p), nomAff(p?.nom)].filter(Boolean).join(" ").trim();
// Lien d'appel : chiffres seuls, numéro français à 10 chiffres au format international (+33…)
const telHref = t => { let d = String(t).replace(/[^\d+]/g, ""); if (/^0\d{9}$/.test(d)) d = "+33" + d.slice(1); return "tel:" + d; };
const TEL_RE = /^[+0-9 .()\/-]{6,30}$/;
// Champs téléphone (classe tel-masque) : espaces mis pendant la frappe (06 12 34 56 78, cinq groupes de deux chiffres),
// numéro en +33 / 0033 ramené au format 06 ; un numéro étranger (+ suivi d'un autre indicatif) est laissé tel quel.
// En quittant le champ, une erreur s'affiche juste en dessous si le numéro est incomplet.
const telFrancais = v => !/^\s*(\+|00)/.test(v) || /^\s*(\+|00)\s*33/.test(v);
function telMasquer(v) {
  v = String(v || "");
  if (!telFrancais(v)) return v;
  let d = v.replace(/\D/g, "");
  if (/^\s*(\+|00)\s*33/.test(v)) d = "0" + d.replace(/^(00)?33/, "").replace(/^0/, "");
  return d.slice(0, 10).replace(/(\d{2})(?=\d)/g, "$1 ");
}
function telErreur(v) {
  v = String(v || "").trim();
  if (!v) return "";
  if (!telFrancais(v)) return TEL_RE.test(v) ? "" : "Numéro de téléphone invalide.";
  const d = v.replace(/\D/g, "");
  if (d[0] !== "0" || d[1] === "0") return "Un numéro français commence par 01 à 09.";
  const k = 10 - d.length;
  return k > 0 ? "Numéro incomplet : il manque " + k + " chiffre" + (k > 1 ? "s" : "") + "." : "";
}
function telMontrer(el, msg) {
  let err = document.getElementById(el.id + "-err");
  if (!err) {
    err = document.createElement("div");
    err.className = "tel-err"; err.id = el.id + "-err";
    el.after(err);
    el.setAttribute("aria-describedby", err.id);
  }
  err.textContent = msg; err.hidden = !msg;
  el.classList.toggle("bad", !!msg);
  if (msg) el.setAttribute("aria-invalid", "true"); else el.removeAttribute("aria-invalid");
}
document.addEventListener("input", e => {
  const el = e.target;
  if (!el.matches?.("input.tel-masque")) return;
  const prev = el.dataset.tel || "";
  // Retour arrière sur un espace : efface aussi le chiffre qui le précède (sinon l'espace reviendrait aussitôt)
  if (e.inputType === "deleteContentBackward" && el.value.length < prev.length && el.value.replace(/\D/g, "") === prev.replace(/\D/g, "")) {
    let j = (el.selectionStart ?? el.value.length) - 1;
    while (j >= 0 && !/\d/.test(el.value[j])) j--;
    if (j >= 0) { el.value = el.value.slice(0, j) + el.value.slice(j + 1); el.setSelectionRange(j, j); }
  }
  const pos = el.selectionStart ?? el.value.length, chiffres = el.value.slice(0, pos).replace(/\D/g, "").length;
  const indicatif = /^\s*(\+|00)/.test(el.value), v = telMasquer(el.value);
  if (v !== el.value) {
    el.value = v;
    // le curseur reste après le même chiffre (à la fin si +33 vient d'être remplacé par 0)
    let i = v.length, n = 0;
    if (!indicatif) for (i = 0; i < v.length && n < chiffres; i++) if (/\d/.test(v[i])) n++;
    el.setSelectionRange(i, i);
  }
  el.dataset.tel = el.value;
  telMontrer(el, "");
});
// En quittant le champ : pas tout de suite, et pas pour un clic sur un bouton (l'envoi vérifie de lui-même) ; sinon
// l'erreur, en apparaissant, décalerait le bouton pendant le clic, qui tomberait à côté
document.addEventListener("focusout", e => {
  const el = e.target;
  if (!el.matches?.("input.tel-masque") || e.relatedTarget?.closest?.("button")) return;
  const v = el.value;
  setTimeout(() => { if (el.isConnected && el.value === v && document.activeElement !== el) telMontrer(el, telErreur(v)); }, 250);
});
const peopleOf = s => (contactsOf[s._id] ?? []).map(fullName);
const nbContacts = s => Number.isFinite(s.nbContacts) ? s.nbContacts : (contactsOf[s._id] ?? []).length;
const respNames = p => (respOf[p._id] ?? []).map(fullName);
const pending = {};
function loadDoc(col, id, cache) {
  if (cache[id]) return Promise.resolve();
  return pending[col + id] ||= (col === "contacts" ? api.contacts(id) : api.responsables(id))
    .then(rows => { cache[id] = rows; }, err => { delete pending[col + id]; throw err; });
}

// Chaque mot cherché doit être le début d'un mot (« bastien » ne trouve pas « Sébastien »)
const words = s => norm(s).split(/[^a-z0-9]+/).filter(Boolean);
// Recherche par nom de personne : faite par la base dès 2 lettres ; elle renvoie les staffs et pôles concernés
let nameHits = { services: new Set(), poles: new Set() };
const byPerson = s => nameHits.services.has(s._id) || nameHits.poles.has(poles[s.pole]?._id);
const matches = s => byPerson(s) || textMatches(s);
const textMatches = s => {
  const hay = words([s.name, s.pole, s.description, s.pourQui].join(" "));
  return terms.every(t => hay.some(w => w.startsWith(t)));
};

// Civilité : liste déroulante Madame / Monsieur (vide = non renseignée)
const civSelect = (id, value, label) => '<select' + (id ? ' id="' + id + '"' : "") + ' class="civ" aria-label="' + (label || "Civilité") + '"><option value="">' + (id ? "—" : "Civilité") + "</option>" +
  [["Madame", "Mme"], ["Monsieur", "M."], ["Père", "Père"]].map(([c, abr]) => '<option value="' + c + '"' + (c === value ? " selected" : "") + ">" + abr + "</option>").join("") + "</select>";
// « A », « A et B », « A, B et C »
const andList = a => a.length > 1 ? a.slice(0, -1).join(", ") + " et " + a[a.length - 1] : a.join("");
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const color = p => COLORS[p] || FALLBACK[[...p].reduce((a, c) => a + c.charCodeAt(0), 0) % FALLBACK.length];
const byName = (a, b) => a.localeCompare(b, "fr");
// Ordre des pôles : champ "ordre" de la collection poles, puis alphabétique
const rank = p => Number.isFinite(poles[p]?.ordre) ? poles[p].ordre : Infinity;
const byPole = (a, b) => (rank(a) - rank(b)) || byName(a, b);
// Ordre des services dans un pôle : champ "ordre" du service, puis alphabétique
const sRank = s => Number.isFinite(s.ordre) ? s.ordre : Infinity;
const bySvc = (a, b) => byPole(a.pole || "", b.pole || "") || (sRank(a) - sRank(b)) || byName(a.name || "", b.name || "");
const $ = id => document.getElementById(id);
// Champs de recherche : croix pour les vider (absente de Safari sur iPhone), visible dès qu'il y a du texte
for (const input of document.querySelectorAll("input.search")) {
  const wrap = document.createElement("span"), clear = document.createElement("button");
  wrap.className = "search-wrap";
  clear.type = "button"; clear.className = "search-clear"; clear.hidden = true;
  clear.setAttribute("aria-label", "Vider la recherche");
  clear.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
  input.replaceWith(wrap); wrap.append(input, clear);
  const sync = () => { clear.hidden = !input.value; };
  input.addEventListener("input", sync);
  clear.addEventListener("click", () => { input.value = ""; input.dispatchEvent(new Event("input", { bubbles: true })); input.focus(); });
}
const status = msg => { $("count").textContent = msg; };

const MAIL_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>';

const contactNoms = s => peopleOf(s).map(p => "<li>" + esc(p) + "</li>").join("");
const contactList = (s, avecNoms = true) => (avecNoms && contactsOf[s._id] ? contactNoms(s) : '<li class="loading">Chargement…</li>') +
  '<li><button type="button" class="msg">' + MAIL_ICON + "Message" + "</button></li>";
function contact(s, avecNoms = true) {
  if (!nbContacts(s)) return "";
  return '<details class="contact"><summary><span>Qui contacter ?</span></summary><ul>' + contactList(s, avecNoms) + "</ul></details>";
}

// Icône « œil barré » du badge « Masqué »
const EYE_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.7 5.1A10.9 10.9 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-2.2 3.2M6.6 6.6C3.9 8.4 2 12 2 12s3.5 7 10 7a10 10 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/><path d="M2 2l20 20"/></svg>';
// Compte désactivé (cercle barré), réactivation (cercle coché) ; date courte « 14 nov. »
const BAN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/></svg>';
// Badge « Paroissien·ne vérifié·e » (rosette bleue et coche blanche), à côté du prénom ; texte au survol
const VERIFIE = '<span class="verifie" role="img" aria-label="Paroissien·ne vérifié·e" title="Paroissien·ne vérifié·e"><svg viewBox="0 0 24 24" aria-hidden="true">' +
  '<path fill="#0095f6" stroke="#0095f6" stroke-width="1.6" stroke-linejoin="round" d="M12 1.4L13.78 3.07L16.06 2.21L17.06 4.43L19.5 4.5L19.57 6.94L21.79 7.94L20.93 10.22L22.6 12L20.93 13.78L21.79 16.06L19.57 17.06L19.5 19.5L17.06 19.57L16.06 21.79L13.78 20.93L12 22.6L10.22 20.93L7.94 21.79L6.94 19.57L4.5 19.5L4.43 17.06L2.21 16.06L3.07 13.78L1.4 12L3.07 10.22L2.21 7.94L4.43 6.94L4.5 4.5L6.94 4.43L7.94 2.21L10.22 3.07Z"/>' +
  '<path fill="none" stroke="#fff" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" d="M7.6 12.3l3 2.9 5.8-6"/></svg></span>';
const CHECK_ROND = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.6 2.5L16 9.5"/></svg>';
const dateCourte = d => new Date(d).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
// Staffs visibles dans les annuaires (un staff masqué ne figure que dans l'administration)
const shownServices = () => services.filter(s => !s.masque);
let gridHtml = null;
function render() {
  if (location.hash === "#accueil") renderHome(); // nombre de staffs et de pôles, une fois chargés
  const pub = shownServices();
  const names = [...new Set(pub.map(s => s.pole).filter(Boolean))].sort(byPole);
  if (active && !names.includes(active)) active = null;
  const filters = $("filters");
  filters.innerHTML = "";
  const chip = (label, pole, n) => {
    const b = document.createElement("button");
    b.className = "chip";
    if (pole) b.style.setProperty("--c", color(pole));
    b.innerHTML = (pole ? '<span class="dot"></span>' : "") + esc(label) + ' <span class="n">' + n + "</span>";
    b.setAttribute("aria-pressed", String(pole === active));
    b.onclick = () => { active = active === pole ? null : pole; render(); };
    // Préchargement des responsables du pôle dès que le pointeur (ou le focus) arrive sur le filtre
    if (pole) b.onpointerenter = b.onfocus = () => { const p = poles[pole]; if (p && !respOf[p._id]) loadDoc("responsables", p._id, respOf).catch(() => {}); };
    filters.append(b);
  };
  const found = pub.filter(matches);
  filtCur("filters", active);
  chip("Tous", null, found.length);
  names.forEach(p => chip(p, p, found.filter(s => s.pole === p).length));

  const list = found.filter(s => !active || s.pole === active).sort(bySvc);
  const ap = active && poles[active];
  if (ap && !respOf[ap._id]) loadDoc("responsables", ap._id, respOf).then(render, () => {});
  const resp = ap && respNames(ap);
  $("resp").innerHTML = resp && resp.length
    ? '<div class="resp" style="--c:' + color(active) + '"><p><strong>' + (resp.length > 1 ? "Responsables" : "Responsable") + ' du pôle :</strong> ' +
      andList(resp.map(esc)) + '</p><button type="button" class="msg">' + MAIL_ICON + "Message</button></div>" : "";
  status(!pub.length ? "Aucun staff pour l'instant."
    : list.length ? list.length + " staff" + (list.length > 1 ? "s" : "") : "Aucun résultat pour cette recherche.");
  // La recherche par nom répond 150 ms plus tard et redessine la grille : un « Qui contacter ? » ouvert entre-temps
  // reste ouvert (mêmes cartes : laissées telles quelles ; sinon, section rouverte sur la nouvelle carte du staff)
  const ouvert = shown[$("grid").querySelector(".contact[open]")?.closest(".card").dataset.i]?._id;
  shown = list;
  const cartes = avecNoms => list.map((s, i) =>
    '<article class="card" data-i="' + i + '" style="--c:' + color(s.pole || "") + '">' +
      '<span class="tag" title="' + esc(s.pole) + '"><span class="tag-t">' + esc(s.pole) + "</span></span>" +
      "<h2>" + esc(s.name) + "</h2>" +
      (s.description ? '<p class="desc">' + esc(s.description) + "</p>" : "") +
      (s.pourQui ? '<p class="pourqui"><strong>Pour qui ?</strong> ' + esc(s.pourQui) + "</p>" : "") +
      contact(s, avecNoms) +
    "</article>").join("");
  // Comparaison sans les noms des contacts : ceux arrivés depuis dans une section ouverte ne redessinent pas la grille
  // (le bouton « Message » serait remplacé sous le doigt ou le focus)
  const cle = cartes(false);
  if (cle === gridHtml) return;
  gridHtml = cle;
  $("grid").innerHTML = cartes(true);
  const i = ouvert ? list.findIndex(x => x._id === ouvert) : -1;
  if (i >= 0) $("grid").querySelector('.card[data-i="' + i + '"] .contact').open = true;
}

let toastTimer;
// action (facultative) : { label, fn }, un bouton dans le message (« Annuler »), qui reste alors affiché plus longtemps
function toast(msg, action = null) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.toggle("avec-action", !!action);
  if (action) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "toast-action"; b.textContent = action.label;
    b.addEventListener("click", () => { t.classList.remove("show"); action.fn(); });
    t.append(" ", b);
  }
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), action ? 6000 : 3500);
}

// Formulaire de contact : envoyé par la fonction serveur « envoyer-message »
// La fenêtre s'adresse soit aux contacts d'un staff, soit aux responsables d'un pôle
let lastFocus = null, modalTarget = null;
// Pendant qu'une fenêtre est ouverte, le reste de la page est inactif : Tab reste dans la fenêtre
const setPageInert = on => [document.querySelector(".hero"), $("home-view"), $("dir-view"), $("entr-view"), $("admin-view"), document.querySelector(".site-footer")]
  .forEach(el => { if (el) el.inert = on; });
function openModal(t) {
  modalTarget = t;
  $("m-kicker").textContent = t.pole ? (t.people.length > 1 ? "Message aux responsables du pôle" : "Message au responsable du pôle") : "Envoyer un message";
  $("m-title").textContent = t.name || "";
  $("m-people").textContent = andList(t.people);
  $("m-form").reset();
  telMontrer($("m-tel"), "");
  lastFocus = document.activeElement;
  $("modal").hidden = false;
  document.body.classList.add("locked");
  // focus sur le titre, pas sur la civilité : sur téléphone, la liste déroulante s'ouvrirait et masquerait l'écran
  $("m-title").focus();
  setPageInert(true);
}
function closeModal() {
  setPageInert(false);
  $("modal").hidden = true;
  document.body.classList.remove("locked");
  lastFocus?.focus?.();
}
$("grid").addEventListener("click", e => {
  if (!e.target.closest(".msg")) return;
  const s = shown[e.target.closest(".card")?.dataset.i];
  if (s) openModal({ id: s._id, name: s.name, people: peopleOf(s) });
});
$("resp").addEventListener("click", e => {
  const p = e.target.closest(".msg") && poles[active];
  if (p) openModal({ pole: true, id: p._id, name: p.name, people: respNames(p) });
});
// Préchargement des leaders dès que le pointeur, le doigt ou le focus arrive sur une carte : le clic est instantané
const prefetchCard = e => {
  const s = shown[e.target.closest?.(".card")?.dataset.i];
  if (s && nbContacts(s) && !contactsOf[s._id]) loadDoc("contacts", s._id, contactsOf).catch(() => {});
};
$("grid").addEventListener("pointerover", prefetchCard);
$("grid").addEventListener("focusin", prefetchCard);
$("grid").addEventListener("touchstart", prefetchCard, { passive: true });
// Une seule section « Contact » ouverte à la fois, pour éviter les chevauchements
$("grid").addEventListener("toggle", e => {
  if (e.target.open) {
    const s = shown[e.target.closest(".card")?.dataset.i];
    // Noms déjà préchargés (survol) ou en cours de chargement : la liste est remplie dès qu'ils sont là
    const ul = e.target.querySelector("ul");
    // Seule la ligne « Chargement… » est remplacée : le bouton « Message » reste en place (et garde le focus au clavier)
    if (s && ul.querySelector(".loading")) loadDoc("contacts", s._id, contactsOf).then(() => {
      ul.querySelector(".loading")?.insertAdjacentHTML("beforebegin", contactNoms(s));
      ul.querySelector(".loading")?.remove();
    }, () => { const l = e.target.querySelector(".loading"); if (l) l.textContent = "Impossible de charger les contacts."; });
  }
  if (e.target.open) $("grid").querySelectorAll(".contact[open]").forEach(d => { if (d !== e.target) d.open = false; });
}, true);
// À la souris : la section se replie dès que le pointeur quitte la carte (la liste dépliée fait partie de la carte)
$("grid").addEventListener("pointerleave", e => {
  if (e.pointerType !== "mouse" || !e.target.classList?.contains("card")) return;
  const d = e.target.querySelector(".contact[open]");
  if (d) d.open = false;
}, true);
// Au clavier : la section se replie quand le focus passe à un élément hors de la carte (sauf le formulaire de message).
// Focus simplement perdu (sur iPhone, toucher un bouton ne lui donne pas le focus) : on ne replie pas, sinon le bouton
// « Message » disparaîtrait avant d'avoir reçu le toucher.
$("grid").addEventListener("focusout", e => {
  const card = e.target.closest(".card"), to = e.relatedTarget;
  if (!card || !to || card.contains(to) || $("modal").contains(to)) return;
  const d = card.querySelector(".contact[open]");
  if (d) d.open = false;
});
$("m-cancel").addEventListener("click", closeModal);
$("m-form").addEventListener("submit", async e => {
  e.preventDefault();
  const f = e.target, btn = $("m-send"), errTel = telErreur(f.tel.value);
  if (errTel) { telMontrer(f.tel, errTel); f.tel.focus(); return; }
  btn.disabled = true;
  try {
    const r = await api.sendMessage({ [modalTarget.pole ? "pole_id" : "service_id"]: modalTarget.id, civilite: f.civilite.value, prenom: f.prenom.value, nom: f.nom.value,
      email: f.email.value, telephone: f.tel.value, message: f.message.value, site: f.site.value });
    closeModal();
    toast(r?.envoye === false ? "Merci ! Votre message est enregistré, l'équipe le transmettra." : "Merci ! Votre message a bien été envoyé.");
  } catch (err) { toast(err?.message || "L'envoi a échoué. Merci de réessayer plus tard."); }
  finally { btn.disabled = false; }
});


// ---------- Administration ----------
// Connexion par code e-mail ou Google (Supabase Auth), réservée aux personnes qui ont un droit : les contacts (« leaders » par défaut)
// et les fiches hors annuaire, réglés sur la fiche contact
// (consultation de l'annuaire des leaders). Les administrateurs (table « acces ») ont en plus l'administration.
// Un autre compte est déconnecté aussitôt ; la base refuse de toute façon toute lecture au-delà de ces droits.
let profilOuvert = false, profilSeq = 0, profilPrenom = ""; // Mon profil : page affichée, chargement en cours, mon prénom (une fois lu)
// « Annuler » du profil : page du site d'où l'on vient (null : arrivée directe sur #profil), dernière page hors profil
let profilRetour = null, vueAvant = null;
let canBillet = false; // [module billet] onglet « Billetterie » : droit billet_mon_droit (billet.gestionnaires)
// [module billet] Bouton « Tableau de bord » du back-office (cadre de l'onglet Billetterie) : droit « billetteries » seulement
window.tableauDeBordBillet = () => canBilletteries;
let isAdmin = false, canLeaders = false, canEntraide = false, canBilletteries = false, isReferent = false, session = null, adminTab = "services", adminTerms = [], messages = [], acces = [], contactFilter = new Set();
let authStarted = null, authLoaded = false, lastViewAdmin = null;
// Création du compte : adresse vérifiée mais sans fiche (profil à remplir), puis écran de bienvenue (prénom) ;
// otpNouveau : l'adresse saisie n'a pas encore de compte (code de création, et non de connexion)
let compteACreer = false, bienvenue = null, otpNouveau = false;
let creationAffichee = null; // "profil" ou "bienvenue" : écran déjà dessiné (pas redessiné à chaque route())

async function onSession(s) {
  session = s;
  const droit = s ? await api.droit().catch(() => undefined) : null; // undefined : droits illisibles (réseau)
  // Droit Entraide ("voir" ou "moderer"), réglé sur la fiche contact, indépendant du droit sur l'annuaire
  const entraide = s ? await api.droitEntraide().catch(() => null) : null;
  // Adresse vérifiée sans fiche : le compte reste ouvert, le temps de remplir son profil (rien d'autre n'est accessible)
  compteACreer = !!s && droit === null && !entraide && await api.etatCompte().catch(() => null) === "a_creer";
  if (s && droit === null && !entraide && !compteACreer) {
    // Compte désactivé, ou fiche sans aucun droit : pas de connexion
    await api.signOut().catch(() => {});
    $("login-error").textContent = "Le compte " + (s.user?.email || "") + " n'a pas accès à l'annuaire.";
    $("login-error").hidden = false;
    s = null;
  }
  session = s;
  // Prénom du bouton du compte : celui de ma fiche (fiche d'accès, staff ou pôle), même sans accès à la liste des contacts
  if (s && !profilPrenom) profilPrenom = (await api.entraideMaFiche().catch(() => null))?.prenom || "";
  isAdmin = droit === "admin"; canLeaders = !!droit; canEntraide = !!s && !!entraide; isReferent = !!s && entraide === "moderer";
  canBilletteries = !!s && !!await api.droitBilletteries().catch(() => false);
  canBillet = !!s && !!await api.droitBillet().catch(() => null); // [module billet]
  let apres = null;
  try { apres = s && sessionStorage.getItem("apres-connexion"); if (apres) sessionStorage.removeItem("apres-connexion"); } catch { /* stockage indisponible */ }
  if (apres && location.hash === "#admin") history.replaceState(null, "", apres);
  // Accès à l'entraide seulement, connecté depuis « Connexion » : direction l'entraide (la modération pour un modérateur)
  if (canEntraide && !canLeaders && /^#(admin|leaders)/.test(location.hash)) history.replaceState(null, "", isReferent ? "#entraide/moderation" : "#entraide");
  if (canLeaders) await Promise.all([loadAdmin(), isAdmin && api.messages().then(m => { messages = m; }, () => {}), isAdmin && loadAcces()]);
  route();
}
// Photos des leaders, par e-mail en minuscules (affichées en noir et blanc)
let photoOf = {};
const photoFor = p => (p?.email && photoOf[p.email.toLowerCase()]) || "";
async function loadAdmin() {
  const [{ contacts, responsables }, photos] = await Promise.all([api.loadAdmin(), api.photos().catch(() => [])]);
  photoOf = Object.fromEntries((photos || []).map(x => [String(x.email).toLowerCase(), x.data]));
  const group = (rows, key) => rows.reduce((m, r) => ((m[r[key]] ||= []).push({ civilite: r.civilite || "", prenom: r.prenom, nom: r.nom, email: r.email || "", telephone: r.telephone || "" }), m), {});
  contactsOf = group(contacts, "service_id");
  respOf = group(responsables, "pole_id");
  contactRows = contacts; respRows = responsables;
}
// Comptes désactivés (e-mail → date) : connexion impossible, droits gardés ; paroissiens vérifiés (e-mails)
let desactives = new Map(), verifies = new Set();
const loadAcces = () => Promise.all([
  api.acces().then(a => { acces = a; }, () => {}),
  (api.comptesDesactives ? api.comptesDesactives() : Promise.resolve([])).then(l => { desactives = new Map(l.map(d => [d.email, d.desactive_le])); }, () => {}),
  api.paroissiensVerifies().then(l => { verifies = new Set(l.map(v => v.email)); }, () => {}),
]);
// Après un enregistrement : annuaire et données d'administration rechargés en parallèle
async function refresh() {
  await Promise.all([loadPublic(), canLeaders && loadAdmin(), isAdmin && loadAcces()]);
  render();
  renderAdmin();
  renderServ();
}
// Vues : annuaire des propositions (public), annuaire des leaders (droit « leaders » ou « admin » : sinon écran de connexion)
// et administration
// Chaque onglet a son adresse, pour qu'un rechargement rouvre le même onglet
const HASH_OF = { services: "#admin", poles: "#admin/poles", contacts: "#admin/contacts", messages: "#admin/messages", enoria: "#admin/enoria" };
const TAB_OF = { staffs: "services", poles: "poles", contacts: "contacts", messages: "messages", enoria: "enoria" };
const ADMIN_ONGLETS = ["services", "poles", "contacts", "enoria", "messages"];
function route() {
  // Ancienne adresse de la page (« serviteurs ») : redirigée
  if (location.hash === "#serviteurs") history.replaceState(null, "", "#leaders");
  // Billetteries : ancien onglet de l'Administration, devenu une page à part
  if (location.hash === "#admin/billetteries") history.replaceState(null, "", "#billetteries");
  if (!ACCUEIL) { $("sw-home").hidden = true; if (location.hash === "#accueil") history.replaceState(null, "", "#"); }
  const h = location.hash, serv = h === "#leaders", showServ = serv && canLeaders;
  // Entraide, réservée au droit « voir » (#entraide, #entraide/mes-demandes) et « modérer » (#entraide/moderation) :
  // sinon connexion ou refus
  const entrMod = h === "#entraide/moderation", entrHash = h === "#entraide" || h === "#entraide/mes-demandes" || entrMod;
  const entr = (entrHash && !entrMod && canEntraide) || (entrMod && isReferent);
  // Billetteries (#billetteries) : droit « billetteries », indépendant des autres ; sinon connexion ou refus
  const bilHash = h === "#billetteries", bil = bilHash && canBilletteries;
  const billetHash = h === "#billet" || h.startsWith("#billet/"), billet = billetHash && canBillet; // [module billet] gestion de la billetterie de la paroisse
  // Administration : « #admin » (staffs), « #admin/poles », « #admin/contacts », « #admin/messages », « #admin/enoria »
  const adminHash = h === "#admin" || h.startsWith("#admin/");
  if (adminHash) { const t = TAB_OF[h.slice(7)] || "services"; if (t !== adminTab) showTab(t); }
  // Mon profil (#profil) : toute personne connectée ; sinon connexion
  const profilHash = h === "#profil", profil = profilHash && !!session;
  const admin = adminHash || (serv && !canLeaders) || (entrHash && !entr) || (bilHash && !bil) || (billetHash && !billet) || (profilHash && !session); // [module billet]
  const home = h === "#accueil";
  $("home-view").hidden = !home;
  $("dir-view").hidden = admin || serv || entr || bil || billet || home || profil; // [module billet]
  $("billet-view").hidden = !billet; // [module billet]
  $("profil-view").hidden = !profil;
  $("entr-view").hidden = !entr;
  $("serv-view").hidden = !showServ;
  $("bil-view").hidden = !bil;
  $("admin-view").hidden = !admin;
  $("h1").textContent = otpNouveau && !session && $("otp-email-form").hidden ? "Créer un compte" : home ? "Bienvenue" : profil ? "Mon profil" : entrHash ? "Entraide" : serv ? "Annuaire des leaders" : bilHash || billetHash ? "Billetterie" : admin ? (session ? "Administration" : "Connexion") : "Annuaire des propositions"; // [module billet]
  // En haut à droite : « Connexion », ou le prénom de la personne connectée (menu avec « Se déconnecter »)
  const label = session ? firstName() : "Connexion";
  $("admin-label").textContent = label;
  $("admin-link").classList.toggle("signed-in", !!session);
  $("admin-link").setAttribute("aria-label", session ? "Compte de " + label : label);
  if (session) $("admin-link").setAttribute("aria-expanded", String(!$("acct-menu").hidden)); else { $("admin-link").removeAttribute("aria-expanded"); $("acct-menu").hidden = true; }
  // Onglets : Propositions et Entraide pour tous, pour inciter à créer un compte (un visiteur non connecté qui ouvre
  // l'Entraide arrive sur l'écran de connexion) ; Leaders seulement pour une personne connectée qui en a le droit ;
  // Administration seulement pour un administrateur connecté ; barre masquée s'il ne reste qu'un onglet (l'écran de
  // connexion a alors son lien « Retour à l'annuaire »)
  $("sw-serv").hidden = !canLeaders;
  $("sw-billet").hidden = !canBillet; // [module billet]
  $("sw-admin").hidden = !isAdmin;
  for (const k of ["sw-home", "sw-prop", "sw-serv", "sw-entr", "sw-billet", "sw-admin"]) $(k).removeAttribute("aria-current"); // [module billet]
  $("sw-entr").hidden = !!session && !canEntraide;
  $("switch").hidden = $("switch").querySelectorAll("a:not([hidden])").length < 2;
  const cur = profilHash ? null : home ? "sw-home" : entrHash ? "sw-entr" : serv ? "sw-serv" : (bilHash || billetHash) ? (canBillet ? "sw-billet" : null) : adminHash ? (isAdmin ? "sw-admin" : null) : "sw-prop"; // [module billet]
  if (cur) $(cur).setAttribute("aria-current", "page");
  $("login-title").textContent = otpNouveau && $("otp-email-form").hidden ? "Créer un compte" : "Connexion ou création d'un compte";
  if (admin || serv || bilHash || billetHash) ensureAuth(); // [module billet]
  // Mon profil : rechargé à chaque arrivée sur la page
  if (profil && !profilOuvert) { profilRetour = vueAvant; chargerProfil(); }
  profilOuvert = profil;
  if (!profilHash) vueAvant = h;
  $("admin-login").hidden = !admin || !!session || !authLoaded;
  $("login-dehors").hidden = $("admin-login").hidden || !$("switch").hidden;
  // Onglet Entraide sans être connecté : une accroche au-dessus de la connexion (pas pendant la saisie du code)
  $("entr-accroche").hidden = $("admin-login").hidden || !entrHash || $("otp-email-form").hidden;
  $("admin-denied").hidden = !admin || !session || (serv ? canLeaders : entrHash ? entr : bilHash ? bil : billetHash ? billet : isAdmin); // [module billet]
  $("denied-what").textContent = serv ? "n'a pas accès à l'annuaire des leaders." : entrMod ? "n'est pas modérateur de l'entraide." : entrHash ? "n'a pas accès à l'entraide." : bilHash ? "n'a pas accès aux billetteries." : billetHash ? "ne gère pas la billetterie de la paroisse." : "n'est pas administrateur de l'annuaire."; // [module billet]
  if (session) $("login-error").hidden = $("login-ok").hidden = true;
  $("admin-body").hidden = !adminHash || !isAdmin;
  const email = session?.user?.email || "";
  $("denied-email").textContent = email;
  // Titres de la page : couleur de son affiche sur l'accueil (le bandeau du haut reste bleu)
  const page = home ? null : entrMod ? "mod" : entrHash ? "entr" : serv ? "lead" : bilHash || billetHash ? "billet" : adminHash ? "admin" : admin ? null : "prop"; // [module billet]
  document.body.style.setProperty("--page", page ? PAGES[page].c2 : "");
  if (home) renderHome();
  if (admin) renderAdmin();
  if (showServ) renderServ();
  if (bil && typeof renderBilletteries === "function") renderBilletteries(); // billetteries.js, chargé après
  if (billet && typeof billetOnglet === "function") billetOnglet(); // [module billet] billet/onglet.js : back-office dans un cadre
  // Retour en haut seulement en changeant de vue (pas quand la connexion se termine en arrière-plan)
  if (typeof onEntraideRoute === "function") onEntraideRoute(); // entraide.js : liste ou modération
  const view = home ? "home" : entrMod && isReferent ? "entr-mod" : entr ? "entr" : showServ ? "serv" : bil ? "bil" : billet ? "billet" : admin ? "admin" : "dir"; // [module billet]
  if (view !== lastViewAdmin) window.scrollTo(0, 0);
  lastViewAdmin = view;
  // Création du compte : seul écran accessible tant que le profil n'est pas rempli, puis la bienvenue
  const creation = !!session && (compteACreer || !!bienvenue);
  $("creation-view").hidden = !creation;
  if (creation) {
    for (const v of document.querySelectorAll(".view")) if (v.id !== "creation-view") v.hidden = true;
    $("switch").hidden = true;
    $("h1").textContent = bienvenue ? "Bienvenue" : "Mon profil";
    document.body.style.setProperty("--page", ""); // titres en bleu, quelle que soit la page demandée
    afficherCreation();
  } else creationAffichee = null;
}
// Quitter l'écran de connexion sans se connecter : la prochaine connexion n'est plus celle du bouton du haut
window.addEventListener("hashchange", () => { if (location.hash !== "#admin") try { sessionStorage.removeItem("apres-connexion"); } catch { /* stockage indisponible */ } });
window.addEventListener("hashchange", route);

// --- Accueil : une affiche par page accessible, dans l'ordre des onglets (couleurs reprises par les titres de la page)
const ICO = {
  prop: '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"/>',
  entr: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"/>',
  lead: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14.2a5 5 0 0 1 5.5 4.8"/>',
  mod: '<path d="M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
  bil: '<path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/><path d="M13 5v2"/><path d="M13 17v2"/><path d="M13 11v2"/>',
  admin: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 9 19.4a1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
};
const ico = k => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICO[k] + "</svg>";
// c1 : fond de l'affiche ; c2 : bandeau du titre, cadre de la porte et titres de la page
const PAGES = {
  prop: { href: "#", titre: "Propositions", sous: "Trouver sa place", nom: "Annuaire des propositions", c1: "#33b5a4", c2: "#0d6b62" },
  entr: { href: "#entraide", titre: "Entraide", sous: "Demander, aider", nom: "Entraide entre paroissiens", c1: "#ff7a6b", c2: "#b2332a" },
  lead: { href: "#leaders", titre: "Leaders", sous: "Qui fait quoi", nom: "Annuaire des leaders", c1: "#9b7bea", c2: "#4b2a9c" },
  mod: { href: "#entraide/moderation", titre: "Modération", sous: "Relire, publier", nom: "Modération de l'entraide", c1: "#ffb347", c2: "#a65b00" },
  bil: { href: "#billetteries", titre: "Billetteries", sous: "Conférences", nom: "Billetteries", c1: "#ef6fa6", c2: "#a01d5c" },
  billet: { href: "#billet", titre: "Billetterie", sous: "Événements", nom: "Billetterie de la paroisse", c1: "#f2a600", c2: "#8a5a00" }, // [module billet]
  admin: { href: "#admin", titre: "Admin", sous: "Réglages", nom: "Administration", c1: "#4aa3ff", c2: "#004a8f" },
};
// Porte en ogive (proportions des affiches de l'Église : 1,24 fois plus haute que large)
// pointe légèrement arrondie, comme sur les affiches (raccord sans cassure avec les deux courbes)
const OGIVE = "M0 124V45C0 25 28 6.6 44.5 1.65Q50 0 55.5 1.65C72 6.6 100 25 100 45V124Z";
function afficheHtml(k, infos, pastille) {
  const p = PAGES[k];
  return '<a class="aff" href="' + p.href + '" style="--c1:' + p.c1 + ";--c2:" + p.c2 + '"><div class="aff-visuel" aria-hidden="true">' +
    '<div class="aff-label"><span class="aff-rond">' + ico(k) + "</span><strong>" + esc(p.titre) + "</strong><span>" + esc(p.sous) + "</span></div>" +
    '<div class="aff-arche"><svg viewBox="0 0 100 124"><defs><radialGradient id="aff-g-' + k + '" cx="50%" cy="62%" r="70%"><stop offset="0" stop-color="#fff" stop-opacity=".55"/>' +
    '<stop offset=".4" stop-color="' + p.c1 + '"/><stop offset="1" style="stop-color:color-mix(in srgb, ' + p.c1 + " 70%, " + p.c2 + ')"/></radialGradient></defs>' +
    '<path d="' + OGIVE + '" fill="' + p.c2 + '"/><path d="' + OGIVE + '" fill="url(#aff-g-' + k + ')" transform="translate(3.7 4.6) scale(.926)"/></svg><span>' + ico(k) + "</span></div>" +
    (pastille ? '<span class="aff-pastille' + (pastille.n ? " aff-nombre" : "") + '">' + (pastille.n ? esc(pastille.n > 99 ? "99+" : String(pastille.n)) : "") + "</span>" : "") + "</div>" +
    '<div class="aff-bas"><h2>' + esc(p.nom) + (pastille ? '<span class="entr-cache"> (' + esc(pastille.texte) + ")</span>" : "") + '</h2><div class="aff-infos">' +
    infos.map(t => "<span>" + esc(t) + "</span>").join("") + "</div></div></a>";
}
function renderHome() {
  const n = (k, un, plus) => k + " " + (k > 1 ? plus : un);
  // pastille rouge (texte lu par les lecteurs d'écran) : comme celle de l'onglet de l'entraide
  // (avec le nombre de demandes à valider pour la modération)
  const pastille = h => {
    const p = typeof ENTR_PASTILLES !== "undefined" && ENTR_PASTILLES[h];
    if (!p?.on) return null;
    return p.n ? { n: p.n, texte: n(p.n, "demande à valider", "demandes à valider") } : { texte: p.cache.trim().replace(/^\(|\)$/g, "") };
  };
  $("home-grid").innerHTML = [
    afficheHtml("prop", ["Il existe forcément une proposition faite pour vous !"]),
    // Entraide : proposée aussi sans connexion (elle mène à la connexion), pas à une personne connectée sans ce droit
    !session || canEntraide ? afficheHtml("entr", [canEntraide ? "Demander ou proposer son aide" : "Connexion requise"], pastille("#entraide") || pastille("#entraide/mes-demandes")) : "",
    canLeaders ? afficheHtml("lead", ["Réservé aux leaders"]) : "",
    isReferent ? afficheHtml("mod", ["Réservé aux modérateurs"], pastille("#entraide/moderation")) : "",
    canBilletteries ? afficheHtml("bil", ["Conférences Lyon Centre"]) : "",
    isAdmin ? afficheHtml("admin", ["Staffs, pôles, contacts, droits"]) : "",
  ].join("");
}
$("year").textContent = new Date().getFullYear();
// Retour à l'annuaire des propositions (adresse sans « # »)
const goHome = () => { history.pushState("", "", location.pathname + location.search); route(); };
$("sw-prop").addEventListener("click", e => { e.preventDefault(); goHome(); });
// Prénom de la personne connectée : celui de sa fiche de contact (même e-mail), sinon celui du compte Google
const capitalize = s => s.toLocaleLowerCase("fr").replace(/(^|[\s'-])(\p{L})/gu, (_m, a, b) => a + b.toLocaleUpperCase("fr"));
function firstName() {
  const u = session?.user, email = String(u?.email || "").toLowerCase(), m = u?.user_metadata || {};
  const n = profilPrenom || (email && fiches().find(x => x.email && x.email.toLowerCase() === email)?.prenom) || m.given_name ||
    String(m.full_name || m.name || "").trim().split(/\s+/)[0];
  if (n) return capitalize(n);
  const l = email.split("@")[0].split(/[._-]/)[0];
  return l ? capitalize(l) : "Mon compte";
}
const closeAcct = () => { $("acct-menu").hidden = true; if (session) $("admin-link").setAttribute("aria-expanded", "false"); };
$("admin-link").addEventListener("click", () => {
  if (!session) {
    // Connexion lancée depuis ce bouton : arrivée sur l'accueil (retenu dans l'onglet, la connexion Google recharge la page)
    if (ACCUEIL) try { sessionStorage.setItem("apres-connexion", "#accueil"); } catch { /* stockage indisponible */ }
    location.hash = "admin"; return route();
  }
  $("acct-menu").hidden = !$("acct-menu").hidden;
  $("admin-link").setAttribute("aria-expanded", String(!$("acct-menu").hidden));
  $("acct-nom").textContent = firstName();
  $("acct-mail").textContent = session.user.email || "";
  if (!$("acct-menu").hidden) $("acct-profil").focus();
});
document.addEventListener("click", e => { if (!$("acct-menu").hidden && !e.target.closest(".acct")) closeAcct(); });
document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("acct-menu").hidden) { closeAcct(); $("admin-link").focus(); } });
$("acct-profil").addEventListener("click", () => { closeAcct(); if (location.hash === "#profil") { profilOuvert = false; route(); } });
$("logout").onclick = $("logout-2").onclick = async () => { closeAcct(); resetOtp(); await api.signOut(); profilPrenom = ""; compteACreer = false; bienvenue = null; isAdmin = canLeaders = canEntraide = canBilletteries = canBillet = isReferent = false; session = null; acces = []; messages = []; contactsOf = {}; respOf = {}; contactRows = []; respRows = []; route(); render(); }; // [module billet]

const poleNames = () => Object.keys(poles).sort(byPole);
const isPoleTab = () => adminTab === "poles";
function showTab(t) {
  adminTab = t;
  $("sw-admin").setAttribute("href", HASH_OF[t]); // retour sur le même onglet depuis Propositions ou Leaders
  for (const k of ADMIN_ONGLETS) $("tab-" + k).setAttribute("aria-selected", String(t === k));
  $("admin-nav-sel").value = t;
  $("add-btn").hidden = t === "messages" || t === "enoria";
  $("admin-tools").hidden = t === "enoria";
  $("admin-list").classList.toggle("en-vue", t === "enoria");
  $("add-btn").textContent = { services: "Ajouter un staff", poles: "Ajouter un pôle", contacts: "Ajouter un contact" }[t] || "";
}
function setTab(t) {
  showTab(t);
  if (location.hash !== HASH_OF[t]) history.replaceState(null, "", HASH_OF[t]);
  renderAdmin();
}
$("tab-services").onclick = () => setTab("services");
$("tab-poles").onclick = () => setTab("poles");
$("tab-contacts").onclick = () => setTab("contacts");
$("tab-messages").onclick = async () => { messages = await api.messages().catch(() => messages); setTab("messages"); };
$("tab-enoria").onclick = () => setTab("enoria");
// Téléphone : les onglets deviennent une liste déroulante (mêmes libellés, compteurs compris)
function adminNavSel() {
  const sel = $("admin-nav-sel");
  sel.innerHTML = ADMIN_ONGLETS.map(k => '<option value="' + k + '">' + esc($("tab-" + k).textContent) + "</option>").join("");
  sel.value = adminTab;
}
$("admin-nav-sel").addEventListener("change", e => $("tab-" + e.target.value).click());
$("aq").addEventListener("input", e => { adminTerms = norm(e.target.value).split(/\s+/).filter(Boolean); renderAdmin(); });
const adminMatch = text => { const w = words(text); return adminTerms.every(t => w.some(x => x.startsWith(t))); };

const GRIP = '<svg viewBox="0 0 14 20" fill="currentColor" aria-hidden="true"><circle cx="4" cy="4" r="1.6"/><circle cx="10" cy="4" r="1.6"/><circle cx="4" cy="10" r="1.6"/><circle cx="10" cy="10" r="1.6"/><circle cx="4" cy="16" r="1.6"/><circle cx="10" cy="16" r="1.6"/></svg>';
let drag = null, renderPending = false;

// Contacts : filtres par droit [clé, libellé, couleur de la pastille, test]
const CONTACT_FILTERS = [
  ["admin", "Administrateurs", "#1d2733", p => p.droit === "admin"],
  ["leaders", "Leaders", "#0a66c2", p => p.droit === "leaders"],
  ["aucun", "Paroissiens", "#9aa5b1", p => p.droit !== "admin" && p.droit !== "leaders"],
  ["entr-voir", "Voir l'entraide", "#e08a1e", p => p.entraide !== "aucun"],
  ["entr-mod", "Modérer l'entraide", "#9a4b00", p => p.entraide === "moderer"],
  ["desactives", "Comptes désactivés", "#c62828", p => !!p.desactive_le],
  ["verifies", "Vérifiés", "#0095f6", p => p.verifie],
];
function renderAdmin() {
  if ($("admin-body").hidden) return;
  $("admin-filters").hidden = true;
  if (adminTab !== "contacts") ddOpen($("admin-filters"), false);
  if (drag) { renderPending = true; return; }
  $("tab-services").querySelector(".tab-lbl").textContent = "Staffs (" + services.length + ")"; // l'icône reste
  $("tab-poles").querySelector(".tab-lbl").textContent = "Pôles (" + Object.keys(poles).length + ")"; // l'icône reste
  $("tab-contacts").querySelector(".tab-lbl").textContent = "Contacts (" + fiches().length + ")"; // l'icône reste
  adminNavSel();
  if (adminTab === "enoria") { if (typeof renderEnoria === "function") renderEnoria(); return; } // enoria.js, chargé après
  if (adminTab === "contacts") {
    const all = fiches();
    // Filtres par droit (choix multiple) : un contact s'affiche s'il correspond à l'un des droits cochés
    const kinds = CONTACT_FILTERS.filter(([k, , , test]) => all.some(test));
    for (const k of contactFilter) if (!kinds.some(([x]) => x === k)) contactFilter.delete(k);
    const tests = kinds.filter(([k]) => contactFilter.has(k)).map(([, , , test]) => test);
    const list = all.filter(p => (!tests.length || tests.some(t => t(p))) &&
      adminMatch([p.prenom, p.nom, p.email, p.telephone, ...personRoles(p)].join(" ")));
    // Un seul badge de droit par contact : Administrateur, Leader ou Paroissien (droit « aucun » sur l'annuaire)
    const badge = p => p.droit === "admin" ? ' <span class="badge admin">Administrateur</span>' : p.droit === "leaders" ? ' <span class="badge lead">Leader</span>' : ' <span class="badge none">Paroissien</span>';
    const row = p => {
      const roles = p.hors ? ["Ni staff ni pôle"] : personRoles(p);
      return '<div class="row' + (p.desactive_le ? " is-off" : "") + '" data-id="' + esc(p.key) + '"><span></span><div><div class="title"><span class="nm">' + esc(nomPrenom(p) || p.email) + (p.verifie ? VERIFIE : "") + "</span>" +
        (p.desactive_le ? ' <span class="badge off">' + BAN + "Désactivé</span>" : "") + badge(p) + "</div>" +
        '<div class="meta"><span>' + (p.email ? esc(p.email) : "Pas d'e-mail") + "</span>" + (p.telephone ? "<span>" + esc(p.telephone) + "</span>" : "") + '<span class="ell" title="' + esc(roles.join(", ")) + '">' + esc(roles.join(", ")) + "</span></div></div>" +
        '<div class="ops"><button type="button" class="btn btn-ghost btn-sm" data-act="edit">Modifier</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-act="del">Supprimer</button></div></div>';
    };
    servCur("cfilters", kinds.filter(([k]) => contactFilter.has(k)).map(([, label]) => label));
    $("cfilters").innerHTML = ddList(kinds.map(([k, label, c, test]) => [k, label, c, all.filter(test).length]), contactFilter);
    $("admin-filters").hidden = false;
    const dans = list.filter(p => !p.hors), hors = list.filter(p => p.hors);
    $("admin-list").innerHTML = (list.length ? '<div class="group">' + dans.map(row).join("") +
      (hors.length ? '<div class="group-head">Hors annuaire · accès sans être contact</div>' + hors.map(row).join("") : "") + "</div>" : '<div class="empty">Aucun contact.</div>');
    $("admin-list").classList.add("no-drag");
    return;
  }
  if (adminTab === "messages") {
    const fmt = d => new Date(d).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
    $("admin-list").innerHTML = messages.filter(m => adminMatch([m.prenom, m.nom, m.email, m.message, m.services?.name, m.poles?.name].join(" "))).map(m =>
      '<div class="msg-row"><div class="meta"><strong>' + esc([m.civilite, m.prenom, m.nom].filter(Boolean).join(" ")) + "</strong><span>" + esc(m.email) + "</span>" +
      (m.telephone ? "<span>" + esc(m.telephone) + "</span>" : "") + "<span>" + esc(m.services?.name || (m.poles ? "Responsables du pôle " + m.poles.name : m.pole_id ? "Pôle supprimé" : "Staff supprimé")) + "</span><span>" + fmt(m.created_at) + "</span>" +
      (m.envoye ? '<span class="badge ok">Envoyé</span>' : '<span class="badge ko">Non envoyé</span>') + "</div>" +
      (!m.envoye && m.erreur ? '<p class="msg-error">' + esc(m.erreur) + "</p>" : "") + "<p>" + esc(m.message) + "</p></div>"
    ).join("") || '<div class="empty">Aucun message.</div>';
    $("admin-list").classList.add("no-drag");
    return;
  }
  const ops = '<div class="ops"><button type="button" class="btn btn-ghost btn-sm" data-act="edit">Modifier</button>' +
    '<button type="button" class="btn btn-ghost btn-sm" data-act="del">Supprimer</button></div>';
  const handle = '<button type="button" class="handle" aria-label="Déplacer">' + GRIP + "</button>";
  let html;
  if (isPoleTab()) {
    const rows = poleNames().map(n => poles[n]).filter(p => adminMatch([p.name, ...respNames(p)].join(" ")))
      .map(p => {
        const n = services.filter(s => s.pole === p.name).length, r = respNames(p);
        return '<div class="row" data-id="' + esc(p._id) + '">' + handle + '<div><div class="title">' + esc(p.name) + "</div>" +
          '<div class="meta"><span>' + n + " staff" + (n > 1 ? "s" : "") + "</span>" + (r.length ? '<span class="ell" title="' + esc("Responsables : " + r.join(", ")) + '">Responsables : ' + r.map(esc).join(", ") + "</span>" : "") + "</div></div>" + ops + "</div>";
      });
    html = rows.length ? '<div class="group" data-kind="poles">' + rows.join("") + "</div>" : "";
  } else {
    const sorted = services.slice().sort(bySvc).filter(s => adminMatch([s.name, s.pole, s.description, ...peopleOf(s)].join(" ")));
    const groups = [...new Set(sorted.map(s => s.pole || ""))];
    html = groups.map(g => '<div class="group-head">' + esc(g || "Sans pôle") + '</div><div class="group" data-kind="services">' +
      sorted.filter(s => (s.pole || "") === g).map(s => {
        const n = peopleOf(s).length;
        return '<div class="row" data-id="' + esc(s._id) + '">' + handle + '<div><div class="title">' + esc(s.name) + (s.masque ? ' <span class="badge none masked">' + EYE_OFF + "Masqué</span>" : "") + "</div>" +
          '<div class="meta"><span>' + n + " contact" + (n > 1 ? "s" : "") + "</span>" + (s.description ? '<span class="ell" title="' + esc(s.description) + '">' + esc(s.description) + "</span>" : "") + "</div></div>" + ops + "</div>";
      }).join("") + "</div>").join("");
  }
  $("admin-list").innerHTML = html || '<div class="empty">Aucun élément.</div>';
  $("admin-list").classList.toggle("no-drag", adminTerms.length > 0);
}

// --- Réordonner à la souris (ou au doigt) avec la poignée ---
// La ligne saisie suit le pointeur (légèrement soulevée, avec une ombre) ; les autres glissent pour lui faire place.
const sleep = ms => new Promise(r => setTimeout(r, ms));
function placeDragged() {
  const { row, group, grab, y } = drag;
  const target = y - group.getBoundingClientRect().top - grab;
  row.style.transform = "translateY(" + (target - row.offsetTop) + "px) scale(1.015)";
}
function moveDragged() {
  const { row, group, grab, y } = drag;
  const center = y - group.getBoundingClientRect().top - grab + row.offsetHeight / 2;
  const others = [...group.children].filter(r => r !== row);
  const next = others.find(r => r.offsetTop + r.offsetHeight / 2 > center) || null;
  if (row.nextElementSibling !== next || (next === null && group.lastElementChild !== row)) {
    const before = new Map(others.map(r => [r, r.offsetTop]));
    group.insertBefore(row, next);
    for (const r of others) {
      const d = before.get(r) - r.offsetTop;
      if (!d) continue;
      r.style.transition = "none";
      r.style.transform = "translateY(" + d + "px)";
      r.offsetHeight; // applique la position de départ avant d'animer
      r.style.transition = "transform .18s ease";
      r.style.transform = "";
    }
  }
  placeDragged();
}
function autoScroll() {
  if (!drag) return;
  const y = drag.y, step = y < 70 ? -10 : y > innerHeight - 70 ? 10 : 0;
  if (step) { window.scrollBy(0, step); moveDragged(); }
  drag.raf = requestAnimationFrame(autoScroll);
}
$("admin-list").addEventListener("pointerdown", e => {
  const hd = e.target.closest(".handle");
  if (!hd || adminTerms.length || e.button > 0) return;
  e.preventDefault();
  const row = hd.closest(".row"), group = row.parentElement;
  drag = { row, group, start: [...group.children].map(r => r.dataset.id), grab: e.clientY - row.getBoundingClientRect().top, y: e.clientY };
  $("admin-list").classList.add("drag-on");
  row.classList.add("dragging");
  document.body.classList.add("is-dragging");
  placeDragged();
  drag.raf = requestAnimationFrame(autoScroll);
});
document.addEventListener("pointermove", e => {
  if (!drag || drag.ending) return;
  drag.y = e.clientY;
  moveDragged();
});
async function endDrag() {
  if (!drag || drag.ending) return;
  const { row, group, start, raf } = drag;
  cancelAnimationFrame(raf);
  drag.ending = true;
  document.body.classList.remove("is-dragging");
  // Dépose : la ligne rejoint sa place, puis l'ombre s'efface
  row.classList.add("dropping");
  row.style.transform = "";
  await sleep(180);
  row.classList.remove("dragging");
  await sleep(180);
  row.classList.remove("dropping");
  $("admin-list").classList.remove("drag-on");
  [...group.children].forEach(r => { r.style.transition = ""; r.style.transform = ""; });
  const ids = [...group.children].map(r => r.dataset.id);
  const kind = group.dataset.kind;
  drag = null;
  if (ids.join() !== start.join()) {
    // Numéros d'ordre de 10 en 10, en n'écrivant que ceux qui changent
    const items = kind === "poles" ? Object.values(poles) : services;
    const changed = ids.map((id, i) => ({ id, ordre: (i + 1) * 10 })).filter(r => items.find(x => x._id === r.id)?.ordre !== r.ordre);
    try {
      await api.reorder(kind, changed);
      for (const r of changed) { const it = items.find(x => x._id === r.id); if (it) it.ordre = r.ordre; }
      render();
      toast("Ordre enregistré.");
    } catch (err) { toast("Enregistrement impossible : " + (err?.message || "erreur inconnue")); }
  }
  renderPending = false;
  renderAdmin();
}
document.addEventListener("pointerup", endDrag);
document.addEventListener("pointercancel", endDrag);

$("admin-list").addEventListener("click", e => {
  const b = e.target.closest("[data-act]"); if (!b) return;
  const id = b.closest(".row").dataset.id;
  if (adminTab === "contacts") {
    const p = fiches().find(x => x.key === id); if (!p) return;
    return b.dataset.act === "edit" ? editPerson(p) : deletePerson(p);
  }
  const item = isPoleTab() ? Object.values(poles).find(p => p._id === id) : services.find(s => s._id === id);
  if (!item) return;
  if (b.dataset.act === "edit") (isPoleTab() ? editPole : editService)(item);
  else (isPoleTab() ? deletePole : deleteService)(item);
});
$("add-btn").onclick = () => adminTab === "contacts" ? editPerson(null) : isPoleTab() ? editPole(null) : editService(null);

// --- Éditeur (fenêtre) ---
// left : contenu facultatif placé à gauche des boutons (ex. case « Masquer ce staff »)
function openEditor(kicker, title, html, onSave, saveLabel = "Enregistrer", danger = false, left = "") {
  // Fiche d'une personne existante (avec e-mail) : onglets Contact / Historique ; sinon le formulaire seul
  histoEmail = prochainHisto; prochainHisto = null; histoSeq++;
  $("ed-onglets").hidden = !histoEmail; $("ed-histo").hidden = true; $("ed-histo").innerHTML = ""; $("ed-form").hidden = false;
  edOnglet("contact", false);
  $("ed-kicker").textContent = kicker;
  $("ed-title").textContent = title;
  const f = $("ed-form");
  f.innerHTML = html + '<div class="actions">' + (left ? '<div class="actions-left">' + left + "</div>" : "") + '<button type="button" class="btn btn-ghost" data-close>Annuler</button>' +
    '<button type="submit" class="btn ' + (danger ? "btn-danger" : "btn-primary") + '">' + esc(saveLabel) + "</button></div>";
  f.onsubmit = async ev => {
    ev.preventDefault();
    const btn = f.querySelector("[type=submit]"); btn.disabled = true;
    try { if (await onSave(f) !== false) closeEditor(); }
    catch (err) { toast("Enregistrement impossible : " + (err?.message || "erreur inconnue")); }
    finally { btn.disabled = false; }
  };
  f.querySelector("[data-close]").onclick = closeEditor;
  $("editor").hidden = false;
  document.body.classList.add("locked");
  f.querySelector("input:not([hidden]), textarea, select, button")?.focus();
  setPageInert(true);
}
function closeEditor() { setPageInert(false); $("editor").hidden = true; document.body.classList.remove("locked"); }

// --- Historique d'un compte (onglet de la fiche contact, administrateurs) : changements du compte, du profil et des
// droits notés par la base depuis le 16 novembre 2026, et activité de l'entraide ; conservé 2 ans ---
let prochainHisto = null, histoEmail = null, histoSeq = 0, histoDonnees = null, histoFiltre = "tout";
const HI_FAMILLES = [["tout", "Tout"], ["compte", "Compte"], ["profil", "Profil"], ["droits", "Droits"], ["entraide", "Entraide"]];
const HI_ICO = {
  compte: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  profil: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  droits: '<path d="M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6z"/>',
  entraide: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z"/>',
};
const hiJour = d => {
  const j = new Date(d), auj = new Date(); auj.setHours(0, 0, 0, 0);
  const ecart = Math.round((auj - new Date(j.getFullYear(), j.getMonth(), j.getDate())) / 86400000);
  return ecart === 0 ? "Aujourd'hui" : ecart === 1 ? "Hier" : j.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
};
const hiHeure = d => new Date(d).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
const hiQuand = d => { const j = hiJour(d); return (j === "Aujourd'hui" || j === "Hier" ? j.toLowerCase() : "le " + j) + ", " + hiHeure(d); };
function edOnglet(quoi, charger = true) {
  const histo = quoi === "histo";
  for (const [id, on] of [["ed-tab-contact", !histo], ["ed-tab-histo", histo]]) { $(id).setAttribute("aria-selected", String(on)); $(id).tabIndex = on ? 0 : -1; }
  $("ed-form").hidden = histo; $("ed-histo").hidden = !histo;
  if (histo && charger) chargerHistorique();
}
for (const [id, quoi] of [["ed-tab-contact", "contact"], ["ed-tab-histo", "histo"]]) $(id).addEventListener("click", () => edOnglet(quoi));
$("ed-onglets").addEventListener("keydown", e => { // flèches gauche / droite : onglet suivant
  if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
  const histo = $("ed-tab-contact").getAttribute("aria-selected") === "true";
  edOnglet(histo ? "histo" : "contact"); $(histo ? "ed-tab-histo" : "ed-tab-contact").focus(); e.preventDefault();
});
async function chargerHistorique() {
  const seq = ++histoSeq, box = $("ed-histo");
  histoFiltre = "tout";
  box.innerHTML = '<p class="hi-note">Chargement de l\'historique…</p>';
  try {
    const h = await api.adminHistorique(histoEmail);
    if (seq !== histoSeq) return;
    histoDonnees = h; dessinerHistorique();
  } catch (err) {
    if (seq === histoSeq) box.innerHTML = '<p class="hi-note">Impossible de charger l\'historique : ' + esc(err?.message || "erreur inconnue") + "</p>" + HI_FERMER;
  }
}
const HI_FERMER = '<div class="actions"><button type="button" class="btn btn-ghost" data-close>Fermer</button></div>';
function dessinerHistorique() {
  const h = histoDonnees, tous = h.evenements || [], ev = tous.filter(x => histoFiltre === "tout" || x.famille === histoFiltre);
  const it = x => {
    const par = x.auteur_prenom ? " · par " + esc(capitalize(x.auteur_prenom)) + (!x.auteur_lui && x.auteur_admin ? ", administrateur" : "") : "";
    const diff = x.avant != null || x.apres != null ? '<div class="hi-diff">' +
      (x.avant != null ? '<span class="hi-av"><span class="hi-sr">Avant : </span>' + esc(x.avant) + "</span>" : "") +
      (x.avant != null && x.apres != null ? '<span class="hi-fl" aria-hidden="true">→</span>' : "") +
      (x.apres != null ? '<span class="hi-ap"><span class="hi-sr">Après : </span>' + esc(x.apres) + "</span>" : "") + "</div>" : "";
    return '<li class="hi-it hi-' + esc(x.famille) + '"><span class="hi-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      (HI_ICO[x.famille] || HI_ICO.compte) + '</svg></span><div><div class="hi-t">' + esc(x.evenement) + '</div><div class="hi-m"><time datetime="' + esc(x.le) + '">' + hiHeure(x.le) + "</time>" + par + "</div>" + diff +
      (x.details ? '<p class="hi-cite">' + esc(x.details) + "</p>" : "") + "</div></li>";
  };
  const jours = [];
  for (const x of ev) { const j = hiJour(x.le); if (jours.at(-1)?.[0] !== j) jours.push([j, []]); jours.at(-1)[1].push(x); }
  $("ed-histo").innerHTML =
    '<p class="hi-resume">' + (h.premiere_connexion ? "<span>Première connexion <b>" + esc(hiQuand(h.premiere_connexion)) + "</b></span>" : "") +
      (h.derniere_connexion ? "<span>Dernière connexion <b>" + esc(hiQuand(h.derniere_connexion)) + "</b></span>" : "<span>Jamais connecté·e</span>") + "</p>" +
    '<div class="hi-filtres" role="group" aria-label="Filtrer l\'historique">' + HI_FAMILLES.map(([k, l]) =>
      '<button type="button" data-hi-filtre="' + k + '" aria-pressed="' + (histoFiltre === k) + '">' + l + "</button>").join("") + "</div>" +
    (jours.length ? jours.map(([j, l]) => '<h3 class="hi-jour">' + esc(j) + '</h3><ul class="hi-list">' + l.map(it).join("") + "</ul>").join("")
      : '<p class="hi-note">' + (tous.length ? "Rien dans cette catégorie." : "Aucun événement pour l'instant.") + "</p>") +
    '<p class="hi-note">Les modifications du profil et des droits sont enregistrées depuis le ' +
      esc(new Date(h.depuis + "T12:00:00").toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })) +
      " ; avant, seules la création du compte, la vérification, la désactivation et l'activité de l'entraide sont connues. L'historique est conservé 2 ans.</p>" + HI_FERMER;
}
$("ed-histo").addEventListener("click", e => {
  const f = e.target.closest("[data-hi-filtre]");
  if (f) { histoFiltre = f.dataset.hiFiltre; dessinerHistorique(); $("ed-histo").querySelector('[data-hi-filtre="' + histoFiltre + '"]').focus(); return; }
  if (e.target.closest("[data-close]")) closeEditor();
});
// Le titre de la fenêtre suit le nom saisi (service, pôle ou contact)
$("ed-form").addEventListener("input", e => {
  if (e.target.id === "ed-name") $("ed-title").textContent = e.target.value.trim() || e.target.dataset.empty;
  else if (["pe-civ", "pe-prenom", "pe-nom"].includes(e.target.id))
    $("ed-title").textContent = fullName({ civilite: $("pe-civ").value, prenom: $("pe-prenom").value.trim(), nom: $("pe-nom").value.trim() }) || $("pe-email").value.trim() || "Nouveau contact";
});
// Ni Échap ni un clic sur le fond ne ferment une fenêtre (message, saisie, confirmation, photo) : on ferme avec Annuler ou ×

// Liste de personnes : contacts existants (affichés, non modifiables ici) ou nouveaux (prénom, nom, e-mail à saisir),
// avec une poignée pour changer l'ordre et une poubelle pour retirer. Un contact existant se choisit dans la liste déroulante.
const TRASH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>';
const gripBtn = '<span class="grip" aria-label="Déplacer" title="Glisser pour changer l\'ordre">' + GRIP + "</span>";
const trashBtn = '<button type="button" class="trash" data-rm aria-label="Retirer" title="Retirer">' + TRASH + "</button>";
// Même règle que la liste des contacts : sans e-mail, on rattache à la personne de même nom qui en a un
const personKey = r => r.email ? "@" + String(r.email).toLowerCase() : (persons().find(x => nameKey(x) === nameKey(r))?.key || nameKey(r));
const linkedRow = p => {
  // Une ligne sans e-mail reprend celui de la fiche du contact, s'il en a un
  const key = personKey(p), fiche = fiches().find(x => x.key === key);
  p = { ...p, email: p.email || fiche?.email || "", civilite: p.civilite || fiche?.civilite || "", telephone: p.telephone || fiche?.telephone || "" };
  return '<div class="person linked" data-key="' + esc(key) + '" data-prenom="' + esc(p.prenom || "") +
  '" data-nom="' + esc(p.nom || "") + '" data-email="' + esc(p.email || "") + '" data-civilite="' + esc(p.civilite || "") + '" data-telephone="' + esc(p.telephone || "") + '">' + gripBtn + '<div class="who" title="' + esc(fullName(p) + (p.email ? " · " + p.email : "")) + '">' +
  esc(fullName(p)) + "<span>" + (p.email ? esc(p.email) : "pas d'e-mail") + "</span></div>" + trashBtn + "</div>";
};
const personRow = p => '<div class="person">' + gripBtn + '<div class="fields"><div class="new">Nouveau contact</div>' + civSelect("", p?.civilite) +
  '<input placeholder="Prénom" aria-label="Prénom" value="' + esc(p?.prenom || "") + '">' +
  '<input placeholder="Nom" aria-label="Nom" value="' + esc(p?.nom || "") + '">' +
  '<input type="email" placeholder="E-mail (privé)" aria-label="E-mail" value="' + esc(p?.email || "") + '">' +
  '<input type="tel" placeholder="Téléphone" aria-label="Téléphone" value="' + esc(p?.telephone || "") + '"></div>' + trashBtn + "</div>";
const peopleField = (label, list) => '<div class="field people-field"><label>' + label + '</label><div class="people">' +
  (list || []).map(linkedRow).join("") +
  '<div class="people-add"><div class="picker"><input type="search" class="pick" placeholder="Choisir un contact existant…" aria-label="Choisir un contact existant" autocomplete="off">' +
  '<div class="suggest" hidden></div></div><button type="button" class="add-person">+ Créer un nouveau contact</button></div></div></div>';
// Suggestions : contacts qui ne sont pas déjà dans la liste, dont un mot commence par chaque mot tapé
function suggest(input) {
  const box = input.closest(".people"), sug = input.nextElementSibling;
  const taken = new Set([...box.querySelectorAll(".person.linked")].map(r => r.dataset.key));
  const t = norm(input.value).split(/\s+/).filter(Boolean);
  const list = fiches().filter(p => !taken.has(p.key) && t.every(x => words([p.prenom, p.nom, p.email].join(" ")).some(w => w.startsWith(x))));
  sug.innerHTML = list.length ? list.map((p, i) => '<button type="button" data-key="' + esc(p.key) + '"' + (i ? "" : ' class="on"') + ">" + esc(fullName(p)) +
    "<span>" + esc(p.email || "pas d'e-mail") + "</span></button>").join("") : '<div class="none">Aucun contact trouvé. Utilisez « Créer un nouveau contact ».</div>';
  sug.hidden = false;
  placeSuggest(input);
}
const smallScreen = () => matchMedia("(max-width: 520px)").matches;
function placeSuggest(input) {
  const sug = input.nextElementSibling, r = input.getBoundingClientRect();
  if (smallScreen()) { sug.style.cssText = ""; return; }
  const below = innerHeight - r.bottom - 8, above = r.top - 8, h = Math.min(260, sug.scrollHeight);
  const up = below < h && above > below;
  sug.style.left = r.left + "px";
  sug.style.width = r.width + "px";
  sug.style.maxHeight = Math.min(260, Math.max(120, up ? above : below)) + "px";
  sug.style.top = up ? "" : r.bottom + 4 + "px";
  sug.style.bottom = up ? innerHeight - r.top + 4 + "px" : "";
}
// La liste suit le champ quand la fenêtre défile ou change de taille
const followPick = () => { const i = document.querySelector("#ed-form .pick"); if (i && !i.nextElementSibling.hidden) placeSuggest(i); };
document.addEventListener("scroll", followPick, true);
addEventListener("resize", followPick);
function pick(input, key) {
  const p = fiches().find(x => x.key === key); if (!p) return;
  const box = input.closest(".people");
  box.querySelector(".people-add").insertAdjacentHTML("beforebegin", linkedRow(p));
  input.value = ""; input.nextElementSibling.hidden = true;
}
$("ed-form").addEventListener("input", e => { if (e.target.classList.contains("pick")) suggest(e.target); });
$("ed-form").addEventListener("focusin", e => {
  if (!e.target.classList.contains("pick")) return;
  suggest(e.target);
  // Téléphone : le champ remonte en haut de la fenêtre pour laisser la place à la liste au-dessus du clavier
  if (smallScreen()) setTimeout(() => e.target.scrollIntoView({ block: "start", behavior: "smooth" }), 300);
});
$("ed-form").addEventListener("focusout", e => { if (e.target.classList.contains("pick")) setTimeout(() => { e.target.nextElementSibling.hidden = true; }, 150); });
$("ed-form").addEventListener("mousedown", e => { const b = e.target.closest(".suggest button"); if (b) { e.preventDefault(); pick(b.closest(".picker").querySelector(".pick"), b.dataset.key); } });
$("ed-form").addEventListener("keydown", e => {
  if (!e.target.classList.contains("pick")) return;
  const sug = e.target.nextElementSibling, items = [...sug.querySelectorAll("button")], i = items.findIndex(b => b.classList.contains("on"));
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault(); if (!items.length) return;
    const j = (i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    items.forEach((b, k) => b.classList.toggle("on", k === j)); items[j].scrollIntoView({ block: "nearest" });
  } else if (e.key === "Enter") { e.preventDefault(); if (items[i]) pick(e.target, items[i].dataset.key); }
  else if (e.key === "Escape" && !sug.hidden) { e.preventDefault(); e.stopPropagation(); sug.hidden = true; }
});
$("ed-form").addEventListener("click", e => {
  const box = e.target.closest(".people"); if (!box) return;
  if (e.target.closest(".add-person")) { box.querySelector(".people-add").insertAdjacentHTML("beforebegin", personRow(null)); [...box.querySelectorAll(".person")].pop().querySelector("input")?.focus(); }
  else if (e.target.closest("[data-rm]")) e.target.closest(".person").remove();
});
// Changer l'ordre en faisant glisser la poignée, comme dans les listes de l'administration :
// la ligne suit le pointeur (soulevée, avec une ombre) et les autres glissent pour lui faire place
let pDrag = null;
function placeP() {
  const { row, box, grab, y } = pDrag;
  row.style.transform = "translateY(" + (y - box.getBoundingClientRect().top - grab - row.offsetTop) + "px) scale(1.015)";
}
function moveP() {
  const { row, box, grab, y } = pDrag;
  const center = y - box.getBoundingClientRect().top - grab + row.offsetHeight / 2;
  const others = [...box.querySelectorAll(".person")].filter(r => r !== row);
  const next = others.find(r => r.offsetTop + r.offsetHeight / 2 > center) || box.querySelector(".people-add");
  if (row.nextElementSibling !== next) {
    const before = new Map(others.map(r => [r, r.offsetTop]));
    next.before(row);
    for (const r of others) {
      const d = before.get(r) - r.offsetTop;
      if (!d) continue;
      r.style.transition = "none";
      r.style.transform = "translateY(" + d + "px)";
      r.offsetHeight; // applique la position de départ avant d'animer
      r.style.transition = "transform .18s ease";
      r.style.transform = "";
    }
  }
  placeP();
}
// Défilement automatique de la fenêtre quand on approche de son bord
function pScroll() {
  if (!pDrag) return;
  const m = pDrag.row.closest(".modal"), b = m.getBoundingClientRect(), y = pDrag.y;
  const step = y < b.top + 50 ? -8 : y > b.bottom - 50 ? 8 : 0;
  if (step) { m.scrollTop += step; moveP(); }
  pDrag.raf = requestAnimationFrame(pScroll);
}
$("ed-form").addEventListener("pointerdown", e => {
  const g = e.target.closest(".grip"); if (!g || e.button > 0) return;
  e.preventDefault();
  const row = g.closest(".person");
  pDrag = { row, box: row.parentElement, grab: e.clientY - row.getBoundingClientRect().top, y: e.clientY };
  row.classList.add("dragging");
  document.body.classList.add("is-dragging");
  placeP();
  pDrag.raf = requestAnimationFrame(pScroll);
});
document.addEventListener("pointermove", e => {
  if (!pDrag || pDrag.ending) return;
  pDrag.y = e.clientY;
  moveP();
});
async function endPDrag() {
  if (!pDrag || pDrag.ending) return;
  const { row, box, raf } = pDrag;
  cancelAnimationFrame(raf);
  pDrag.ending = true;
  document.body.classList.remove("is-dragging");
  // Dépose : la ligne rejoint sa place, puis l'ombre s'efface
  row.classList.add("dropping");
  row.style.transform = "";
  await sleep(180);
  row.classList.remove("dragging");
  await sleep(180);
  row.classList.remove("dropping");
  box.querySelectorAll(".person").forEach(r => { r.style.transition = ""; r.style.transform = ""; });
  pDrag = null;
}
document.addEventListener("pointerup", endPDrag);
document.addEventListener("pointercancel", endPDrag);
const readPeople = f => [...f.querySelectorAll(".person")].map(r => {
  if (r.classList.contains("linked")) return { civilite: r.dataset.civilite || null, prenom: r.dataset.prenom, nom: r.dataset.nom, email: r.dataset.email || null, telephone: r.dataset.telephone || null };
  const [a, b, c, d] = r.querySelectorAll("input");
  return { civilite: r.querySelector(".civ").value || null, prenom: a.value.trim(), nom: b.value.trim(), email: c.value.trim().toLowerCase() || null, telephone: d.value.trim() || null };
}).filter(p => p.prenom || p.nom);
function invalid(f, sel, msg) { toast(msg); f.querySelector(sel)?.focus(); return false; }

// --- Services ---
// Identifiant lisible tiré du nom (« Parcours K » → « parcours-k »), unique
function newId(name, taken) {
  const base = norm(name).replace(/\+/g, " plus").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "element";
  let id = base, i = 2;
  while (taken.includes(id)) id = base + "-" + i++;
  return id;
}
function editService(s) {
  const opts = poleNames().map(n => '<option' + (s?.pole === n ? " selected" : "") + ">" + esc(n) + "</option>").join("");
  openEditor(s ? "Modifier le staff" : "Ajouter un staff", s ? s.name : "Nouveau staff",
    '<div class="field w-2-3"><label for="ed-name">Nom du staff</label><input id="ed-name" data-empty="Nouveau staff" value="' + esc(s?.name || "") + '"></div>' +
    '<div class="field w-fit"><label for="ed-pole">Pôle</label><select id="ed-pole">' + opts + "</select></div>" +
    '<div class="field"><label for="ed-desc">Description <span class="opt">(facultatif)</span></label><textarea id="ed-desc">' + esc(s?.description || "") + "</textarea>" +
    '</div>' +
    '<div class="field"><label for="ed-pourqui">Pour qui ? <span class="opt">(facultatif)</span></label><input id="ed-pourqui" value="' + esc(s?.pourQui || "") + '"></div>' +
    peopleField("Contacts", s ? contactsOf[s._id] : []),
    async f => {
      const name = f.querySelector("#ed-name").value.trim();
      if (!name) return invalid(f, "#ed-name", "Le nom du staff est obligatoire.");
      const people = readPeople(f);
      const pole = f.querySelector("#ed-pole").value;
      const data = { id: s ? s._id : newId(name, services.map(x => x._id)), name, pole_id: poles[pole]?._id ?? null,
        description: f.querySelector("#ed-desc").value.trim(), ordre: s?.ordre ?? null, masque: f.querySelector("#ed-masque").checked,
        pour_qui: f.querySelector("#ed-pourqui").value.trim() };
      // Nouveau service (ou changement de pôle) : en dernière position du pôle
      if (!s || s.pole !== pole) data.ordre = await lastOrder("services", services.filter(x => x.pole === pole && x._id !== s?._id).sort(bySvc));
      await api.saveService(data, people);
      await refresh();
      toast(s ? "Staff enregistré." : "Staff ajouté.");
    }, "Enregistrer", false,
    '<label class="check" title="Un staff masqué n\'apparaît plus dans l\'annuaire des propositions ni dans celui des leaders ; il reste visible ici.">' +
    '<input type="checkbox" id="ed-masque"' + (s?.masque ? " checked" : "") + "> Masquer ce staff</label>");
}
function deleteService(s) {
  openEditor("Supprimer le staff", s.name, '<p style="margin:0">Le staff « ' + esc(s.name) + ' » et ses contacts seront supprimés de l\'annuaire. Cette action est définitive.</p>',
    async () => { await api.deleteService(s._id); await refresh(); toast("Staff supprimé."); }, "Supprimer", true);
}

// --- Contacts ---
// Une même personne peut figurer dans plusieurs services et comme responsable de pôle : on la reconnaît
// à son e-mail, ou à défaut à ses prénom et nom (une ligne sans e-mail rejoint la personne de même nom qui en a un)
const nameKey = r => "#" + norm((r.prenom || "") + " " + (r.nom || "")).replace(/\s+/g, " ").trim();
function persons() {
  const all = [...contactRows.map(r => ({ ...r, kind: "contacts" })), ...respRows.map(r => ({ ...r, kind: "responsables" }))];
  const emailOfName = {};
  for (const r of all) if (r.email) (emailOfName[nameKey(r)] ||= new Set()).add(r.email.toLowerCase());
  const map = new Map();
  for (const r of all) {
    const known = emailOfName[nameKey(r)];
    const key = r.email ? "@" + r.email.toLowerCase() : known?.size === 1 ? "@" + [...known][0] : nameKey(r);
    if (!map.has(key)) map.set(key, { key, civilite: "", prenom: r.prenom, nom: r.nom, email: r.email || "", telephone: "", contacts: [], responsables: [] });
    const p = map.get(key);
    if (!p.email && r.email) p.email = r.email;
    if (!p.telephone && r.telephone) p.telephone = r.telephone;
    if (!p.civilite && r.civilite) p.civilite = r.civilite;
    p[r.kind].push(r);
  }
  return [...map.values()].sort((a, b) => byName(a.nom || "", b.nom || "") || byName(a.prenom || "", b.prenom || ""));
}
// Fiches de l'administration : les contacts, plus les personnes hors annuaire (ni staff ni pôle, table « acces »),
// chacune avec son droit (« leaders » par défaut pour un contact qui a un e-mail)
const myEmail = () => String(session?.user?.email || "").toLowerCase();
// Liste des contacts : nom de famille d'abord (« BRUNET Jean (Père) »)
const nomPrenom = p => [nomAff(p.nom), p.prenom, p.civilite === "Père" ? "(Père)" : ""].filter(Boolean).join(" ").trim();
// Droit Entraide d'une ligne « acces » : "moderer" (implique voir), "voir" ou "aucun"
const entraideDe = a => a?.entraide_moderer ? "moderer" : a?.entraide_voir ? "voir" : "aucun";
function fiches() {
  const droits = new Map(acces.map(a => [a.email, a]));
  const list = persons().map(p => {
    const e = p.email.toLowerCase();
    return { ...p, hors: false, droit: e ? droits.get(e)?.droit || "leaders" : null, entraide: entraideDe(droits.get(e)), desactive_le: e ? desactives.get(e) || null : null, verifie: !!e && verifies.has(e) };
  });
  const known = new Set(list.map(p => p.email.toLowerCase()).filter(Boolean));
  for (const a of acces) if (!known.has(a.email)) list.push({ key: "@" + a.email, civilite: a.civilite || "", prenom: a.prenom || "", nom: a.nom || "",
    email: a.email, telephone: a.telephone || "", contacts: [], responsables: [], hors: true, droit: a.droit, entraide: entraideDe(a), desactive_le: desactives.get(a.email) || null, verifie: verifies.has(a.email) });
  return list.sort((a, b) => byName(a.nom || "", b.nom || "") || byName(a.prenom || "", b.prenom || "") || byName(a.email, b.email));
}
const svcById = id => services.find(s => s._id === id);
const poleById = id => Object.values(poles).find(p => p._id === id);
function personRoles(p) {
  const svc = [...new Set(p.contacts.map(r => r.service_id))].map(id => svcById(id)?.name).filter(Boolean).sort(byName);
  const pl = [...new Set(p.responsables.map(r => r.pole_id))].map(id => poleById(id)?.name).filter(Boolean).map(n => "Responsable " + n);
  return [...svc, ...pl];
}
const CAMERA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 4h-5L7.5 6.5H4A2 2 0 0 0 2 8.5v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-10a2 2 0 0 0-2-2h-3.5z"/><circle cx="12" cy="13" r="3.5"/></svg>';
// Image choisie → carré centré en JPEG : miniature de 200 px pour la liste, 600 px pour l'agrandissement
async function squarePhoto(file, max) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = url; });
    const side = Math.min(img.naturalWidth, img.naturalHeight), out = Math.min(max, side);
    if (!side) throw new Error("image vide");
    const c = document.createElement("canvas"); c.width = c.height = out;
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, out, out);
    g.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, out, out);
    return c.toDataURL("image/jpeg", max > 300 ? .82 : .85);
  } finally { URL.revokeObjectURL(url); }
}
function editPerson(p) {
  const mine = new Set(p ? p.contacts.map(r => r.service_id) : []), myPoles = new Set(p ? p.responsables.map(r => r.pole_id) : []);
  const box = (name, value, label, on) => '<label><input type="checkbox" name="' + name + '" value="' + esc(value) + '"' + (on ? " checked" : "") + ">" + esc(label) + "</label>";
  const svcBoxes = poleNames().map(n => {
    const list = services.filter(s => s.pole === n).sort(bySvc);
    return list.length ? '<div class="grp">' + esc(n) + "</div>" + list.map(s => box("svc", s._id, s.name + (s.masque ? " (masqué)" : ""), mine.has(s._id))).join("") : "";
  }).join("") + (services.some(s => !s.pole) ? '<div class="grp">Sans pôle</div>' + services.filter(s => !s.pole).map(s => box("svc", s._id, s.name, mine.has(s._id))).join("") : "");
  const poleBoxes = poleNames().map(n => box("pole", poles[n]._id, n, myPoles.has(poles[n]._id))).join("");
  const self = !!p?.email && p.email.toLowerCase() === myEmail(), droit = p?.droit || "leaders";
  prochainHisto = p?.email || null; // onglet Historique (personne avec une adresse)
  openEditor(p ? "Modifier le contact" : "Ajouter un contact", p ? fullName(p) || p.email : "Nouveau contact", // sans nom : l'adresse, jamais un titre vide
    '<div id="pe-bandeau" hidden></div>' +
    // En haut : civilité à gauche, photo ronde à droite (clic : changer ou supprimer)
    '<section class="ed-sec"><div class="pe-top"><div class="field w-fit"><label for="pe-civ">Civilité</label>' + civSelect("pe-civ", p?.civilite) + "</div>" +
      '<div class="ph-wrap"><button type="button" class="ph-btn" id="pe-photo-btn" aria-haspopup="menu" aria-expanded="false" title="Photo, affichée en noir et blanc dans l\'annuaire des leaders">' +
      '<span class="ph-prev" id="pe-photo-prev"></span><span class="ph-cam" aria-hidden="true">' + CAMERA + "</span></button>" +
      '<input type="file" id="pe-photo" accept="image/*" hidden>' +
      '<div class="ph-menu" id="pe-photo-menu" role="menu" hidden><button type="button" role="menuitem" id="pe-photo-pick">Choisir une photo</button>' +
      '<button type="button" role="menuitem" class="danger" id="pe-photo-rm">Supprimer la photo</button></div></div></div>' +
    '<div class="row2 names"><div class="field"><label for="pe-prenom">Prénom</label><input id="pe-prenom" value="' + esc(p?.prenom || "") + '"></div>' +
    '<div class="field"><label for="pe-nom">Nom</label><input id="pe-nom" value="' + esc(p?.nom || "") + '"></div></div>' +
    '<div class="field"><label for="pe-email">E-mail <span class="opt">(privé : visible seulement des leaders)</span></label><input id="pe-email" type="email" value="' + esc(p?.email || "") + '"></div>' +
    '<div class="field w-tel"><label for="pe-tel">Téléphone <span class="opt">(privé : visible seulement des leaders)</span></label><input id="pe-tel" class="tel-masque" type="tel" inputmode="tel" autocomplete="off" value="' + esc(telMasquer(p?.telephone || "")) + '"></div>' +
    // Paroissien·ne vérifié·e : badge à côté de son prénom dans l'entraide (repéré par son e-mail)
    '<div class="field"><label class="check" for="pe-verifie"><input type="checkbox" id="pe-verifie"' + (p?.verifie ? " checked" : "") + ">Paroissien·ne vérifié·e" + VERIFIE + "</label>" +
    '<div class="hint" id="pe-verifie-hint"></div></div></section>' +
    '<section class="ed-sec"><h3 class="ed-sec-title">Responsabilités</h3><div class="row2">' + msel("pe-svc", "Leader des staffs…", "Aucun staff", svcBoxes) + msel("pe-pole", "Responsable des pôles…", "Aucun pôle", poleBoxes) + "</div>" +
    '<p class="hors-warn" id="pe-hors" hidden>Ni staff ni pôle : cette personne n\'apparaîtra pas dans l\'annuaire, elle pourra seulement se connecter.</p></section>' +
    '<section class="ed-sec droits" role="radiogroup" aria-labelledby="pe-droits-t"><h3 class="ed-sec-title" id="pe-droits-t">Droits</h3><div class="seg">' +
    DROITS.map(([v, label, sub]) => '<label><input type="radio" name="pe-droit" value="' + v + '"' + (droit === v ? " checked" : "") + (self ? " disabled" : "") +
      "><b>" + label + "</b><span>" + sub + "</span></label>").join("") + "</div>" +
    '<div class="hint" id="pe-droit-hint"></div></section>' +
    '<section class="ed-sec droits" role="radiogroup" aria-labelledby="pe-entr-t"><h3 class="ed-sec-title" id="pe-entr-t">Entraide</h3><div class="seg">' +
    DROITS_ENTRAIDE.map(([v, label, sub]) => '<label><input type="radio" name="pe-entr" value="' + v + '"' + ((p ? p.entraide : "voir") === v ? " checked" : "") + (self ? " disabled" : "") +
      "><b>" + label + "</b><span>" + sub + "</span></label>").join("") + "</div>" +
    (self ? '<div class="hint">Vous ne pouvez pas modifier votre propre droit.</div>' : "") + "</section>" +
    '<section class="ed-sec pe-compte" id="pe-compte" hidden></section>',
    async f => {
      const prenom = f.querySelector("#pe-prenom").value.trim(), nom = f.querySelector("#pe-nom").value.trim();
      const email = f.querySelector("#pe-email").value.trim().toLowerCase();
      if (!prenom && !nom) return invalid(f, "#pe-prenom", "Indiquez au moins un prénom ou un nom.");
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return invalid(f, "#pe-email", "Adresse e-mail invalide.");
      const telephone = f.querySelector("#pe-tel").value.trim();
      const errTel = telErreur(telephone);
      if (errTel) { telMontrer(f.querySelector("#pe-tel"), errTel); return invalid(f, "#pe-tel", errTel); }
      const checked = name => [...f.querySelectorAll('input[name="' + name + '"]:checked')].map(i => i.value);
      const svcIds = checked("svc"), poleIds = checked("pole");
      const d = f.querySelector('input[name="pe-droit"]:checked')?.value || "leaders";
      const entr = f.querySelector('input[name="pe-entr"]:checked')?.value || "aucun";
      if (!svcIds.length && !poleIds.length) {
        if (!email) return invalid(f, "#pe-email", "Une personne sans staff ni pôle doit avoir une adresse e-mail pour se connecter.");
        if (d === "aucun" && entr === "aucun") return toast("Sans staff ni pôle, choisissez le droit Leader ou Administrateur, ou un droit Entraide."), false;
      }
      if (self && email !== p.email.toLowerCase()) return invalid(f, "#pe-email", "Vous ne pouvez pas modifier votre propre adresse e-mail.");
      if (!p || email !== p.email.toLowerCase()) {
        const key = email ? "@" + email : nameKey({ prenom, nom });
        if (fiches().some(x => x.key === key && x.key !== p?.key)) return invalid(f, email ? "#pe-email" : "#pe-prenom", "Ce contact existe déjà : modifiez sa fiche.");
      }
      // Une ligne par service (et par pôle) coché : les existantes sont mises à jour, les autres créées en fin de liste
      const plan = (rows, wanted, col, all) => {
        const keep = [], del = [], seen = new Set();
        for (const r of rows) (wanted.includes(r[col]) && !seen.has(r[col]) ? (seen.add(r[col]), keep) : del).push(r.id);
        const add = wanted.filter(id => !seen.has(id)).map(id => ({ [col]: id,
          position: Math.max(-1, ...all.filter(r => r[col] === id).map(r => r.position ?? 0)) + 1 }));
        return { keep, del, add };
      };
      if (photo.data && !email) return invalid(f, "#pe-email", "Ajoutez une adresse e-mail pour enregistrer la photo.");
      await api.savePerson({ civilite: f.querySelector("#pe-civ").value || null, prenom, nom, email: email || null, telephone: telephone || null,
        ancien_email: p?.email ? p.email.toLowerCase() : null, ...(self ? {} : { entraide: entr }) }, {
        contacts: plan(p?.contacts || [], svcIds, "service_id", contactRows),
        responsables: plan(p?.responsables || [], poleIds, "pole_id", respRows),
      }, d);
      // Photo : enregistrée sous l'e-mail ; si l'e-mail change, elle suit
      const ancien = p?.email ? p.email.toLowerCase() : "";
      if (email && (photo.changed || (ancien && ancien !== email && photo.data))) {
        // E-mail changé sans nouvelle photo : la version grande suit aussi
        if (!photo.changed) photo.grand = await api.photoGrande(ancien).catch(() => "");
        await api.savePhoto(email, photo.data, photo.grand);
      }
      if (ancien && ancien !== email && photoFor(p)) await api.savePhoto(ancien, null);
      // Paroissien·ne vérifié·e : enregistré sous l'e-mail ; si l'e-mail change, la vérification suit
      const verifie = !!email && f.querySelector("#pe-verifie").checked;
      if (ancien && ancien !== email && p?.verifie) await api.verifierParoissien(ancien, false);
      if (email && verifie !== (!!p?.verifie && ancien === email)) await api.verifierParoissien(email, verifie);
      // Compte désactivé dont l'adresse change : la désactivation suit la nouvelle adresse
      if (p?.desactive_le && ancien && ancien !== email) {
        if (email) await api.desactiverCompte(email, true);
        await api.desactiverCompte(ancien, false);
      }
      await refresh();
      toast(p ? "Contact enregistré." : "Contact ajouté.");
    });
  const f = $("ed-form");
  // Photo : recadrée en carré et réduite dans le navigateur avant l'envoi
  const photo = { data: photoFor(p), grand: "", changed: false };
  const drawPhoto = () => {
    f.querySelector("#pe-photo-prev").innerHTML = photo.data ? '<img src="' + esc(photo.data) + '" alt="">' : esc(initials({ prenom: f.querySelector("#pe-prenom").value, nom: f.querySelector("#pe-nom").value }).toUpperCase());
    f.querySelector("#pe-photo-rm").hidden = !photo.data;
    f.querySelector("#pe-photo-pick").textContent = photo.data ? "Changer la photo" : "Choisir une photo";
    f.querySelector("#pe-photo-btn").setAttribute("aria-label", photo.data ? "Photo : changer ou supprimer" : "Ajouter une photo");
  };
  drawPhoto();
  const phBtn = f.querySelector("#pe-photo-btn"), phMenu = f.querySelector("#pe-photo-menu");
  const phOpen = open => { phMenu.hidden = !open; phBtn.setAttribute("aria-expanded", String(open)); if (open) phMenu.querySelector("button:not([hidden])").focus(); };
  // Sans photo : le clic ouvre directement le choix du fichier ; avec photo : menu « Changer » / « Supprimer »
  phBtn.onclick = () => photo.data ? phOpen(phMenu.hidden) : f.querySelector("#pe-photo").click();
  f.querySelector("#pe-photo-pick").onclick = () => { phOpen(false); f.querySelector("#pe-photo").click(); };
  f.querySelector("#pe-photo-rm").onclick = () => { phOpen(false); photo.data = photo.grand = ""; photo.changed = true; drawPhoto(); phBtn.focus(); };
  f.addEventListener("click", e => { if (!phMenu.hidden && !e.target.closest(".ph-wrap")) phOpen(false); });
  phMenu.addEventListener("keydown", e => { if (e.key === "Escape") { e.stopPropagation(); phOpen(false); phBtn.focus(); } });
  f.querySelector("#pe-photo").onchange = async e => {
    const file = e.target.files[0]; e.target.value = "";
    if (!file) return;
    try { [photo.data, photo.grand] = await Promise.all([squarePhoto(file, 200), squarePhoto(file, 600)]); photo.changed = true; drawPhoto(); }
    catch { toast("Cette image n'a pas pu être lue : choisissez une photo JPEG ou PNG."); }
  };
  for (const id of ["#pe-prenom", "#pe-nom"]) f.querySelector(id).addEventListener("input", () => { if (!photo.data) drawPhoto(); });
  // Sans staff ni pôle : bandeau d'avertissement, e-mail requis et droit « Aucun » impossible
  const sync = () => {
    const hors = !f.querySelector('input[name="svc"]:checked, input[name="pole"]:checked');
    const noEmail = !f.querySelector("#pe-email").value.trim();
    f.querySelector("#pe-hors").hidden = !hors;
    const aucun = f.querySelector('input[name="pe-droit"][value="aucun"]');
    // Hors annuaire, « Paroissien » n'est possible qu'avec un droit Entraide (la personne ne peut alors que voir l'entraide)
    const entrVoir = !f.querySelector('input[name="pe-entr"][value="aucun"]').checked;
    if (!self) aucun.disabled = hors && !entrVoir;
    if (hors && aucun.checked && !entrVoir) f.querySelector('input[name="pe-droit"][value="leaders"]').checked = true;
    const verif = f.querySelector("#pe-verifie");
    verif.disabled = noEmail;
    f.querySelector("#pe-verifie-hint").textContent = noEmail ? "Ajoutez une adresse e-mail pour la vérifier : c'est elle qui la reconnaît dans l'entraide." : "";
    f.querySelector("#pe-droit-hint").textContent = self ? "Vous ne pouvez pas modifier votre propre droit." :
      noEmail ? "Sans e-mail, cette personne ne peut pas se connecter : le droit ne s'applique qu'avec une adresse." :
      "";
  };
  // Compte : « Désactiver le compte » en bas ; désactivé, un bandeau en haut avec « Réactiver ». Effet immédiat
  // (indépendant d'« Enregistrer »), le message propose d'annuler. Ni sur sa propre fiche, ni sans e-mail enregistré.
  const compteEmail = p?.email ? p.email.toLowerCase() : "";
  const drawCompte = () => {
    const le = desactives.get(compteEmail), qui = esc(p.prenom || fullName(p));
    f.querySelector("#pe-bandeau").hidden = !le;
    f.querySelector("#pe-compte").hidden = !!le;
    f.querySelectorAll(".ed-sec.droits").forEach(x => x.classList.toggle("estompe", !!le));
    f.querySelector("#pe-bandeau").innerHTML = le ? '<div class="pe-bandeau">' + BAN + '<div><b>Compte désactivé le ' + esc(dateCourte(le)) + "</b>" + qui +
      ' ne peut plus se connecter.</div><button type="button" class="btn btn-ghost btn-sm" data-compte="reactiver">' + CHECK_ROND + "Réactiver</button></div>" : "";
    f.querySelector("#pe-compte").innerHTML = le ? "" : '<h3 class="ed-sec-title">Compte</h3><div class="pe-compte-l"><p>' + qui +
      " ne pourra plus se connecter, ni par code e-mail ni avec Google. Ses droits sont gardés pour une réactivation.</p>" +
      '<button type="button" class="btn btn-ghost btn-sm btn-desact" data-compte="desactiver">' + BAN + "Désactiver le compte</button></div>";
  };
  const setCompte = async (oui, focus = true) => {
    try { await api.desactiverCompte(compteEmail, oui); }
    catch (err) { return toast((oui ? "Désactivation" : "Réactivation") + " impossible : " + (err?.message || "erreur inconnue")); }
    await loadAcces();
    renderAdmin();
    if (f.isConnected && !$("editor").hidden && $("ed-form") === f) { drawCompte(); if (focus) f.querySelector("[data-compte]")?.focus(); }
    toast("Compte de " + (p.prenom || fullName(p)) + (oui ? " désactivé." : " réactivé."), { label: "Annuler", fn: () => setCompte(!oui, false) });
  };
  if (compteEmail && !self) {
    drawCompte();
    f.addEventListener("click", e => { const b = e.target.closest("[data-compte]"); if (b) setCompte(b.dataset.compte === "desactiver"); });
  }
  mselSync(f);
  f.addEventListener("change", sync);
  f.querySelector("#pe-email").addEventListener("input", sync);
  sync();
}
// Liste déroulante à choix multiple : un bouton qui résume la sélection, puis des cases à cocher
const msel = (id, label, empty, boxes) => '<div class="field"><label id="' + id + '-l">' + label + ' <span class="opt">(facultatif)</span></label>' +
  '<div class="msel"><button type="button" class="msel-btn" id="' + id + '" aria-haspopup="true" aria-expanded="false" aria-labelledby="' + id + '-l ' + id + '" data-empty="' + esc(empty) + '"></button>' +
  '<div class="msel-panel checks" hidden>' + boxes + "</div></div></div>";
const mselSync = root => root.querySelectorAll(".msel").forEach(m => {
  const on = [...m.querySelectorAll("input:checked")].map(i => i.parentElement.textContent.trim());
  const b = m.querySelector(".msel-btn");
  b.textContent = on.length ? on.join(", ") : b.dataset.empty;
  b.classList.toggle("placeholder", !on.length);
});
const mselClose = (except = null) => document.querySelectorAll(".msel-panel:not([hidden])").forEach(p => {
  if (p === except) return;
  p.hidden = true; p.previousElementSibling.setAttribute("aria-expanded", "false");
});
$("ed-form").addEventListener("click", e => {
  const b = e.target.closest(".msel-btn");
  if (!b) { if (!e.target.closest(".msel-panel")) mselClose(); return; }
  const p = b.nextElementSibling;
  mselClose(p);
  p.hidden = !p.hidden; b.setAttribute("aria-expanded", String(!p.hidden));
});
$("ed-form").addEventListener("change", e => { if (e.target.closest(".msel")) mselSync($("ed-form")); });
$("ed-form").addEventListener("keydown", e => {
  if (e.key !== "Escape" || !document.querySelector(".msel-panel:not([hidden])")) return;
  e.stopPropagation(); const p = document.querySelector(".msel-panel:not([hidden])"); mselClose(); p.previousElementSibling.focus();
});
$("editor").addEventListener("click", e => { if (!e.target.closest(".msel")) mselClose(); });
const DROITS_ENTRAIDE = [["aucun", "Aucun", "Pas d'accès à l'entraide"], ["voir", "Voir", "Voit les demandes d'aide et peut en déposer une"], ["moderer", "Modérer", "Valide, publie et clôt les demandes, en plus de les voir"]];
const DROITS = [["aucun", "Paroissien", "Pas d'accès à l'annuaire des leaders"], ["leaders", "Leader", "Voit l'annuaire des leaders quand il ou elle est connecté·e"], ["admin", "Administrateur", "Peut modifier les staffs, les pôles, les contacts et les droits"]];
// --- Mon profil (#profil) : mes informations, enregistrées sur toutes mes lignes (staffs, pôles, fiche hors annuaire).
// E-mail et responsabilités en lecture seule ; prénom et nom aussi pour une personne vérifiée (choix des administrateurs).
const PF_LOCK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
async function chargerProfil() {
  const seq = ++profilSeq, f = $("pf-form");
  f.innerHTML = '<p class="count" role="status">Chargement…</p>';
  try { const p = await api.monProfil(); if (seq === profilSeq) afficherProfil(p); }
  catch { if (seq === profilSeq) f.innerHTML = '<p class="empty">Impossible de charger votre profil pour le moment.</p>'; }
}
function afficherProfil(p) {
  const f = $("pf-form"), v = !!p.verifie;
  profilPrenom = p.prenom || "";
  const ligne = (un, plusieurs, l) => l.length ? "<li><b>" + (l.length > 1 ? plusieurs : un) + "</b><span>" + esc(l.join(", ")) + "</span></li>" : "";
  const resp = ligne("Leader du staff", "Leader des staffs", p.staffs || []) + ligne("Responsable du pôle", "Responsable des pôles", p.poles || []);
  f.innerHTML =
    '<section class="ed-sec"><div class="pf-tete"><div class="ph-wrap"><button type="button" class="ph-btn" id="pf-photo-btn" aria-haspopup="menu" aria-expanded="false">' +
      '<span class="ph-prev" id="pf-photo-prev"></span><span class="ph-cam" aria-hidden="true">' + CAMERA + "</span></button>" +
      '<input type="file" id="pf-photo" accept="image/*" hidden>' +
      '<div class="ph-menu" id="pf-photo-menu" role="menu" hidden><button type="button" role="menuitem" id="pf-photo-pick">Choisir une photo</button>' +
      '<button type="button" role="menuitem" class="danger" id="pf-photo-rm">Supprimer la photo</button></div></div>' +
      '<div><div class="pf-nom" id="pf-nom-aff"></div><div class="pf-mail">' + esc(p.email) + "</div></div></div></section>" +
    '<section class="ed-sec" aria-labelledby="pf-id-t"><h2 class="ed-sec-title" id="pf-id-t">Identité</h2>' +
      (v ? '<p class="pf-lock" id="pf-lock">' + PF_LOCK + "<span>Votre identité a été vérifiée : pour corriger votre prénom ou votre nom, contactez un administrateur.</span></p>" : "") +
      '<div class="field w-fit"><label for="pf-civ">Civilité</label>' + civSelect("pf-civ", p.civilite || "") + "</div>" +
      '<div class="row2 names"><div class="field"><label for="pf-prenom">Prénom</label><input id="pf-prenom" maxlength="60" autocomplete="given-name" value="' + esc(p.prenom) + '"' + (v ? ' readonly aria-describedby="pf-lock"' : "") + "></div>" +
      '<div class="field"><label for="pf-nom">Nom</label><input id="pf-nom" maxlength="60" autocomplete="family-name" value="' + esc(p.nom) + '"' + (v ? ' readonly aria-describedby="pf-lock"' : "") + "></div></div></section>" +
    '<section class="ed-sec" aria-labelledby="pf-co-t"><h2 class="ed-sec-title" id="pf-co-t">Coordonnées</h2>' +
      '<div class="field"><label for="pf-email">E-mail <span class="opt">(privé, sert à vous connecter)</span></label><input id="pf-email" type="email" readonly value="' + esc(p.email) + '" aria-describedby="pf-email-h">' +
      '<div class="hint" id="pf-email-h">Pour le changer, contactez un administrateur.</div></div>' +
      '<div class="field w-tel"><label for="pf-tel">Téléphone <span class="opt">(privé)</span></label><input id="pf-tel" class="tel-masque" type="tel" inputmode="tel" autocomplete="tel" value="' + esc(telMasquer(p.telephone || "")) + '"></div></section>' +
    (resp ? '<section class="ed-sec" aria-labelledby="pf-re-t"><h2 class="ed-sec-title" id="pf-re-t">Mes responsabilités</h2><ul class="pf-li">' + resp + "</ul>" +
      '<div class="hint">Réglées par les administrateurs.</div></section>' : "") +
    // « Enregistrer » grisé tant que rien n'a changé ; « Annuler » revient à la page précédente sans rien enregistrer
    '<div class="pf-actions"><button type="button" class="btn btn-ghost" id="pf-annuler">Annuler</button>' +
    '<button type="submit" class="btn btn-primary" id="pf-save" disabled>Enregistrer</button></div>';
  // Photo : recadrée et réduite dans le navigateur, enregistrée avec « Enregistrer »
  const photo = { data: p.photo || "", grand: "", changed: false };
  const nomAff = () => {
    const pr = f.querySelector("#pf-prenom").value.trim(), no = f.querySelector("#pf-nom").value.trim();
    f.querySelector("#pf-nom-aff").innerHTML = esc([pr, no].filter(Boolean).join(" ")) + (v ? VERIFIE : "");
    return { prenom: pr, nom: no };
  };
  const etat = () => JSON.stringify(["#pf-civ", "#pf-prenom", "#pf-nom"].map(id => f.querySelector(id).value.trim()).concat(telMasquer(f.querySelector("#pf-tel").value.trim())));
  const initial = etat();
  const majSave = () => { f.querySelector("#pf-save").disabled = etat() === initial && !photo.changed; };
  f.oninput = f.onchange = majSave;
  f.querySelector("#pf-annuler").onclick = () => profilRetour !== null ? history.back() : goHome();
  const drawPhoto = () => {
    majSave();
    f.querySelector("#pf-photo-prev").innerHTML = photo.data ? '<img src="' + esc(photo.data) + '" alt="">' : esc(initials(nomAff()).toUpperCase());
    f.querySelector("#pf-photo-rm").hidden = !photo.data;
    f.querySelector("#pf-photo-pick").textContent = photo.data ? "Changer la photo" : "Choisir une photo";
    f.querySelector("#pf-photo-btn").setAttribute("aria-label", photo.data ? "Ma photo : changer ou supprimer" : "Ajouter ma photo");
  };
  nomAff(); // nom affiché en tête, avec ou sans photo
  drawPhoto();
  const phBtn = f.querySelector("#pf-photo-btn"), phMenu = f.querySelector("#pf-photo-menu");
  const phOpen = open => { phMenu.hidden = !open; phBtn.setAttribute("aria-expanded", String(open)); if (open) phMenu.querySelector("button:not([hidden])").focus(); };
  phBtn.onclick = () => photo.data ? phOpen(phMenu.hidden) : f.querySelector("#pf-photo").click();
  f.querySelector("#pf-photo-pick").onclick = () => { phOpen(false); f.querySelector("#pf-photo").click(); };
  f.querySelector("#pf-photo-rm").onclick = () => { phOpen(false); photo.data = photo.grand = ""; photo.changed = true; drawPhoto(); phBtn.focus(); };
  f.onclick = e => { if (!phMenu.hidden && !e.target.closest(".ph-wrap")) phOpen(false); };
  phMenu.addEventListener("keydown", e => { if (e.key === "Escape") { e.stopPropagation(); phOpen(false); phBtn.focus(); } });
  f.querySelector("#pf-photo").onchange = async e => {
    const file = e.target.files[0]; e.target.value = "";
    if (!file) return;
    try { [photo.data, photo.grand] = await Promise.all([squarePhoto(file, 200), squarePhoto(file, 600)]); photo.changed = true; drawPhoto(); }
    catch { toast("Cette image n'a pas pu être lue : choisissez une photo JPEG ou PNG."); }
  };
  for (const id of ["#pf-prenom", "#pf-nom"]) f.querySelector(id).oninput = () => { if (photo.data) nomAff(); else drawPhoto(); };
  f.onsubmit = async e => {
    e.preventDefault();
    const { prenom, nom } = nomAff(), tel = f.querySelector("#pf-tel"), telephone = tel.value.trim(), err = telErreur(telephone);
    if (!prenom && !nom) { toast("Indiquez au moins un prénom ou un nom."); return f.querySelector("#pf-prenom").focus(); }
    if (err) { telMontrer(tel, err); return tel.focus(); }
    const btn = f.querySelector("#pf-save");
    btn.disabled = true;
    try {
      await api.monProfilEnregistrer({ civilite: f.querySelector("#pf-civ").value || null, prenom, nom, telephone: telephone || null });
      if (photo.changed) await api.monProfilPhoto(photo.data, photo.grand);
    } catch (x) { btn.disabled = false; return toast("Enregistrement impossible : " + (x?.message || "erreur inconnue")); }
    toast("Profil enregistré.");
    await refresh().catch(() => {}); // annuaire et leaders à jour
    await chargerProfil();
    route(); // prénom en haut à droite
  };
}

// --- Création du compte : l'adresse est déjà vérifiée (code ou Google). Profil obligatoire (photo facultative,
// civilité, prénom, nom, téléphone facultatif, accord), seule sortie « Annuler et se déconnecter » ; puis bienvenue.
const CR_CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
function afficherCreation() {
  const ecran = bienvenue ? "bienvenue" : "profil", c = $("creation");
  if (creationAffichee === ecran) return;
  creationAffichee = ecran;
  if (bienvenue) {
    c.innerHTML = '<div class="cr-coche">' + CR_CHECK + '</div><h2 id="cr-titre" tabindex="-1">Bienvenue ' + esc(bienvenue) + " !</h2>" +
      "<p>Votre compte est créé. Vous pourrez modifier vos informations à tout moment dans « Mon profil », depuis le menu en haut à droite.</p>" +
      '<div class="otp"><button type="button" class="btn btn-primary" id="cr-continuer">Continuer</button></div>';
    $("cr-continuer").onclick = () => { bienvenue = null; route(); render(); };
    $("cr-titre").focus();
    return;
  }
  const m = session?.user?.user_metadata || {}, email = session?.user?.email || "";
  // Avec Google : prénom et nom pré-remplis
  const prenom0 = m.given_name || "", nom0 = m.family_name || "";
  c.innerHTML = '<h2 id="cr-titre" tabindex="-1">Mon profil</h2><p>Votre adresse est vérifiée. Dernière étape : présentez-vous pour accéder au site.</p>' +
    '<form class="otp" id="cr-form" novalidate>' +
      '<div class="cr-photo"><div class="ph-wrap"><button type="button" class="ph-btn" id="cr-photo-btn" aria-haspopup="menu" aria-expanded="false">' +
        '<span class="ph-prev" id="cr-photo-prev"></span><span class="ph-cam" aria-hidden="true">' + CAMERA + "</span></button>" +
        '<input type="file" id="cr-photo" accept="image/*" hidden>' +
        '<div class="ph-menu" id="cr-photo-menu" role="menu" hidden><button type="button" role="menuitem" id="cr-photo-pick">Changer la photo</button>' +
        '<button type="button" role="menuitem" class="danger" id="cr-photo-rm">Supprimer la photo</button></div></div>' +
        '<div><b>Votre photo</b><span class="cr-fac">Facultative</span><button type="button" class="link-btn" id="cr-photo-add">Ajouter une photo</button></div></div>' +
      '<div class="cr-mail"><span>' + esc(email) + '</span><span class="cr-ok-mini">' + CR_CHECK + "Vérifiée</span></div>" +
      '<div class="field w-fit"><label for="cr-civ">Civilité</label>' + civSelect("cr-civ", "") + "</div>" +
      '<div class="field"><label for="cr-prenom">Prénom</label><input id="cr-prenom" maxlength="60" autocomplete="given-name" value="' + esc(prenom0) + '"></div>' +
      '<div class="field"><label for="cr-nom">Nom</label><input id="cr-nom" maxlength="60" autocomplete="family-name" value="' + esc(nom0) + '"></div>' +
      '<div class="field w-tel"><label for="cr-tel">Téléphone <span class="opt">(facultatif, privé)</span></label><input id="cr-tel" class="tel-masque" type="tel" inputmode="tel" autocomplete="tel" placeholder="06 12 34 56 78"></div>' +
      '<label class="cr-accord"><input type="checkbox" id="cr-accord"><span>J\'accepte que ces informations soient conservées pour le fonctionnement du site (<a href="confidentialite.html" target="_blank" rel="noopener">confidentialité</a>).</span></label>' +
      '<button type="submit" class="btn btn-primary" id="cr-creer">Créer mon compte</button></form>' +
    '<div class="otp-bas"><button type="button" class="link-btn" id="cr-annuler">Annuler et se déconnecter</button></div>';
  const f = $("cr-form"), photo = { data: "", grand: "" };
  const draw = () => {
    $("cr-photo-prev").innerHTML = photo.data ? '<img src="' + esc(photo.data) + '" alt="">' : esc(initials({ prenom: $("cr-prenom").value, nom: $("cr-nom").value }).toUpperCase());
    $("cr-photo-add").textContent = photo.data ? "Changer la photo" : "Ajouter une photo";
    $("cr-photo-btn").setAttribute("aria-label", photo.data ? "Ma photo : changer ou supprimer" : "Ajouter ma photo");
  };
  draw();
  const menu = $("cr-photo-menu"), btn = $("cr-photo-btn");
  const ouvrir = o => { menu.hidden = !o; btn.setAttribute("aria-expanded", String(o)); if (o) menu.querySelector("button").focus(); };
  const choisir = () => $("cr-photo").click();
  btn.onclick = () => photo.data ? ouvrir(menu.hidden) : choisir();
  $("cr-photo-add").onclick = choisir;
  $("cr-photo-pick").onclick = () => { ouvrir(false); choisir(); };
  $("cr-photo-rm").onclick = () => { ouvrir(false); photo.data = photo.grand = ""; draw(); btn.focus(); };
  menu.addEventListener("keydown", e => { if (e.key === "Escape") { e.stopPropagation(); ouvrir(false); btn.focus(); } });
  c.onclick = e => { if (!menu.hidden && !e.target.closest(".ph-wrap")) ouvrir(false); };
  $("cr-photo").onchange = async e => {
    const file = e.target.files[0]; e.target.value = "";
    if (!file) return;
    try { [photo.data, photo.grand] = await Promise.all([squarePhoto(file, 200), squarePhoto(file, 600)]); draw(); }
    catch { toast("Cette image n'a pas pu être lue : choisissez une photo JPEG ou PNG."); }
  };
  for (const id of ["cr-prenom", "cr-nom"]) $(id).oninput = () => { if (!photo.data) draw(); };
  $("cr-annuler").onclick = () => $("logout").click();
  f.onsubmit = async e => {
    e.preventDefault();
    const prenom = $("cr-prenom").value.trim(), nom = $("cr-nom").value.trim(), tel = $("cr-tel"), telephone = tel.value.trim(), err = telErreur(telephone);
    if (!prenom) return invalid(f, "#cr-prenom", "Indiquez votre prénom.");
    if (!nom) return invalid(f, "#cr-nom", "Indiquez votre nom.");
    if (err) { telMontrer(tel, err); return tel.focus(); }
    if (!$("cr-accord").checked) { toast("Merci d'accepter la conservation de vos informations pour créer votre compte."); return $("cr-accord").focus(); }
    const b = $("cr-creer");
    b.disabled = true;
    try {
      await api.creerMonCompte({ civilite: $("cr-civ").value || null, prenom, nom, telephone: telephone || null, accord: true });
      if (photo.data) await api.monProfilPhoto(photo.data, photo.grand).catch(() => toast("Votre compte est créé, mais la photo n'a pas pu être enregistrée : ajoutez-la depuis « Mon profil »."));
    } catch (x) { b.disabled = false; return toast("Création impossible : " + (x?.message || "erreur inconnue")); }
    profilPrenom = prenom;
    bienvenue = prenom;
    await onSession(session); // droits du nouveau compte (Voir l'entraide), puis l'écran de bienvenue
    render();
  };
  $("cr-titre").focus();
}

function deletePerson(p) {
  const roles = personRoles(p), e = p.email.toLowerCase(), self = e && e === myEmail();
  openEditor("Supprimer le contact", fullName(p) || p.email, '<p style="margin:0">Cette personne sera retirée' +
    (roles.length ? " de : " + esc(roles.join(", ")) : "") + (e && !self ? ", et ne pourra plus se connecter" : "") + ". Cette action est définitive.</p>",
    async () => {
      if (self && p.hors) return toast("Vous ne pouvez pas supprimer votre propre fiche."), false;
      if (p.contacts.length || p.responsables.length)
        await api.savePerson({}, { contacts: { del: p.contacts.map(r => r.id) }, responsables: { del: p.responsables.map(r => r.id) } });
      if (e && !self && acces.some(a => a.email === e)) await api.saveAcces(e, null);
      if (e && !self && desactives.has(e)) await api.desactiverCompte(e, false); // fiche supprimée : plus de désactivation en attente
      if (e && verifies.has(e)) await api.verifierParoissien(e, false);
      await refresh();
      toast("Contact supprimé.");
    }, "Supprimer", true);
}

// Numéro d'ordre pour placer un élément après tous les autres. Si certains n'ont pas encore de numéro
// (triés par ordre alphabétique), on numérote d'abord toute la liste dans l'ordre affiché.
async function lastOrder(kind, list) {
  if (list.some(x => !Number.isFinite(x.ordre))) {
    await api.reorder(kind, list.map((x, i) => ({ id: x._id, ordre: (i + 1) * 10 })));
    return (list.length + 1) * 10;
  }
  return Math.max(0, ...list.map(x => x.ordre)) + 10;
}

// --- Pôles ---
function editPole(p) {
  openEditor(p ? "Modifier le pôle" : "Ajouter un pôle", p ? p.name : "Nouveau pôle",
    '<div class="field w-2-3"><label for="ed-name">Nom du pôle</label><input id="ed-name" data-empty="Nouveau pôle" value="' + esc(p?.name || "") + '"></div>' +
    peopleField("Responsables du pôle", p ? respOf[p._id] : []),
    async f => {
      const name = f.querySelector("#ed-name").value.trim();
      if (!name) return invalid(f, "#ed-name", "Le nom du pôle est obligatoire.");
      if (poles[name] && poles[name]._id !== p?._id) return invalid(f, "#ed-name", "Un pôle porte déjà ce nom.");
      // L'ordre se règle avec les poignées de la liste ; un nouveau pôle se place en dernier
      const ordre = p ? p.ordre ?? null : await lastOrder("poles", poleNames().map(n => poles[n]));
      const data = { id: p ? p._id : newId(name, Object.values(poles).map(x => x._id)), name, ordre };
      await api.savePole(data, readPeople(f));
      await refresh();
      toast(p ? "Pôle enregistré." : "Pôle ajouté.");
    });
}
function deletePole(p) {
  const n = services.filter(s => s.pole === p.name).length;
  if (n) return toast("Impossible : " + n + " staff" + (n > 1 ? "s sont" : " est") + " encore rattaché" + (n > 1 ? "s" : "") + " à ce pôle.");
  openEditor("Supprimer le pôle", p.name, '<p style="margin:0">Le pôle « ' + esc(p.name) + ' » sera supprimé. Cette action est définitive.</p>',
    async () => { await api.deletePole(p._id); await refresh(); toast("Pôle supprimé."); }, "Supprimer", true);
}

// ---------- Annuaire des leaders (administrateurs) ----------
// Une carte par personne (contacts des staffs et responsables de pôle, regroupés comme dans l'onglet Contacts),
// rangées par lettre du nom de famille (sans la particule : « de Laforêt » à L)
// Filtres à choix multiple : ensembles vides = « Tous »
let servPoles = new Set(), servStaffs = new Set(), servTerms = [];
// Copier les coordonnées : une personne (icône de la carte) ou toute la liste affichée (bouton à côté du nombre)
let servList = [];
const COPY_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
const CHECK_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
const servName = p => [prenomAff(p), nomAff(p.nom)].filter(Boolean).join(" ");
const servRoles = x => [...x.resp.map(r => "Responsable du pôle " + r.name), ...x.svc.map(s => s.name)].join(", ");
function copyDone(b, done) {
  if (b.id === "scopy") b.innerHTML = (done ? CHECK_ICON + "Copié" : COPY_ICON + "Copier les coordonnées (" + servList.length + ")");
  else b.innerHTML = done ? CHECK_ICON : COPY_ICON;
  b.classList.toggle("done", done);
  clearTimeout(b._t);
  if (done) b._t = setTimeout(() => copyDone(b, false), 1800);
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    // Repli (navigateurs sans presse-papiers asynchrone) : zone de texte temporaire
    const t = document.createElement("textarea");
    t.value = text; t.setAttribute("readonly", ""); t.style.position = "fixed"; t.style.opacity = "0";
    document.body.append(t); t.select();
    const ok = document.execCommand("copy"); t.remove(); return ok;
  }
}
async function copyServ(b, text, msg) {
  if (await copyText(text)) { copyDone(b, true); toast(msg); } else toast("La copie a échoué : sélectionnez le texte à la main.");
}
// Coordonnées d'un leader : nom, staffs, téléphone, e-mail, une ligne chacun
const servBlock = x => [servName(x.p), servRoles(x), x.p.telephone, x.p.email].filter(Boolean).join("\n");
// Clic sur une photo : agrandie en rond et en couleur au milieu de l'écran (× pour fermer ; ni clic sur le fond ni Échap ne la ferment).
// La miniature s'affiche tout de suite, remplacée par la version 600 px une fois chargée.
function zoomPhoto(x, from) {
  const z = document.createElement("div");
  z.className = "ph-zoom"; z.setAttribute("role", "dialog"); z.setAttribute("aria-modal", "true"); z.setAttribute("aria-label", "Photo de " + fullName(x.p));
  z.innerHTML = '<figure><img src="' + esc(photoFor(x.p)) + '" alt="Photo de ' + esc(fullName(x.p)) + '"><figcaption>' + esc(servName(x.p)) + "</figcaption></figure>" +
    '<button type="button" class="ph-zoom-x" aria-label="Fermer">×</button>';
  // Échap (où que soit le focus), clic dans le fond (hors de la photo et de son nom) ou × : la photo se referme
  const esc_ = e => { if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); close(); } };
  const close = () => { document.removeEventListener("keydown", esc_, true); z.remove(); from.focus(); };
  document.addEventListener("keydown", esc_, true);
  z.querySelector(".ph-zoom-x").addEventListener("click", close);
  z.addEventListener("click", e => { if (!e.target.closest("figure")) close(); });
  document.body.append(z);
  z.querySelector(".ph-zoom-x").focus();
  api.photoGrande(x.p.email).then(src => {
    if (!src || !z.isConnected) return;
    const big = new Image();
    big.onload = () => { const im = z.querySelector("img"); if (im) im.src = src; };
    big.src = src;
  }, () => {});
}
$("serv-grid").addEventListener("click", e => {
  const zb = e.target.closest(".avatar-btn");
  if (zb) { const x = servList[+zb.dataset.zoom]; if (x) zoomPhoto(x, zb); return; }
  const b = e.target.closest(".copy-ico"); if (!b) return;
  const x = servList[+b.dataset.i]; if (!x) return;
  copyServ(b, servBlock(x), "Coordonnées de " + servName(x.p) + " copiées.");
});
$("scopy").addEventListener("click", () => {
  // Les leaders affichés les uns sous les autres, séparés par une ligne blanche
  copyServ($("scopy"), servList.map(servBlock).join("\n\n"),
    servList.length + " coordonnée" + (servList.length > 1 ? "s" : "") + " copiée" + (servList.length > 1 ? "s" : "") + ".");
});
const servKey = p => norm(String(p.nom || p.prenom || "").trim().replace(PARTICLE, ""));
const initials = p => (String(p.prenom || "").trim()[0] || "") + (String(p.nom || "").trim().replace(PARTICLE, "")[0] || "");
function renderServ() {
  if ($("serv-view").hidden) return;
  const all = persons().map(p => {
    const svc = [...new Set(p.contacts.map(r => r.service_id))].map(svcById).filter(s => s && !s.masque).sort(bySvc);
    const resp = [...new Set(p.responsables.map(r => r.pole_id))].map(poleById).filter(Boolean).sort((a, b) => byPole(a.name, b.name));
    return { p, svc, resp, poles: new Set([...resp.map(x => x.name), ...svc.map(s => s.pole).filter(Boolean)]) };
  }).filter(x => x.svc.length || x.resp.length || !x.p.contacts.length);
  const found = all.filter(x => {
    const w = words([prenomAff(x.p), x.p.nom, x.p.email, x.p.telephone, ...x.svc.map(s => s.name), ...x.resp.map(r => r.name)].join(" "));
    return servTerms.every(t => w.some(v => v.startsWith(t)));
  });
  const names = poleNames().filter(n => all.some(x => x.poles.has(n)));
  for (const n of servPoles) if (!names.includes(n)) servPoles.delete(n);
  servCur("sfilters", [...servPoles].sort(byPole));
  $("sfilters").innerHTML = ddList(names.map(n => [n, n, color(n), found.filter(x => x.poles.has(n)).length]), servPoles);
  // Pôle choisi : filtre par staff de ce pôle
  const inPole = found.filter(x => !servPoles.size || [...servPoles].some(n => x.poles.has(n)));
  // Staffs proposés : ceux des pôles cochés (tous si aucun pôle), avec au moins un leader, par ordre alphabétique
  const staffs = services.filter(s => (!servPoles.size || servPoles.has(s.pole)) && !s.masque && all.some(x => x.svc.includes(s))).sort((a, b) => byName(a.name, b.name));
  for (const id of servStaffs) if (!staffs.some(s => s._id === id)) servStaffs.delete(id);
  servCur("sstaff", staffs.filter(s => servStaffs.has(s._id)).map(s => s.name));
  $("sstaff").innerHTML = staffs.length ? ddList(staffs.map(s => [s._id, s.name, color(s.pole), inPole.filter(x => x.svc.includes(s)).length]), servStaffs) : "";
  if (!staffs.length) ddOpen($("sstaff-group"), false);
  const list = inPole.filter(x => !servStaffs.size || x.svc.some(s => servStaffs.has(s._id)))
    .sort((a, b) => byName(servKey(a.p), servKey(b.p)) || byName(a.p.prenom || "", b.p.prenom || ""));
  $("scount").textContent = !all.length ? "Aucun leader pour l'instant." : list.length ? list.length + " leader" + (list.length > 1 ? "s" : "") : "Aucun résultat pour cette recherche.";
  let last = null;
  servList = list;
  $("scopy").hidden = !list.length;
  copyDone($("scopy"), false);
  $("serv-grid").innerHTML = list.map(({ p, svc, resp }, i) => {
    const l = (servKey(p)[0] || "#").toUpperCase(), head = l !== last ? '<h2 class="letter">' + esc(l) + "</h2>" : "";
    last = l;
    const roles = [...resp.map(x => '<li style="--c:' + color(x.name) + '"><span>Responsable du pôle <strong>' + esc(x.name) + "</strong></span></li>"),
      ...svc.map(s => '<li style="--c:' + color(s.pole || "") + '"><span>Leader du staff <strong>' + esc(s.name) + "</strong></span></li>")].join("");
    const coords = (p.telephone ? '<a href="' + esc(telHref(p.telephone)) + '">' + esc(p.telephone) + "</a>" : "") +
      (p.email ? '<a href="mailto:' + esc(p.email) + '">' + esc(p.email) + "</a>" : "");
    return head + '<article class="card serv-card"><div class="who">' + (photoFor(p) ? '<button type="button" class="avatar-btn" data-zoom="' + i + '" aria-label="Agrandir la photo de ' + esc(fullName(p)) + '">' +
        '<img class="avatar photo" src="' + esc(photoFor(p)) + '" alt="" loading="lazy"></button>'
      : '<div class="avatar" aria-hidden="true">' + esc(initials(p).toUpperCase()) + "</div>") +
      '<h3 class="name"><span class="nom">' + esc(nomAff(p.nom)) + '</span><span class="prenom">' + esc(prenomAff(p)) + "</span></h3>" +
      "</div>" +
      (roles ? '<ul class="roles">' + roles + "</ul>" : "") +
      // Coordonnées à gauche, bouton copier à droite, centré sur la hauteur du bloc (pas de bouton sans coordonnées)
      (coords ? '<div class="coords"><p class="lines">' + coords + '</p><button type="button" class="copy-ico" data-i="' + i + '" aria-label="Copier les coordonnées de ' +
        esc(fullName(p)) + '" title="Copier les coordonnées">' + COPY_ICON + "</button></div>" : "") + "</article>";
  }).join("");
}
// Téléphone : bouton « Filtrer par pôle » qui déplie ou replie les filtres (pôle choisi affiché à côté)
function filtCur(id, pole) { $(id).parentNode.querySelector(".filt-cur").textContent = pole ? "· " + pole : ""; }
for (const t of document.querySelectorAll(".filt-toggle")) {
  const bar = t.closest(".fgroup");
  const setOpen = open => { bar.classList.toggle("open", open); t.setAttribute("aria-expanded", String(open)); };
  t.addEventListener("click", () => setOpen(!bar.classList.contains("open")));
  // Un pôle choisi : les filtres se replient (le pôle reste affiché dans le bouton)
  // (à la capture : sur Propositions, le filtre cliqué est aussitôt reconstruit et sort de la page)
  // Choix multiple (annuaire des leaders) : les filtres restent ouverts pour cocher plusieurs pastilles
  bar.addEventListener("click", e => { if (e.target.closest(".filters .chip") && !bar.dataset.multi) setOpen(false); }, true);
}
// Annuaire des leaders : filtres en liste déroulante à cases à cocher (choix multiple), sous leur bouton
function ddList(items, set) {
  return items.map(([v, label, c, n]) => '<label class="opt" style="--c:' + c + '"><input type="checkbox" value="' + esc(v) + '"' + (set.has(v) ? " checked" : "") + ">" +
    '<span class="dot"></span><span class="nm">' + esc(label) + '</span><span class="n">' + n + "</span></label>").join("") +
    '<div class="dd-foot"><button type="button" class="dd-clear"' + (set.size ? "" : " disabled") + '>Tout effacer</button><button type="button" class="dd-ok">OK</button></div>';
}
// Bouton : le nom s'il n'y a qu'un choix, sinon leur nombre
function servCur(id, names) {
  const t = $(id).parentNode;
  t.querySelector(".filt-cur").textContent = names.length === 1 ? "· " + names[0] : "";
  t.querySelector(".filt-n").textContent = names.length > 1 ? names.length : "";
  t.querySelector(".filt-toggle").title = names.join(", ");
}
function ddOpen(g, open) {
  g.classList.toggle("open", open);
  const t = g.querySelector(".filt-toggle"), list = g.querySelector(".filters");
  t.setAttribute("aria-expanded", String(open));
  // Ordinateur : la liste tient dans la fenêtre (elle défile, son pied « Tout effacer / OK » reste visible)
  list.style.maxHeight = open && getComputedStyle(list).position === "absolute"
    ? Math.max(160, Math.min(420, innerHeight - t.getBoundingClientRect().bottom - 20)) + "px" : "";
}
for (const [id, set, draw] of [["sfilters", servPoles, () => renderServ()], ["sstaff", servStaffs, () => renderServ()], ["cfilters", contactFilter, () => renderAdmin()]]) {
  const list = $(id), g = list.parentNode;
  list.addEventListener("change", e => {
    const v = e.target.value;
    if (e.target.checked) set.add(v); else set.delete(v);
    draw();
    list.querySelector('input[value="' + CSS.escape(v) + '"]')?.focus();
  });
  list.addEventListener("click", e => {
    if (e.target.closest(".dd-clear")) { set.clear(); draw(); list.querySelector("input")?.focus(); }
    else if (e.target.closest(".dd-ok")) { ddOpen(g, false); g.querySelector(".filt-toggle").focus(); }
  });
  // Ouvrir une liste referme l'autre
  g.querySelector(".filt-toggle").addEventListener("click", () => {
    for (const o of document.querySelectorAll(".fgroup.dd.open")) if (o !== g) ddOpen(o, false);
    ddOpen(g, g.classList.contains("open"));
  });
}
// Clic à côté ou Échap : la liste se referme
document.addEventListener("click", e => { if (!e.target.isConnected) return; for (const g of document.querySelectorAll(".fgroup.dd.open")) if (!g.contains(e.target)) ddOpen(g, false); });
document.addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  for (const g of document.querySelectorAll(".fgroup.dd.open")) { ddOpen(g, false); g.querySelector(".filt-toggle").focus(); }
});
$("sq").addEventListener("input", e => { servTerms = norm(e.target.value).split(/\s+/).filter(Boolean); renderServ(); });

let searchTimer, searchSeq = 0;
$("q").addEventListener("input", e => {
  const q = e.target.value;
  terms = norm(q).split(/\s+/).filter(Boolean);
  render();
  clearTimeout(searchTimer);
  const seq = ++searchSeq;
  if (terms.join("").length < 2) { nameHits = { services: new Set(), poles: new Set() }; return render(); }
  searchTimer = setTimeout(async () => {
    const rows = await api.searchPeople(q).catch(() => []);
    if (seq !== searchSeq) return; // une frappe plus récente a eu lieu entre-temps
    nameHits = { services: new Set(rows.map(r => r.service_id).filter(Boolean)), poles: new Set(rows.map(r => r.pole_id).filter(Boolean)) };
    render();
  }, 150);
});

async function loadPublic() {
  const data = await api.loadPublic();
  poles = Object.fromEntries(data.poles.map(p => [p.name, { _id: p.id, name: p.name, ordre: p.ordre }]));
  const poleName = Object.fromEntries(data.poles.map(p => [p.id, p.name]));
  services = data.services.map(s => ({ _id: s.id, name: s.name, pole: poleName[s.pole_id] || "", description: s.description,
    ordre: s.ordre, nbContacts: s.nb_contacts, masque: !!s.masque, pourQui: s.pour_qui || "" }));
}

// Connexion : la bibliothèque Supabase n'est chargée que pour l'administration (ou une session existante)
function ensureAuth() { return authStarted ||= startAuth(); }
// Bouton officiel de Google (fenêtre par-dessus la page) ; s'il ne peut pas se charger, un message l'explique
let googleReady = null;
function setupGoogleButton() {
  if (googleReady || !api.googleButton) return;
  const fail = msg => { $("login-error").textContent = "La connexion a échoué : " + msg; $("login-error").hidden = false; };
  googleReady = api.googleButton($("gsi-btn"), fail).catch(() => { $("gsi-btn").hidden = true; $("gsi-error").hidden = false; });
}
// Connexion par code reçu par e-mail : adresse (vérifiée avant l'envoi), puis code à saisir
const CODE_LEN = window.ANNUAIRE_CONFIG?.codeLength || 6;
const RESEND_DELAY = 60; // secondes avant de pouvoir redemander un code (limite de Supabase)
let otpEmail = "", otpTimer = null;
const loginMsg = (id, text) => {
  for (const k of ["login-error", "login-ok"]) $(k).hidden = true;
  if (text) { $(id).textContent = text; $(id).hidden = false; }
};
function otpStep(code) {
  $("otp-email-form").hidden = code;
  $("otp-code-form").hidden = !code;
  if (!code) otpNouveau = false;
  $("login-title").textContent = code && otpNouveau ? "Créer un compte" : "Connexion ou création d'un compte";
  $("otp-verify").textContent = code && otpNouveau ? "Vérifier" : "Se connecter";
  // Saisie du code : sans le choix Google (comme dans la maquette) ; création d'un compte : titre du haut aussi
  $("login-or").hidden = code; $("gsi-zone").hidden = code;
  if (code) $("entr-accroche").hidden = true; // l'accroche de l'Entraide laisse la place au code
  if (code && otpNouveau) $("h1").textContent = "Créer un compte"; else if (!code) route();
  $("otp-code").classList.remove("bad");
  $("otp-email").classList.remove("bad");
  if (code) { $("otp-to").textContent = otpEmail; $("otp-code").value = ""; $("otp-code").focus(); }
  else { clearInterval(otpTimer); $("otp-email").focus(); }
}
function resendCountdown() {
  let left = RESEND_DELAY;
  const b = $("otp-resend"), tick = () => {
    b.disabled = left > 0;
    b.textContent = left > 0 ? "Renvoyer le code (dans " + left + " s)" : "Renvoyer le code";
    if (left-- <= 0) clearInterval(otpTimer);
  };
  clearInterval(otpTimer);
  tick();
  otpTimer = setInterval(tick, 1000);
}
const sendError = err => /rate|too many|429|seconds/i.test(err?.message || "") || err?.status === 429
  ? "Trop de demandes de code d'affilée. Patientez une minute, puis réessayez."
  : "L'envoi du code a échoué. Vérifiez votre connexion et réessayez. (" + (err?.message || err) + ")";
async function sendCode(again) {
  const btn = again ? $("otp-resend") : $("otp-send");
  btn.disabled = true;
  try {
    await api.sendCode(otpEmail);
    if (again) loginMsg("login-ok", "Nouveau code envoyé à " + otpEmail + ". Seul le dernier code reçu fonctionne.");
    else { loginMsg(); otpStep(true); }
    if (again) { $("otp-code").value = ""; $("otp-code").focus(); }
    resendCountdown();
  } catch (err) {
    loginMsg("login-error", sendError(err));
    btn.disabled = false;
  } finally { if (!again) btn.disabled = false; }
}
$("otp-email-form").addEventListener("submit", async e => {
  e.preventDefault();
  const email = $("otp-email").value.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    $("otp-email").classList.add("bad");
    loginMsg("login-error", "Saisissez une adresse e-mail complète, par exemple prenom.nom@exemple.fr.");
    return $("otp-email").focus();
  }
  // Adresse connue : code de connexion ; inconnue : code de création du compte (profil à remplir ensuite)
  $("otp-send").disabled = true;
  let ok;
  try { ok = await api.canSignIn(email); }
  catch (err) { $("otp-send").disabled = false; return loginMsg("login-error", sendError(err)); }
  otpNouveau = !ok;
  otpEmail = email;
  await sendCode(false);
});
$("otp-email").addEventListener("input", () => $("otp-email").classList.remove("bad"));
let verifying = false;
async function verifyCode() {
  const code = $("otp-code").value;
  if (verifying) return;
  if (code.length < CODE_LEN) { loginMsg("login-error", "Le code reçu par e-mail compte " + CODE_LEN + " chiffres."); return $("otp-code").focus(); }
  verifying = true; $("otp-verify").disabled = true;
  try { await api.verifyCode(otpEmail, code); loginMsg(); }
  catch {
    $("otp-code").classList.add("bad");
    loginMsg("login-error", "Ce code est incorrect ou a expiré. Vérifiez le dernier e-mail reçu, ou demandez un nouveau code.");
    $("otp-code").select();
  } finally { verifying = false; $("otp-verify").disabled = false; }
}
$("otp-code-form").addEventListener("submit", e => { e.preventDefault(); verifyCode(); });
$("otp-code").addEventListener("input", () => {
  const el = $("otp-code"), v = el.value.replace(/\D/g, "").slice(0, CODE_LEN);
  if (v !== el.value) el.value = v;
  el.classList.remove("bad");
  if (v.length === CODE_LEN) verifyCode(); // connexion dès le dernier chiffre
});
$("otp-change").addEventListener("click", () => { loginMsg(); otpStep(false); });
$("otp-resend").addEventListener("click", () => sendCode(true));
// Après une déconnexion, l'écran de connexion repart de l'adresse
function resetOtp() { clearInterval(otpTimer); otpNouveau = false; $("login-or").hidden = $("gsi-zone").hidden = false; $("login-title").textContent = "Connexion ou création d'un compte"; $("otp-verify").textContent = "Se connecter"; $("otp-email-form").hidden = false; $("otp-code-form").hidden = true; $("otp-code").value = ""; loginMsg(); }

// Bouton « Se connecter » de l'e-mail : ?connexion=<empreinte du code>, retirée aussitôt de l'adresse.
// Une messagerie qui « visite » le lien pour l'analyser n'exécute pas la page : le code reste valable.
const linkToken = new URLSearchParams(location.search).get("connexion");
if (linkToken) history.replaceState(null, "", location.pathname + (location.hash || "#leaders"));
async function verifyLink(token) {
  if (session) return; // déjà connecté
  loginMsg("login-ok", "Connexion en cours…");
  try { await api.verifyLink(token); loginMsg(); }
  catch { loginMsg("login-error", "Ce lien de connexion a expiré ou a déjà servi. Demandez un nouveau code ci-dessous."); }
}

async function startAuth() {
  const s = await api.session().catch(() => null);
  // Retour de Google : en cas d'échec, Supabase renvoie l'erreur dans l'adresse (?error_description=…)
  const params = new URLSearchParams(location.search + "&" + location.hash.replace(/^#/, ""));
  const authError = params.get("error_description") || params.get("error");
  if (authError) {
    history.replaceState(null, "", location.pathname);
    $("login-error").textContent = "La connexion a échoué : " + authError;
    $("login-error").hidden = false;
  }
  if (authError) location.hash = "admin";
  authLoaded = true;
  setupGoogleButton();
  await onSession(s);
  if (canLeaders) render(); // l'annuaire n'est reconstruit que si les données d'administration changent l'affichage
  api.onAuth(async s2 => { if ((s2?.user?.id || null) !== (session?.user?.id || null)) { await onSession(s2); render(); } });
  if (linkToken) await verifyLink(linkToken);
}

(async () => {
  status("Chargement…");
  route(); // onglet actif et vue dès le chargement, même sans connexion
  if (!api.authNeeded || api.authNeeded()) ensureAuth();
  try { await loadPublic(); render(); renderServ(); }
  catch { status("Impossible de charger l'annuaire pour le moment. Merci de réessayer plus tard."); }
})();
