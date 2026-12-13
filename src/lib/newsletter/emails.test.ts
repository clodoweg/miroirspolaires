import { describe, expect, it } from 'vitest';
import { buildAnnouncementEmail, buildConfirmationEmail, CONTACT_UNSUBSCRIBE_QUERY } from './emails';
import type { Publication } from './publications';

const PUBLICATION: Publication = {
    key: 'blog:2026/road-trip',
    kind: 'blog',
    title: 'Road <trip> & co',
    description: 'Une description',
    path: '/blog/2026/road-trip',
    date: '2026-05-22',
    imagePath: null,
};

describe('buildConfirmationEmail', () => {
    it('contient le lien de confirmation, échappé dans le HTML', () => {
        const email = buildConfirmationEmail('https://www.miroirspolaires.fr/newsletter/confirmer?token=a&b');
        expect(email.subject).toContain('Confirmez');
        expect(email.text).toContain('https://www.miroirspolaires.fr/newsletter/confirmer?token=a&b');
        expect(email.html).toContain('token=a&amp;b');
        expect(email.html).toContain('src="https://www.miroirspolaires.fr/images/email/logo-mp-blanc.png"');
    });

    it('annonce la désinscription en un clic et renvoie à la politique de confidentialité', () => {
        const email = buildConfirmationEmail('https://dev.miroirspolaires.fr/newsletter/confirmer?token=a');
        for (const body of [email.text, email.html]) {
            expect(body).toContain('désinscrire en un clic');
            expect(body).toContain('https://dev.miroirspolaires.fr/confidentialite#lettre-information');
        }
    });
});

describe('buildAnnouncementEmail', () => {
    it('annonce la publication avec la marque de désinscription de Resend par défaut', () => {
        const email = buildAnnouncementEmail(PUBLICATION, { siteUrl: 'https://www.miroirspolaires.fr/' });
        expect(email.subject).toBe('Nouvel article : Road <trip> & co');
        expect(email.html).toContain('Road &lt;trip&gt; &amp; co');
        expect(email.html).not.toContain('<trip>');
        expect(email.html).toContain(
            'href="https://www.miroirspolaires.fr/newsletter/desinscription?email={{{contact.email}}}&amp;jeton={{{contact.desinscription}}}"',
        );
        expect(email.html).toContain('https://www.miroirspolaires.fr/blog/2026/road-trip');
        expect(email.html.match(/<img /g)).toHaveLength(1);
        expect(email.html).toContain('src="https://www.miroirspolaires.fr/images/email/logo-mp-blanc.png"');
        expect(email.html).toContain('22 mai 2026');
        expect(email.html).toContain('https://www.miroirspolaires.fr/rss.xml');
        expect(email.text).toContain('Lire l’article : https://www.miroirspolaires.fr/blog/2026/road-trip');
        expect(email.text).toContain(
            `Se désinscrire : https://www.miroirspolaires.fr/newsletter/desinscription?${CONTACT_UNSUBSCRIBE_QUERY}`,
        );
    });

    it('ajoute l’image et un lien de désinscription personnalisé', () => {
        const email = buildAnnouncementEmail(
            { ...PUBLICATION, kind: 'astrophoto', description: '' },
            {
                siteUrl: 'https://www.miroirspolaires.fr',
                imageUrl: 'https://r2.example/web/a-w800.jpg',
                unsubscribeUrl: 'https://www.miroirspolaires.fr/newsletter?x=1&y=2',
                assetBaseUrl: 'https://dev.miroirspolaires.fr/',
            },
        );
        expect(email.subject.startsWith('Nouvelle astrophotographie')).toBe(true);
        expect(email.html).toContain('<img src="https://r2.example/web/a-w800.jpg"');
        expect(email.html).toContain('newsletter?x=1&amp;y=2');
        expect(email.html).not.toContain('{{{contact.');
        expect(email.html).toContain('src="https://dev.miroirspolaires.fr/images/email/logo-mp-blanc.png"');
    });

    it('tronque une longue description sur un mot', () => {
        const description = `${'mot '.repeat(150)}fin`;
        const email = buildAnnouncementEmail(
            { ...PUBLICATION, kind: 'video', description, date: 'inconnue' },
            { siteUrl: 'https://www.miroirspolaires.fr' },
        );
        expect(email.text).toMatch(/mot…/);
        expect(email.text).not.toContain('fin\n');
    });

    it('préfixe une image relative par le site qui sert le logo', () => {
        const email = buildAnnouncementEmail(
            { ...PUBLICATION, kind: 'video' },
            {
                siteUrl: 'https://www.miroirspolaires.fr',
                imageUrl: '/images/email/videos/a.jpg',
                assetBaseUrl: 'https://dev.miroirspolaires.fr',
            },
        );
        expect(email.html).toContain('<img src="https://dev.miroirspolaires.fr/images/email/videos/a.jpg"');
    });
});
