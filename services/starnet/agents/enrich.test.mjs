import test from 'node:test';
import assert from 'node:assert/strict';
import {
  completenessOf,
  estimateRevenue,
  extractEmployees,
  extractPublicFacts,
  extractRevenue,
} from './enrich.js';
import { isBlockedAddress } from './fetchPublic.js';
import { normalizeWebsite } from './registries.js';

const PAGE = `<!doctype html><html><head>
<title>Chocolaterie Exemple — tablettes et coffrets</title>
<meta property="og:description" content="Chocolaterie artisanale à Lyon depuis 1998." />
<meta property="og:site_name" content="Chocolaterie Exemple" />
<script type="application/ld+json">
{"@context":"https://schema.org","@type":"Store","name":"Chocolaterie Exemple",
"telephone":"+33 4 78 00 00 00","email":"contact@exemple-chocolat.fr",
"address":{"@type":"PostalAddress","streetAddress":"12 rue des Fleurs","postalCode":"69002","addressLocality":"Lyon"},
"makesOffer":[{"@type":"Offer","itemOffered":{"@type":"Product","name":"Tablette grand cru 70%"},"price":"6.50","priceCurrency":"EUR"}]}
</script>
</head><body>
<a href="mailto:hello@exemple-chocolat.fr">écrivez-nous</a>
<a href="tel:+33478000001">appeler</a>
<a href="https://www.linkedin.com/company/chocolaterie-exemple/">LinkedIn</a>
<a href="https://www.instagram.com/chocolaterie.exemple/">Instagram</a>
<a href="https://facebook.com/sharer/sharer.php?u=x">partager</a>
<nav><a href="/produits">Nos produits</a><a href="/boutique">Boutique</a></nav>
<p>L'équipe compte 24 salariés et réalise un chiffre d'affaires de 3,2 M€ par an.</p>
</body></html>`;

test('a page yields contacts, socials, address and structured products', () => {
  const facts = extractPublicFacts(PAGE, 'https://exemple-chocolat.fr');
  assert.deepEqual(facts.emails.sort(), [
    'contact@exemple-chocolat.fr',
    'hello@exemple-chocolat.fr',
  ]);
  assert.ok(facts.phones.includes('+33478000000'));
  assert.equal(
    facts.socials.linkedin,
    'https://www.linkedin.com/company/chocolaterie-exemple',
  );
  assert.equal(
    facts.socials.instagram,
    'https://www.instagram.com/chocolaterie.exemple',
  );
  assert.equal(facts.socials.facebook, null, 'a share link is not a page');
  assert.match(facts.address, /Lyon/);
  assert.ok(facts.products.includes('Tablette grand cru 70%'));
  assert.deepEqual(facts.prices[0], { value: '6.50', currency: 'EUR' });
  assert.ok(facts.navLabels.includes('Nos produits'));
});

test('a broken JSON-LD block does not discard the rest of the page', () => {
  const facts = extractPublicFacts(
    `<title>X</title><script type="application/ld+json">{oops</script>
     <script type="application/ld+json">{"@type":"Organization","name":"X"}</script>
     <a href="mailto:a@b.co">mail</a>`,
  );
  assert.deepEqual(facts.emails, ['a@b.co']);
  assert.equal(facts.title, 'X');
});

test('reported revenue and staff are read with their unit', () => {
  assert.deepEqual(extractRevenue("chiffre d'affaires de 12,5 M€ en 2025"), {
    value: 12_500_000,
    currency: 'EUR',
  });
  assert.equal(extractRevenue('aucun chiffre ici'), null);
  assert.equal(extractEmployees('une équipe de 130 personnes'), 130);
  assert.equal(extractEmployees('no numbers'), null);
});

test('the revenue estimate is labelled by the caller, never by the ratio', () => {
  assert.equal(estimateRevenue('food', 10), 10 * 150_000);
  assert.equal(estimateRevenue('food', null), null);
});

test('completeness counts what a commercial reader needs', () => {
  const sparse = completenessOf({ name: 'A' });
  const full = completenessOf({
    name: 'A',
    country: 'FR',
    city: 'Lyon',
    address: '1 rue',
    lat: 1,
    lon: 2,
    website: 'https://a.fr',
    phone: '1',
    email: 'a@b.co',
    linkedin: 'https://linkedin.com/company/a',
    products: 'x',
    employees: 10,
    revenue: 1000,
    description: 'd',
    director: 'e',
  });
  assert.ok(sparse < 20);
  assert.equal(full, 100);
});

test('the fetch guard refuses loopback, private and link-local targets', () => {
  assert.equal(isBlockedAddress('127.0.0.1'), 'loopback');
  assert.equal(isBlockedAddress('10.1.2.3'), 'private');
  assert.equal(isBlockedAddress('192.168.1.10'), 'private');
  assert.equal(isBlockedAddress('169.254.169.254'), 'link-local');
  assert.equal(isBlockedAddress('::1'), 'loopback');
  assert.equal(isBlockedAddress('fd00::1'), 'unique local');
  assert.equal(isBlockedAddress('93.184.216.34'), null);
});

test('websites are normalized to http(s) or dropped', () => {
  assert.equal(normalizeWebsite('exemple.fr'), 'https://exemple.fr');
  assert.equal(normalizeWebsite('http://exemple.fr/'), 'http://exemple.fr');
  assert.equal(normalizeWebsite('javascript:alert(1)'), null);
  assert.equal(normalizeWebsite(''), null);
});
