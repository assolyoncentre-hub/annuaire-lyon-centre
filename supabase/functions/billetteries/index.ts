// Tableau de bord des billetteries (onglet « Billetteries ») : lit les événements de l'association
// dans HelloAsso (API v5) et renvoie leurs chiffres. Lecture seule : aucune requête ne modifie quoi que ce soit chez HelloAsso.
// Réservé au droit « billetteries » (colonne « billetteries » de la table acces, vérifiée par la base avec la session de l'appelant).
// Clés HelloAsso dans les secrets de la fonction : HELLOASSO_CLIENT_ID, HELLOASSO_CLIENT_SECRET (jamais dans le code),
// et HELLOASSO_ORGANISATION (identifiant de l'association dans ses adresses HelloAsso, par défaut association-lyon-centre).
// Copie de référence : supabase/functions/billetteries/index.ts du dépôt, déployée avec l'outil du connecteur Supabase.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const HA = "https://api.helloasso.com";
const UA = "AnnuaireLyonCentre-Billetteries/1.0";
// Seules les billetteries de la Conférence Lyon Centre sont affichées (titre, majuscules et accents ignorés)
const RETENUE = (f: any) => /conference lyon centre/.test(String(f.title || f.privateTitle || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase());
const MAX_PAGES = 50;                        // 5 000 lignes par billetterie au plus

// Jeton HelloAsso gardé tant que la fonction reste chaude (il dure 30 minutes)
let jeton: { valeur: string; fin: number } | null = null;
async function jetonHelloAsso(id: string, secret: string) {
  if (jeton && jeton.fin > Date.now()) return jeton.valeur;
  const r = await fetch(HA + "/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", accept: "application/json", "User-Agent": UA },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: id, client_secret: secret }),
  });
  if (!r.ok) {
    // Réponse de HelloAsso dans le journal de la fonction (jamais les clés), pour le diagnostic
    console.error("jeton HelloAsso :", r.status, (await r.text()).replace(/\s+/g, " ").slice(0, 300));
    throw Object.assign(new Error("HelloAsso refuse les clés API (" + r.status + ")."), { cles: r.status === 400 || r.status === 401 });
  }
  const d = await r.json();
  jeton = { valeur: d.access_token, fin: Date.now() + (Number(d.expires_in || 1800) - 60) * 1000 };
  return jeton.valeur;
}

// Lecture (GET seulement) ; toutes les pages d'une liste
async function lire(chemin: string, t: string) {
  const r = await fetch(HA + "/v5" + chemin, { headers: { Authorization: "Bearer " + t, accept: "application/json", "User-Agent": UA } });
  if (!r.ok) throw Object.assign(new Error("HelloAsso " + r.status + " sur " + chemin.split("?")[0]), { status: r.status });
  return r.json();
}
async function toutLire(chemin: string, t: string) {
  const tout: any[] = [];
  let suite = "";
  for (let p = 0; p < MAX_PAGES; p++) {
    const d = await lire(chemin + (chemin.includes("?") ? "&" : "?") + "pageSize=100" + (suite ? "&continuationToken=" + encodeURIComponent(suite) : ""), t);
    const lot = d.data || [];
    tout.push(...lot);
    suite = d.pagination?.continuationToken || "";
    if (lot.length < 100 || !suite) break;
  }
  return tout;
}

