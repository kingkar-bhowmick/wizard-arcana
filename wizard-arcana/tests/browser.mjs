// With npm start running, use node tests/browser.mjs. Chrome can be selected with CHROME_CHANNEL=chrome.
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { tsImport } from 'tsx/esm/api';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const E = await tsImport('../src/shared/engine.ts', import.meta.url);
const url = process.env.URL || 'http://localhost:3000';
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || undefined });
const screenshots = process.env.SCREENSHOTS;
const errors = [];
const manifest = JSON.parse(await readFile(new URL('../cards-manifest.json', import.meta.url), 'utf8'));
const artworkUrls = manifest.cards.map(card => card.asset);
if (screenshots) await mkdir(screenshots, { recursive: true });
async function capture(page, name) {
  if (screenshots) await page.screenshot({ path: `${screenshots}/${name}.png`, fullPage: true });
}
function check(page) {
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {
    if (response.status() >= 400 && response.url().includes('/assets/cards/')) errors.push(response.url());
  });
  return page;
}

try {
  const mobile = await browser.newContext({ viewport: { width: 320, height: 720 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
  const page = check(await mobile.newPage());
  await page.addInitScript(() => localStorage.setItem('wa:deck', 'arcana'));
  await page.goto(new URL('/health', url).href);
  await page.evaluate(async () => {
    const old = await caches.open('wizard-arcana-1-test');
    await old.put('/assets/cards/blue-1.webp', new Response('obsolete art'));
  });
  await page.goto(url);
  assert.equal(await page.getByLabel('Card artwork').count(), 0);
  assert.equal(await page.locator('.hero .card-image').count(), 3);
  await page.waitForFunction(() => !!navigator.serviceWorker?.controller);
  const cachedArtwork = await page.evaluate(async () => {
    const names = (await caches.keys()).filter(key => key.startsWith('wizard-arcana-'));
    if (names.length !== 1 || !names[0].startsWith('wizard-arcana-2-')) throw new Error(`Unexpected caches: ${names}`);
    const keys = await (await caches.open(names[0])).keys();
    return keys.map(request => new URL(request.url).pathname).filter(path => path.startsWith('/assets/cards/'));
  });
  assert.deepEqual(cachedArtwork.sort(), artworkUrls.slice().sort());
  await mobile.setOffline(true);
  await page.reload();
  const decoded = await page.evaluate(async paths => Promise.all(paths.map(async path => {
    const img = new Image();
    img.src = path;
    await img.decode();
    return [img.naturalWidth, img.naturalHeight];
  })), artworkUrls);
  assert.deepEqual(decoded, artworkUrls.map(() => [340, 500]));
  await page.getByRole('button', { name: /Pass & play/ }).click();
  const preview = page.getByRole('group', { name: 'Base deck preview' });
  assert.equal(await preview.locator('img').count(), 4);
  assert.equal(await preview.locator('img[src$="/blue-1.webp"]').count(), 1);
  assert.equal(await page.locator('.special-grid').count(), 0);
  await page.getByRole('button', { name: /Wizard Anniversary/ }).click();
  await page.getByRole('button', { name: /^Dragon/ }).click();
  assert.equal(await page.getByRole('button', { name: /^Fairy/ }).getAttribute('aria-pressed'), 'true');
  assert.equal(await page.getByRole('button', { name: /^Shapeshifter/ }).getAttribute('aria-pressed'), 'true');
  assert.equal(await page.getByRole('button', { name: /^Juggler/ }).locator('.card-index').textContent(), '7½');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
  await capture(page, 'mobile-setup');

  const shift = E.specialNumber('special-shapeshifter');
  const state = E.newGame(6, { mode: 'anniversary', plusMinus: false, specials: ['special-shapeshifter'] }, () => 0);
  Object.assign(state, {
    phase: 'play', round: 10, turn: 0, trumpCard: 20, trump: 1, bids: [4, 2, 1, 3, 1, 2],
    hands: [[shift, 0, 1, 2, 3, 4, 5, 6, 7, 8], [9], [10], [11], [12], [13]],
  });
  await page.evaluate(save => localStorage.setItem('wa:off', JSON.stringify(save)), { s: state, names: ['Anna', 'Ben', 'Cara', 'Drew', 'Ellis', 'Finn'] });
  await page.reload();
  await page.getByRole('button', { name: /Pass & play/ }).click();
  await page.getByRole('heading', { name: 'Pass to Anna' }).waitFor();
  assert.equal(await page.locator('.hand').count(), 0);
  await page.getByRole('button', { name: 'Reveal my hand' }).click();
  await page.getByRole('button', { name: 'Shapeshifter', exact: true }).click();
  await page.getByRole('button', { name: /Play card/ }).click();
  await page.getByRole('heading', { name: 'Declare your card' }).waitFor();
  await page.reload();
  await page.getByRole('button', { name: /Pass & play/ }).click();
  await page.getByRole('heading', { name: 'Pass to Anna' }).waitFor();
  assert.equal(await page.locator('.hand').count(), 0);
  await page.getByRole('button', { name: 'Reveal my hand' }).click();
  await page.getByRole('heading', { name: 'Declare your card' }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
  const hand = await page.locator('.hand').evaluate(element => [element.clientWidth, element.scrollWidth]);
  assert.ok(hand[1] > hand[0]);
  await capture(page, 'mobile-declaration');
  await page.getByRole('button', { name: 'Jester', exact: true }).click();
  await page.getByRole('heading', { name: 'Pass to Ben' }).waitFor();
  assert.equal(await page.locator('.hand').count(), 0);
  await page.getByRole('button', { name: 'Reveal my hand' }).click();
  const declared = page.getByRole('img', { name: 'Shapeshifter as Jester' });
  assert.equal(await declared.locator('img').getAttribute('src'), '/assets/cards/special-shapeshifter.webp');
  assert.equal(await declared.locator('.card-role').textContent(), 'Jester');
  const trump = page.getByRole('region', { name: 'Round trump' });
  assert.equal(await trump.locator('.card img').getAttribute('src'), '/assets/cards/green-8.webp');
  assert.equal(await trump.locator('.card-back img').getAttribute('src'), '/assets/cards/card-back.webp');
  assert.equal(await page.locator('.hand .card-image').evaluate(img => getComputedStyle(img).objectFit), 'contain');

  const classic = E.newGame(3, { plusMinus: false }, () => 0);
  for (const [card, phase, outcome, reveal] of [
    [56, 'bid', 'No trump', 'Jester'],
    [52, 'trump', 'Awaiting suit choice', 'Wizard'],
    [null, 'bid', 'No trump', 'No card left to reveal'],
  ]) {
    const s = { ...classic, turn: 0, trump: null, trumpCard: card, phase, round: card === null ? classic.rounds : 1 };
    await page.evaluate(save => localStorage.setItem('wa:off', JSON.stringify(save)), { s, names: ['Anna', 'Ben', 'Cara'] });
    await page.reload();
    await page.getByRole('button', { name: /Pass & play/ }).click();
    await page.getByRole('button', { name: 'Reveal my hand' }).click();
    assert.equal(await trump.locator('.trump-outcome strong').textContent(), outcome);
    assert.equal(await trump.locator('.trump-reveal strong').textContent(), reveal);
    assert.equal(await trump.locator('.card img').count(), card === null ? 0 : 1);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
    if (card === 56) await capture(page, 'mobile-jester-reveal');
  }

  const tablet = await browser.newContext({ viewport: { width: 768, height: 1024 }, serviceWorkers: 'block' });
  const fallback = await tablet.newPage();
  await fallback.route('**/assets/cards/wizard-0.webp', route => route.abort());
  await fallback.goto(url);
  const missing = fallback.locator('.hero .card').filter({ has: fallback.getByText('Wizard', { exact: true }) });
  await missing.locator('.card-fallback').waitFor();
  await fallback.waitForFunction(() => !document.querySelector('.hero img[src$="/wizard-0.webp"]'));
  assert.equal(await fallback.evaluate(() => document.documentElement.scrollWidth), 768);
  await tablet.close();

  const desktop = await browser.newContext({ viewport: { width: 1440, height: 950 } });
  const host = check(await desktop.newPage());
  await host.goto(url);
  await host.getByRole('button', { name: /Online multiplayer/ }).click();
  await host.getByLabel('Your name').fill('Host');
  await host.getByRole('button', { name: /Create room/ }).click();
  const invite = await host.getByLabel('Invite link').inputValue();
  const key = await host.getByLabel('Your private recovery key').inputValue();
  const [opened] = await Promise.all([desktop.waitForEvent('page'), host.evaluate(() => { window.open('about:blank'); })]);
  const second = check(opened);
  await second.goto(invite);
  await second.getByLabel('Your name').fill('Second');
  await second.getByRole('button', { name: 'Join room' }).click();
  await second.getByRole('heading', { name: 'Your room' }).waitFor();
  await host.reload();
  await host.getByRole('heading', { name: 'Your room' }).waitFor();
  await second.getByText('Second (you)').waitFor();

  // Explicitly simulate the copied sessionStorage some browser tab duplication paths produce.
  const clone = check(await desktop.newPage());
  await clone.addInitScript(({ code, token }) => {
    if (sessionStorage.getItem('copy-once')) return;
    sessionStorage.setItem('copy-once', 'yes');
    sessionStorage.setItem('wa:code', code);
    sessionStorage.setItem('wa:token', token);
  }, { code: key.split('.')[0], token: key.split('.')[1] });
  await clone.goto(invite);
  await clone.getByText(/seat is active in another tab/).waitFor();
  await host.getByText('Host (you)').waitFor();
  await clone.getByLabel('Your name').fill('Third');
  await clone.getByRole('button', { name: 'Join room' }).click();
  await clone.getByText('Third (you)').waitFor();
  await host.getByRole('button', { name: /Wizard Anniversary/ }).click();
  await second.getByText(/Anniversary · Shapeshifter/).waitFor();
  await host.getByRole('button', { name: 'Start match' }).click();
  await Promise.all([host, second, clone].map(tab => tab.getByRole('heading', { name: /Round 1/ }).waitFor()));
  const before = await second.locator('.hand .card').allTextContents();
  const beforeImage = await second.locator('.hand img').getAttribute('src');
  assert.equal(await second.locator('.seat .card-image:not([src$="/card-back.webp"])').count(), 0);
  await second.reload();
  await second.getByRole('heading', { name: /Round 1/ }).waitFor();
  assert.deepEqual(await second.locator('.hand .card').allTextContents(), before);
  assert.equal(await second.locator('.hand img').getAttribute('src'), beforeImage);
  await capture(host, 'desktop-online');

  const fresh = check(await desktop.newPage());
  await fresh.goto(invite);
  await fresh.getByRole('button', { name: 'Join room' }).click();
  await fresh.getByText('Game already started.').waitFor();
  await fresh.getByText('Rejoin my existing seat').click();
  await fresh.getByLabel('Seat recovery key').fill(key);
  await fresh.getByRole('button', { name: 'Move my seat here' }).click();
  await fresh.getByRole('heading', { name: /Round 1/ }).waitFor();
  await host.getByRole('heading', { name: 'Seat opened elsewhere' }).waitFor();
  assert.deepEqual(errors, []);
  console.log('Browser checks passed: 320px layout, trump outcomes, tablet fallback, 70 images offline, pass-and-play, tab isolation and seat recovery.');
} finally {
  await browser.close();
}
