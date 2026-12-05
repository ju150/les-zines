import { describe, expect, it } from 'vitest';
import { WARN_DAYS, assessDomain } from '../scripts/domain-check.mjs';

// Une réponse RDAP du registre des .fr, réduite à ce que le contrôle lit.
const rdap = (status: string[], expiration?: string) => ({
  status,
  events: [
    { eventAction: 'registration', eventDate: '2011-12-03T16:44:37Z' },
    ...(expiration ? [{ eventAction: 'expiration', eventDate: expiration }] : []),
  ],
});
const NOW = new Date('2026-12-05T12:00:00Z');

describe('assessDomain', () => {
  it('ne signale rien pour un domaine actif dont l’échéance est lointaine', () => {
    const result = assessDomain(rdap(['active'], '2027-12-03T16:44:37Z'), NOW);
    expect(result.problems).toEqual([]);
    expect(result.daysLeft).toBe(363);
  });

  it('alerte sur la suspension posée par OVH le 4 décembre 2026, même avec une échéance repoussée', () => {
    // La réponse réelle du registre ce jour-là : renouvelé d'office, mais suspendu.
    const result = assessDomain(rdap(['client delete prohibited', 'client hold', 'auto renew period'], '2027-12-03T16:44:37Z'), NOW);
    expect(result.problems).toHaveLength(1);
    expect(result.problems[0]).toContain('client hold');
    expect(result.problems[0]).toContain('OVH');
  });

  it('ne prend pas « auto renew period » seul pour une suspension', () => {
    expect(assessDomain(rdap(['client delete prohibited', 'auto renew period'], '2027-12-03T16:44:37Z'), NOW).problems).toEqual([]);
  });

  it(`alerte à ${WARN_DAYS} jours de l’échéance, pas avant`, () => {
    const at = (days: number) => new Date(NOW.getTime() + days * 86_400_000 + 3_600_000).toISOString();
    expect(assessDomain(rdap(['active'], at(WARN_DAYS + 1)), NOW).problems).toEqual([]);
    const soon = assessDomain(rdap(['active'], at(WARN_DAYS)), NOW);
    expect(soon.problems).toHaveLength(1);
    expect(soon.problems[0]).toContain(`dans ${WARN_DAYS} jours`);
  });

  it('dit que l’échéance est dépassée quand elle l’est', () => {
    const result = assessDomain(rdap(['active'], '2026-12-03T16:44:37Z'), NOW);
    expect(result.problems[0]).toContain('dépassée depuis 2 jours');
    expect(result.problems[0]).toContain('3 décembre 2026');
  });

  it('signale une suppression en cours', () => {
    expect(assessDomain(rdap(['redemption period'], '2026-12-03T16:44:37Z'), NOW).problems[0]).toContain('redemption period');
  });

  it('échoue franchement quand la réponse n’a plus la forme attendue, plutôt que de se taire', () => {
    expect(assessDomain(rdap(['active']), NOW).problems[0]).toContain('pas de date d’échéance lisible');
    expect(assessDomain({}, NOW).problems).toHaveLength(1);
  });
});