const ETATS: Record<string, string> = { Public: "publiee", Private: "privee", Draft: "brouillon", Disabled: "desactivee", Deleted: "supprimee" };
const billetterie = (f: any) => ({
  slug: f.formSlug, titre: f.title || f.privateTitle || f.formSlug, etat: ETATS[f.state] || String(f.state || "").toLowerCase(),
  debut: f.startDate || null, fin: f.endDate || null, url: f.url || null,
});
// Une ligne par billet (ou don) : participant, tarif, montant (options comprises), payeur
const ligne = (i: any) => ({
  id: i.id,
  type: i.type === "Donation" ? "don" : "billet",
  etat: i.state === "Processed" ? "paye" : i.state === "Registered" ? "inscrit" : i.state === "Canceled" ? "annule" : "inconnu",
  tarif: i.name || "",
  prenom: i.user?.firstName || "", nom: i.user?.lastName || "",
  montant: (i.amount || 0) + (i.options || []).reduce((s: number, o: any) => s + (o.amount || 0), 0),
  options: (i.options || []).map((o: any) => ({ nom: o.name || "", montant: o.amount || 0 })),
  champs: (i.customFields || []).filter((c: any) => c.answer).map((c: any) => ({ nom: c.name || "", reponse: String(c.answer) })),
  payeur: { prenom: i.payer?.firstName || "", nom: i.payer?.lastName || "", email: i.payer?.email || "" },
  commande: i.order?.id || null, le: i.order?.date || null,
  code: i.discount?.code || null,
});
// Chiffres d'une billetterie (en centimes) : billets et dons valides, commandes, montant
function chiffres(lignes: ReturnType<typeof ligne>[]) {
  const v = lignes.filter((l) => l.etat === "paye" || l.etat === "inscrit");
  const billets = v.filter((l) => l.type === "billet"), dons = v.filter((l) => l.type === "don");
  return {
    billets: billets.length,
    commandes: new Set(v.map((l) => l.commande)).size,
    montant: billets.reduce((s, l) => s + l.montant, 0),
    dons: dons.reduce((s, l) => s + l.montant, 0),
    annules: lignes.filter((l) => l.etat === "annule").length,
    derniere: v.reduce((m: string | null, l) => (l.le && (!m || l.le > m) ? l.le : m), null),
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ erreur: "Méthode non autorisée." }, 405);

  // Droit « billetteries » seulement : la base répond avec la session de l'appelant
  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return json({ erreur: "Connexion requise." }, 401);
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
  const { data: droit, error: errDroit } = await db.rpc("mon_droit_billetteries");
  if (errDroit || droit !== true) return json({ erreur: "Accès réservé." }, 403);

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { /* corps vide : liste */ }

  const id = Deno.env.get("HELLOASSO_CLIENT_ID"), secret = Deno.env.get("HELLOASSO_CLIENT_SECRET");
  const org = Deno.env.get("HELLOASSO_ORGANISATION") || "association-lyon-centre";
  if (!id || !secret) return json({ erreur: "Les clés API HelloAsso ne sont pas encore enregistrées.", nonConfigure: true }, 503);

  try {
    const t = await jetonHelloAsso(id, secret);
    const base = "/organizations/" + encodeURIComponent(org);
    const slug = String(body.slug || "").trim();

    if (!slug) {
      // Liste : toutes les billetteries (formulaires « Event »), avec leurs chiffres
      const forms = (await toutLire(base + "/forms?formTypes=Event", t)).filter((f: any) => f.state !== "Deleted" && RETENUE(f));
      const billetteries = await Promise.all(forms.map(async (f: any) => {
        const items = await toutLire(base + "/forms/Event/" + encodeURIComponent(f.formSlug) + "/items?withDetails=true", t).catch(() => null);
        return { ...billetterie(f), ...(items ? chiffres(items.map(ligne)) : { erreur: true }) };
      }));
      return json({ organisation: org, billetteries, lu_le: new Date().toISOString() });
    }

    // Détail d'une billetterie : informations publiques, tarifs, participants
    const chemin = base + "/forms/Event/" + encodeURIComponent(slug);
    const [pub, items] = await Promise.all([lire(chemin + "/public", t).catch(() => null), toutLire(chemin + "/items?withDetails=true", t)]);
    const forms = pub ? [] : await toutLire(base + "/forms?formTypes=Event", t);
    const f = pub || forms.find((x: any) => x.formSlug === slug);
    if (!f || !RETENUE(f)) return json({ erreur: "Billetterie introuvable." }, 404);
    const lignes = items.map(ligne);
    const p = pub?.place;
    return json({
      organisation: org,
      billetterie: {
        ...billetterie(f), ...chiffres(lignes),
        lieu: p ? [p.name, p.address, [p.zipCode, p.city].filter(Boolean).join(" ")].filter(Boolean).join(", ") : null,
        vente_debut: pub?.saleStartDate || null, vente_fin: pub?.saleEndDate || null,
        tarifs: (pub?.tiers || []).map((x: any) => ({ id: x.id, nom: x.label || "", prix: x.price || 0, libre: !!x.minAmount, type: x.tierType === "Donation" ? "don" : "billet" })),
      },
      lignes,
      lu_le: new Date().toISOString(),
    });
  } catch (e) {
    const err = e as Error & { cles?: boolean; status?: number };
    console.error("billetteries :", err.message);
    return json({ erreur: err.cles ? "HelloAsso refuse les clés API enregistrées. Vérifiez-les dans les secrets de la fonction." : "HelloAsso ne répond pas comme prévu (" + err.message + ")", nonConfigure: !!err.cles }, 502);
  }
});
