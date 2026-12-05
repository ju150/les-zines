// Contrôle du nom de domaine leszines.fr auprès du registre des .fr (AFNIC).
//
// Pourquoi : le 4 décembre 2026, au lendemain de son échéance annuelle (le 3 décembre), OVH a
// suspendu le domaine faute de renouvellement payé. Le domaine a disparu du DNS, et avec lui le
// site, le formulaire de réservation et la messagerie contact@leszines.fr. Les rappels d'OVH
// partent vers l'adresse du compte OVH, que personne ne surveillait ; la surveillance horaire,
// elle, n'a vu la panne qu'une fois le site tombé.
//
// Ce contrôle prévient AVANT : il échoue (donc GitHub envoie un e-mail) dès que l'échéance est
// à 30 jours ou moins, et dès que le registre affiche une suspension ou une suppression en
// cours. Lancé chaque lundi par .github/workflows/domaine.yml ; à la main : `npm run domaine`.
//
// Source : l'interface RDAP du registre, publique et sans clé (https://rdap.nic.fr/).
import { pathToFileURL } from 'node:url';

export const DOMAIN = 'leszines.fr';
export const WARN_DAYS = 30;
const RDAP_URL = `https://rdap.nic.fr/domain/${DOMAIN}`;

// Statuts qui veulent dire « le domaine n'est plus publié, ou va disparaître ». Un « auto renew
// period » seul n'en fait pas partie : il suit chaque renouvellement d'office par le registre.
const BLOCKING = /hold|redemption|pending delete|inactive/i;

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const frDate = (d) => `${d.getUTCDate() === 1 ? '1er' : d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
const plural = (n, word) => `${n} ${word}${Math.abs(n) > 1 ? 's' : ''}`;

/**
 * Lit la réponse RDAP du registre. Fonction pure, testée dans tests/domain.test.ts.
 * @param {{ status?: string[], events?: { eventAction: string, eventDate: string }[] }} rdap
 * @param {Date} now
 * @returns {{ statuses: string[], expiry: Date | null, daysLeft: number | null, problems: string[] }}
 */
export function assessDomain(rdap, now = new Date()) {
  const statuses = Array.isArray(rdap?.status) ? rdap.status : [];
  const event = (Array.isArray(rdap?.events) ? rdap.events : []).find((e) => e?.eventAction === 'expiration');
  const parsed = event ? new Date(event.eventDate) : null;
  const expiry = parsed && !Number.isNaN(parsed.getTime()) ? parsed : null;
  const daysLeft = expiry ? Math.floor((expiry.getTime() - now.getTime()) / 86_400_000) : null;
  const problems = [];

  const blocking = statuses.filter((s) => BLOCKING.test(s));
  if (blocking.length) {
    problems.push(
      `le registre affiche « ${blocking.join(', ')} » : le domaine est suspendu ou en cours de suppression, ` +
        'donc le site et la messagerie sont coupés. Se connecter au compte OVH qui détient le domaine et régler ' +
        'ce qu’il demande (en général le renouvellement).',
    );
  }
  if (!expiry) {
    problems.push('la réponse du registre ne donne pas de date d’échéance lisible : ce contrôle est à revoir.');
  } else if (daysLeft < 0) {
    problems.push(`l’échéance du ${frDate(expiry)} est dépassée depuis ${plural(-daysLeft, 'jour')} : renouveler le domaine chez OVH sans attendre.`);
  } else if (daysLeft <= WARN_DAYS) {
    problems.push(
      `échéance le ${frDate(expiry)}, dans ${plural(daysLeft, 'jour')}. Vérifier chez OVH que le renouvellement ` +
        'automatique est actif et que le moyen de paiement est valide ; sinon, renouveler à la main avant cette date.',
    );
  }
  return { statuses, expiry, daysLeft, problems };
}

async function fetchRdap() {
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(RDAP_URL, { headers: { Accept: 'application/rdap+json', 'User-Agent': 'villa-les-zines-domaine' } });
      if (res.ok) return await res.json();
      lastError = new Error(`le registre répond ${res.status}`);
    } catch (error) {
      lastError = error;
    }
    if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 20_000));
  }
  throw lastError;
}

async function main() {
  let rdap;
  try {
    rdap = await fetchRdap();
  } catch (error) {
    // Registre injoignable : panne passagère de leur côté, pas du nôtre. On ne réveille personne ;
    // une vraie coupure du site, elle, fait échouer la surveillance horaire.
    console.log(`::warning::Registre des .fr injoignable (${error.message}) : contrôle du domaine reporté à la semaine prochaine.`);
    return;
  }
  const { statuses, expiry, daysLeft, problems } = assessDomain(rdap);
  console.log(`Domaine ${DOMAIN} : échéance ${expiry ? `le ${frDate(expiry)} (dans ${plural(daysLeft, 'jour')})` : 'inconnue'} ; statut : ${statuses.join(', ') || 'aucun'}.`);
  if (problems.length) {
    for (const problem of problems) console.log(`::error::${DOMAIN} : ${problem}`);
    process.exitCode = 1;
  }
}

// Exécuté directement (pas importé par les tests).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
