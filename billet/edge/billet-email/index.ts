// [module billet] Fonction Edge « billet-email » : e-mail de confirmation d'une commande, avec le billet PDF de chaque
// participant nommé en pièce jointe, envoyé une seule fois par commande confirmée (billet_envoi_reserver / _resultat).
// Déployée sans vérification de session (verify_jwt désactivé) : appelée avec le lien secret de la commande,
//   POST { jeton, page } → { envoye } ; page : adresse de la page d'achat (sans elle, celle de la production).
// Appelée par billet-paiement quand le paiement est confirmé (page reprise de l'adresse de retour Stripe) et par la page
// d'achat après une commande gratuite. Une commande déjà envoyée, en cours d'envoi ou pas confirmée n'est pas renvoyée.
// Hors production (page qui n'est pas celle de la production : poste local, version de test), l'e-mail part à l'adresse
// du secret BILLET_EMAIL_TEST, objet préfixé « [TEST] », avec le vrai destinataire rappelé ; sans ce secret, rien ne part.
// Billets dessinés par billet-pdf-dessin.js (déployé avec cette fonction, copie conforme de billet/billet-pdf-dessin.js),
// polices lues sur le site publié (billet/polices), sans les icônes des options (pas de canvas ici).
// Secrets (Supabase, Edge Functions, Secrets ; jamais dans le code) : BREVO_API_KEY et EXPEDITEUR_EMAIL (communs avec
// envoyer-message), BILLET_EMAIL_TEST. Copie de référence : billet/edge/billet-email/index.ts.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import { jsPDF } from "npm:jspdf@4.2.1";
import qrcode from "npm:qrcode-generator@2.0.4";
import { encodeBase64 } from "jsr:@std/encoding@1/base64";
import "./billet-pdf-dessin.js";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
// Page d'achat de la production : seule adresse d'où les e-mails partent aux vrais acheteurs
const SITE = "https://assolyoncentre-hub.github.io/annuaire-lyon-centre/";
const PROD = SITE + "billet/";
const TZ = "Europe/Paris";
const BLEU = "#0060aa";

const db = () => createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
async function rpc(name: string, args: Record<string, unknown>) {
  const { data, error } = await db().rpc(name, args);
  if (error) throw new Error(error.message);
  return data;
}

// Polices du billet (base64), lues une fois sur le site publié
const dessin = (globalThis as any).billetPdfDessin;
let polices: Promise<string[]> | null = null;
const lirePolices = () => polices ||= Promise.all(dessin.POLICES.map(async ([f]: string[]) => {
  const r = await fetch(PROD + "polices/" + f + ".js");
  if (!r.ok) throw new Error("Police " + f + " introuvable (" + r.status + ")");
  const m = (await r.text()).match(/= "([A-Za-z0-9+/=]+)"/);
  if (!m) throw new Error("Police " + f + " illisible");
  return m[1];
})).catch(e => { polices = null; throw e; });

// Textes
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const euros = (c: number) => (c / 100).toLocaleString("fr-FR", { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 }) + "\u00a0€";
const jourFmt = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: TZ });
const heureFmt = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: TZ });
const jourParis = (x: string) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(x));
function heure(x: string) {
  const [h, m] = heureFmt.format(new Date(x)).split(":").map(Number);
  return h || m ? h + " h" + (m ? " " + String(m).padStart(2, "0") : "") : "";
}
const jourLong = (x: string) => jourFmt.format(new Date(x)).replace(/ 1 /, " 1er ");
const jourHeure = (x: string) => jourLong(x) + (heure(x) ? " à " + heure(x) : "");
const majuscule = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
// Jours de la commande (comme la page de la commande) : ceux des formules commandées, sinon ceux de l'événement
function plages(d: any): { debut: string; fin: string | null }[] {
  const b = d.billetterie, vus = new Map();
  if (d.participants.length && d.participants.every((p: any) => p.dates?.length)) {
    d.participants.forEach((p: any) => p.dates.forEach((x: any) => x.debut && vus.set(x.debut, x)));
    return [...vus.values()].sort((x, y) => +new Date(x.debut) - +new Date(y.debut));
  }
  return b.duree !== "sans" && b.debut ? [{ debut: b.debut, fin: b.fin }] : [];
}
function plageTexte(p: { debut: string; fin: string | null }) {
  if (p.fin && jourParis(p.fin) !== jourParis(p.debut)) {
    const meme = jourParis(p.debut).slice(0, 4) === jourParis(p.fin).slice(0, 4);
    return "Du " + (meme ? jourHeure(p.debut).replace(/ \d{4}/, "") : jourHeure(p.debut)) + " au " + jourHeure(p.fin);
  }
  const a = heure(p.debut), z = p.fin ? heure(p.fin) : "";
  return majuscule(jourLong(p.debut)) + (a && z && z !== a ? ", de " + a + " à " + z : a ? ", à " + a : "");
}

// Billets PDF des participants nommés (rang parmi eux)
async function billets(d: any) {
  const nommes = d.participants.filter((p: any) => !p.sans_nom);
  if (!nommes.length) return [];
  const env = { jsPDF, qrcode, polices: await lirePolices() };
  const out = [];
  for (const [i, p] of nommes.entries()) {
    const x = { billetterie: d.billetterie, participant: p, commande: d.commande, rang: i + 1, total: nommes.length };
    const doc = await dessin.creer(env, x);
    out.push({ name: dessin.nomFichier(x), content: encodeBase64(new Uint8Array(doc.output("arraybuffer"))) });
  }
  return out;
}

function message(d: any, page: string, jeton: string, essai: string | null) {
  const b = d.billetterie, c = d.commande, couleur = /^#[0-9a-f]{6}$/i.test(b.couleur || "") ? b.couleur : BLEU;
  const nommes = d.participants.filter((p: any) => !p.sans_nom), suspendues = d.participants.length - nommes.length;
  const jours = plages(d).map(plageTexte);
  const lieu = [b.lieu_nom, b.lieu_adresse, [b.lieu_code_postal, b.lieu_ville].filter(Boolean).join(" ")].filter(Boolean);
  const lienCommande = page.split(/[?#]/)[0] + "?c=" + encodeURIComponent(jeton);
  const itineraire = lieu.length ? "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(lieu.join(", ")) : "";
  const prix = (p: any) => (p.montant_centimes || 0) + (p.options || []).reduce((t: number, o: any) => t + (o.montant_centimes || 0), 0);
  const ligneBillet = (p: any) => [p.formule, p.tarif].filter(Boolean).join(" · ") + (p.options?.length ? " + " + p.options.map((o: any) => o.nom).join(", ") : "");
  const sujet = (essai ? "[TEST] " : "") + (nommes.length ? (nommes.length > 1 ? "Vos billets" : "Votre billet") : "Votre commande") + " – " + b.nom;

  const P = 'style="margin:0 0 14px"';
  const titre = (t: string) => '<p style="margin:26px 0 10px;font:bold 12px/1.3 Arial,Helvetica,sans-serif;letter-spacing:.1em;text-transform:uppercase;color:' + couleur + '">' + esc(t) + "</p>";
  const carte = (contenu: string) => '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #dde5ee;border-radius:10px"><tr><td style="padding:16px 18px">' + contenu + "</td></tr></table>";
  const champ = (libelle: string, valeur: string) => '<p style="margin:0 0 4px;font:bold 11px/1.3 Arial,Helvetica,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#5b6b7c">' + esc(libelle) + '</p><p style="margin:0 0 14px">' + valeur + "</p>";
  const bouton = (href: string, texte: string) => '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="display:inline-table;margin:0 8px 8px 0"><tr><td style="background:' + couleur + ';border-radius:8px"><a href="' + esc(href) + '" style="display:inline-block;padding:12px 20px;font:bold 15px Arial,Helvetica,sans-serif;color:#ffffff;text-decoration:none;border-radius:8px">' + esc(texte) + "</a></td></tr></table>";

  const lignes = d.participants.map((p: any, i: number) => {
    const bord = i ? "padding:8px 0;border-top:1px solid #eef2f6;" : "padding:0 0 8px;";
    return '<tr><td style="' + bord + '">' +
      (p.sans_nom ? "<strong>Place suspendue</strong>" : "<strong>" + esc(p.prenom + " " + p.nom) + "</strong>") +
      '<br><span style="color:#5b6b7c;font-size:14px">' + esc(ligneBillet(p)) + '</span></td><td align="right" valign="top" style="' + bord + 'padding-left:16px;white-space:nowrap">' + esc(euros(prix(p))) + "</td></tr>";
  }).join("");
  const recap = [c.don_centimes ? ["Don à la paroisse", euros(c.don_centimes)] : null, c.reduction_centimes ? ["Réduction", "−" + euros(c.reduction_centimes)] : null,
    ["Total payé", euros(c.total_centimes)]].filter(Boolean) as string[][];

  const html = '<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(sujet) + "</title></head>" +
    '<body style="margin:0;padding:0;background:#f3f6fa"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f3f6fa"><tr><td align="center" style="padding:24px 12px">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.55;color:#14202c">' +
    // Bandeau : événement et thème, avec l'anneau de la page d'achat (.hero) ; sans dégradé CSS (Outlook), la couleur seule
    '<tr><td style="background:' + couleur + ' radial-gradient(circle at calc(100% - 90px) 50px, transparent 154px, rgba(255, 255, 255, .07) 154.5px 210px, transparent 210.5px) no-repeat;background-color:' + couleur + ';padding:24px 28px;color:#ffffff">' +
    '<p style="margin:0;font:bold 12px/1.3 Arial,Helvetica,sans-serif;letter-spacing:.08em;text-transform:uppercase;opacity:.9">' + esc(b.nom) + "</p>" +
    (b.presentation ? '<p style="margin:6px 0 0;font:bold 26px/1.15 Arial,Helvetica,sans-serif;text-transform:uppercase">' + esc(b.presentation) + "</p>" : "") +
    (b.sous_theme ? '<p style="margin:4px 0 0;font-size:15px;opacity:.9">' + esc(b.sous_theme) + "</p>" : "") + "</td></tr>" +
    '<tr><td style="padding:26px 28px 8px">' +
    (essai ? '<p style="margin:0 0 18px;padding:10px 14px;background:#fff6d6;border:1px solid #f0d77a;border-radius:8px;font-size:14px">Envoi de test : cet e-mail aurait été envoyé à <strong>' + esc(essai) + "</strong>.</p>" : "") +
    "<p " + P + ">Bonjour " + esc(c.payeur.prenom) + ",</p>" +
    "<p " + P + ">Merci pour votre commande n° " + esc(c.numero) + " : elle est confirmée.</p>" +
    (b.message_remerciement ? '<p style="margin:0 0 14px;white-space:pre-line">' + esc(b.message_remerciement) + "</p>" : "") +
    (nommes.length ? "<p " + P + ">" + (nommes.length > 1 ? "Vos " + nommes.length + " billets sont joints à cet e-mail, un PDF par personne. Présentez le QR code de chaque billet à l'entrée, sur votre téléphone ou imprimé."
      : "Votre billet est joint à cet e-mail. Présentez son QR code à l'entrée, sur votre téléphone ou imprimé.") + "</p>" : "") +
    (suspendues ? "<p " + P + ">" + (suspendues > 1 ? "Merci pour les " + suspendues + " places suspendues que vous offrez !" : "Merci pour la place suspendue que vous offrez !") + "</p>" : "") +
    titre("Votre commande") + carte('<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">' + lignes + "</table>" +
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:8px;border-top:1px solid #dde5ee">' +
      recap.map(([l, v], i) => {
        const total = i === recap.length - 1, don = l === "Don à la paroisse";
        const td = "padding:" + (total ? "8px 0 4px" : "4px 0") + ";" + (total ? "font-weight:bold;" : "") + (total && recap.length > 1 ? "border-top:1px solid #dde5ee;" : "") + (i === 0 ? "padding-top:12px;" : "");
        return '<tr><td style="' + td + (total ? "" : "color:#5b6b7c;") + (don ? "font-weight:bold;" : "") + '">' + esc(l) + '</td><td align="right" style="' + td + (don ? "font-weight:bold;" : "") + '">' + esc(v) + "</td></tr>";
      }).join("") + "</table>") +
    '<p style="margin:22px 0 8px">' + bouton(lienCommande, "Voir ma commande") + "</p>" +
    titre("Infos pratiques") + carte(
      (jours.length ? champ(jours.length > 1 ? "Dates" : "Date", jours.map(esc).join("<br>")) : "") +
      (lieu.length ? champ("Lieu", lieu.map(esc).join("<br>") + (itineraire ? '<br><a href="' + esc(itineraire) + '" style="color:' + couleur + '">Itinéraire</a>' : "")) : "") +
      (b.contact_email || b.contact_telephone ? champ("Contact", [b.contact_email ? '<a href="mailto:' + esc(b.contact_email) + '" style="color:' + couleur + '">' + esc(b.contact_email) + "</a>" : "", esc(b.contact_telephone || "")].filter(Boolean).join("<br>")) : "")) +
    "</td></tr>" +
    (b.contact_email || b.contact_telephone ? '<tr><td style="padding:16px 28px 24px;border-top:1px solid #eef2f6;font-size:13px;color:#5b6b7c">Une question ? ' +
      esc(b.contact_email || b.contact_telephone) + "</td></tr>" : "") +
    "</table></td></tr></table></body></html>";

  const texte = [
    essai ? "Envoi de test : cet e-mail aurait été envoyé à " + essai + ".\n" : "",
    "Bonjour " + c.payeur.prenom + ",", "",
    "Merci pour votre commande n° " + c.numero + " : elle est confirmée.",
    b.message_remerciement || "",
    nommes.length ? (nommes.length > 1 ? "Vos " + nommes.length + " billets sont joints à cet e-mail, un PDF par personne." : "Votre billet est joint à cet e-mail.") + " Présentez le QR code à l'entrée, sur votre téléphone ou imprimé." : "",
    "", "Votre commande :",
    ...d.participants.map((p: any) => "- " + (p.sans_nom ? "Place suspendue" : p.prenom + " " + p.nom) + " : " + ligneBillet(p) + " : " + euros(prix(p))),
    ...recap.map(([l, v]) => l + " : " + v),
    "", "Voir ma commande : " + lienCommande,
    "", jours.length ? (jours.length > 1 ? "Dates : " : "Date : ") + jours.join(" ; ") : "",
    lieu.length ? "Lieu : " + lieu.join(", ") : "",
    b.contact_email ? "Contact : " + b.contact_email : "",
  ].filter((l, i, a) => l !== "" || a[i - 1] !== "").join("\n");
  return { sujet, html, texte };
}

async function envoyer(jeton: string, page: string) {
  const d = await rpc("billet_envoi_reserver", { p_jeton: jeton });
  if (!d) return { envoye: false, deja: true };
  try {
    const cle = Deno.env.get("BREVO_API_KEY"), expediteur = Deno.env.get("EXPEDITEUR_EMAIL");
    if (!cle || !expediteur) throw new Error("Envoi d'e-mails non configuré (BREVO_API_KEY, EXPEDITEUR_EMAIL)");
    // Hors production : à l'adresse de test, jamais à l'acheteur
    const prod = page.startsWith(PROD);
    const test = Deno.env.get("BILLET_EMAIL_TEST");
    if (!prod && !test) throw new Error("Commande passée hors production et secret BILLET_EMAIL_TEST absent : rien n'est envoyé");
    const vrai = d.commande.payeur;
    const { sujet, html, texte } = message(d, page, jeton, prod ? null : vrai.email);
    const pieces = await billets(d);
    const r = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": cle, "Content-Type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        sender: { name: "Billetterie Église Lyon Centre", email: expediteur },
        to: [prod ? { email: vrai.email, name: (vrai.prenom + " " + vrai.nom).trim() } : { email: test }],
        ...(d.billetterie.contact_email ? { replyTo: { email: d.billetterie.contact_email } } : {}),
        subject: sujet, htmlContent: html, textContent: texte,
        ...(pieces.length ? { attachment: pieces } : {}),
      }),
    });
    if (!r.ok) throw new Error("Brevo " + r.status + " : " + (await r.text()).slice(0, 300));
    await rpc("billet_envoi_resultat", { p_jeton: jeton, p_erreur: null });
    return { envoye: true, essai: !prod };
  } catch (e) {
    const m = (e as Error).message;
    console.error("billet-email : commande n°", d.commande.numero, ":", m);
    await rpc("billet_envoi_resultat", { p_jeton: jeton, p_erreur: m }).catch(() => {});
    throw new Error("L'e-mail de confirmation n'a pas pu partir.");
  }
}

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);
  try {
    const { jeton, page } = await req.json();
    if (typeof jeton !== "string" || jeton.length < 32) return json({ error: "Commande introuvable." }, 404);
    return json(await envoyer(jeton, typeof page === "string" && /^https?:\/\//.test(page) ? page : PROD));
  } catch (e) {
    return json({ error: (e as Error).message }, 502);
  }
});
