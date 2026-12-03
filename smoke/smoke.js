// Opens every page of the built site in a browser at a phone's width, as a
// visitor would, and fails when a page throws, logs an error, asks for a
// file the site does not have, is wider than the screen, or stops doing what
// it has been fixed to do. pages.yml runs it on the site it is about to
// publish, so it sees the files as Pages will serve them, the commit on
// their script and style URLs included.
//
//   node smoke/smoke.js _site
//
// It serves the directory itself and keeps the browser off every other
// site, so a font that does not load is no failure, and it uses whatever
// fares the build fetched: a japan-flights with no fares passes, since the
// page publishes without them. fair-pick is opened both as it publishes
// without an API, keeping its polls in links, and with one, its Worker run
// on memory here answering in place of the one config.js would name; both
// times its maker spins the roulette for a tie. It is also given the API
// while a poll goes round in links, which keeps going there.

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { chromium } from 'playwright';
import fairPickWorker from '../fair-pick/api/src/worker.js';
import { memoryEnv } from '../fair-pick/api/memory.js';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

// A file the site may lack: the fares, which the build does not stop for.
const OPTIONAL = ['/japan-flights/data/live-fares.json'];

// Where fair-pick is told its API is while it is checked with one.
const FAIR_PICK_API = 'https://fair-pick-api.test';

// fair-pick speaks Korean to a visitor with any sign of Korean about them
// and English otherwise. Its checks run as a phone in Korea, but those
// that see what a visitor elsewhere gets.
const KOREAN = { locale: 'ko-KR', timezoneId: 'Asia/Seoul' };
const LOCALES = {
  '/fair-pick/?english': { locale: 'en-US', timezoneId: 'America/New_York' },
  '/fair-pick/?kst': { locale: 'en-US', timezoneId: 'Asia/Seoul' },
};

// Serves `root` on a free port of this machine, a directory by its
// index.html, and nothing outside it.
function serve(root) {
  const server = createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = resolve(root, `.${path.endsWith('/') ? `${path}index.html` : path}`);
    try {
      if (file !== root && !file.startsWith(root + sep)) throw new Error('outside the site');
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  return new Promise((done) => server.listen(0, '127.0.0.1', () => done(server)));
}

// The first Monday, Tuesday or Thursday after today in Korea that is no
// public holiday: a day japan-flights takes as a day off.
function workdayAhead(holidays) {
  const korea = Date.now() + 9 * 3600e3;
  for (let i = 1; ; i++) {
    const day = new Date(korea + i * 86400e3);
    const date = day.toISOString().slice(0, 10);
    if ([1, 2, 4].includes(day.getUTCDay()) && !holidays[date]) return date;
  }
}

// The link fair-pick in links shows on `page` to share, once it carries
// the poll.
async function shareLinkOf(page) {
  await page.waitForFunction(() => document.getElementById('share-link').href.includes('#1.'));
  return page.getAttribute('#share-link', 'href');
}

// Another phone, which reaches only the site, opens `link` with the group
// ID and PIN; its script errors go to `problems`.
async function secondPhone(page, base, link, id, pin, problems) {
  const other = await page.context().browser().newContext({ viewport: { width: 375, height: 800 }, hasTouch: true, ...KOREAN });
  await other.route('**', (route) => (route.request().url().startsWith(base) ? route.continue() : route.abort()));
  const second = await other.newPage();
  second.on('pageerror', (error) => problems.push(`fair-pick, second phone: ${error.message}`));
  await second.goto(link);
  await second.waitForSelector('#gate-id-field:not([hidden])');
  await second.fill('#gate-id', id);
  await second.fill('#gate-pin', pin);
  await second.click('#gate-submit');
  await second.waitForSelector('#poll-body:not([hidden])');
  return { other, second };
}

// Votes on fair-pick's date ballot shown on `page` as `name`, every date
// answered by the quick-fill button at `button`: 0 for ○, 1 for △, 2 for ✕.
async function dateVote(page, name, button) {
  await page.fill('#voter-name', name);
  await page.locator('#quick-fill button').nth(button).click();
  await page.click('#vote-submit');
  await page.waitForFunction(() => /투표했어요/.test(document.getElementById('vote-message').textContent));
}

// Votes on fair-pick's choice ballot shown on `page` as `name`, tapping the
// options at `order`, best first; the one left goes last by itself.
async function rankVote(page, name, order) {
  await page.fill('#voter-name', name);
  for (const index of order) await page.locator('#ballot > li').nth(index).locator('button').click();
  await page.click('#vote-submit');
  await page.waitForFunction(() => /투표했어요/.test(document.getElementById('vote-message').textContent));
}

// Spins the roulette fair-pick shows for options level at the top, stops
// it, and waits until it lands on the decision. The wheel is to creep to a
// stop with the slice under the pointer lit, not in fewer than seven
// seconds from 멈춤; anything else goes to `problems`.
async function spinRoulette(page, problems) {
  await page.click('#wheel-button');
  await page.waitForFunction(() => document.getElementById('wheel-button')?.textContent === '멈춤');
  await page.click('#wheel-button');
  const stopped = Date.now();
  const lit = page.waitForSelector('.wheel.slowing .slice.under', { timeout: 30000 }).then(() => true, () => false);
  await page.waitForSelector('#decided', { timeout: 30000 });
  const seconds = (Date.now() - stopped) / 1000;
  if (seconds < 7) problems.push(`fair-pick: the roulette stops ${seconds.toFixed(1)} seconds after 멈춤`);
  if (!(await lit)) problems.push('fair-pick: the slowing roulette lights no slice under the pointer');
}

// The records fair-pick's API on memory keeps for research in the check
// that sends some.
let researchEnv = null;

// The Worker on memory answering the check of fair-pick with an API, which
// another phone there reaches too.
let serverEnv = null;

// Where config.js names fair-pick's API in the check whose site gets one
// while a poll goes round in links, and the Worker on memory answering it.
const switching = { api: '', research: '' };
let switchEnv = null;

// Has `context` find fair-pick's API, and research's, where config.js says,
// which is what `where` holds each time a page asks for it, and answers
// them with the Worker on memory in `env`.
async function answerFairPick(context, env, where) {
  await context.route((url) => url.pathname.endsWith('/fair-pick/config.js'), (route) => route.fulfill({
    contentType: 'text/javascript; charset=utf-8',
    body: `export const API_BASE = '${where.api}';\nexport const RESEARCH_BASE = '${where.research}';\n`,
  }));
  await context.route(`${FAIR_PICK_API}/**`, async (route) => {
    const request = route.request();
    const answer = await fairPickWorker.fetch(new Request(request.url(), {
      method: request.method(), headers: request.headers(), body: request.postData() ?? undefined,
    }), env);
    await route.fulfill({
      status: answer.status,
      headers: Object.fromEntries(answer.headers),
      body: Buffer.from(await answer.arrayBuffer()),
    });
  });
}

// What a page needs before it opens, by path.
const setups = {
  // fair-pick with no API, as the build makes it without the repository
  // variables, whatever config.js the build at hand wrote.
  async '/fair-pick/'(context) {
    await answerFairPick(context, memoryEnv(), { api: '', research: '' });
  },
  // fair-pick with an API, which config.js names when the build has the
  // repository variable for it: the check names one of its own and answers
  // it with the Worker on memory.
  async '/fair-pick/?server'(context) {
    serverEnv = memoryEnv();
    await answerFairPick(context, serverEnv, { api: FAIR_PICK_API, research: FAIR_PICK_API });
  },
  // fair-pick with its polls in links and only research's records sent to
  // the API, as with the repository variable for research alone.
  async '/fair-pick/?research'(context) {
    researchEnv = memoryEnv();
    await answerFairPick(context, researchEnv, { api: '', research: FAIR_PICK_API });
  },
  // fair-pick as a visitor outside Korea finds it, and one in Korea's time zone.
  async '/fair-pick/?english'(context) {
    await answerFairPick(context, memoryEnv(), { api: FAIR_PICK_API, research: FAIR_PICK_API });
  },
  async '/fair-pick/?kst'(context) {
    await answerFairPick(context, memoryEnv(), { api: FAIR_PICK_API, research: FAIR_PICK_API });
  },
  // fair-pick published without an API, which the check then gives one.
  async '/fair-pick/?switch'(context) {
    switchEnv = memoryEnv();
    Object.assign(switching, { api: '', research: '' });
    await answerFairPick(context, switchEnv, switching);
  },
};

const checks = {
  async '/'(page, { base }) {
    const links = await page.$$eval('main a', (as) => as.map((a) => a.getAttribute('href')));
    if (links.length < 4) return [`the index links to ${links.length} pages`];
    const problems = [];
    for (const href of links) {
      const res = await page.request.get(new URL(href, base).href);
      if (!res.ok()) problems.push(`the index's link ${href} answers ${res.status()}`);
    }
    return problems;
  },

  async '/japan-flights/'(page, { site }) {
    const problems = [];
    await page.waitForFunction(() => document.getElementById('status').textContent !== '불러오는 중…');
    if (await page.locator('#nights .chip').count() !== 6) {
      return [`japan-flights: status "${await page.textContent('#status')}"`];
    }
    if (await page.locator('#trips li').count() === 0) problems.push('japan-flights lists neither trips nor why none');

    // A chip pressed from the keyboard keeps the focus.
    const chip = page.locator('#nights .chip').nth(2);
    await chip.focus();
    await page.keyboard.press('Space');
    if (!(await chip.evaluate((c) => document.activeElement === c && c.getAttribute('aria-pressed') === 'true'))) {
      problems.push('japan-flights: a trip-length chip pressed from the keyboard loses the focus or stays unpressed');
    }
    await page.keyboard.press('Space');

    // A mark that says more says it when pressed, for a touch screen.
    const mark = page.locator('.badge-more').first();
    if (await mark.count()) {
      const label = await mark.textContent();
      await mark.click();
      if (await mark.getAttribute('aria-expanded') !== 'true' || await mark.textContent() === label) {
        problems.push('japan-flights: a mark that says more does not say it when pressed');
      }
    }

    // A day off taken out from the keyboard hands the focus on.
    const holidays = JSON.parse(await readFile(join(site, 'common/holidays.json'), 'utf8')).dates;
    await page.fill('#day-off', workdayAhead(holidays));
    await page.click('#add-day-off');
    const dayOff = page.locator('#days-off .chip-day-off');
    if (await dayOff.count() !== 1) {
      problems.push(`japan-flights: adding a day off says "${await page.textContent('#day-off-note')}"`);
    } else {
      await dayOff.focus();
      await page.keyboard.press('Enter');
      const focus = await page.evaluate(() => document.activeElement.id);
      if (await dayOff.count() !== 0 || focus !== 'add-day-off') {
        problems.push(`japan-flights: taking out a day off leaves the focus on "${focus || 'nothing'}"`);
      }
    }
    return problems;
  },

  async '/skypass-cards/'(page, { site }) {
    const problems = [];
    const { cards } = JSON.parse(await readFile(join(site, 'skypass-cards/data/cards.json'), 'utf8'));
    await page.waitForSelector('#results li.result');
    const shown = await page.locator('#results li.result').count();
    if (shown !== cards.length) problems.push(`skypass-cards shows ${shown} of ${cards.length} cards`);

    // A card's details stay open while the form changes.
    const first = page.locator('#results li.result').first();
    const name = await first.locator('.card-name strong').textContent();
    await first.locator('summary').click();
    await page.fill('#domestic', '150');
    const row = page.locator('#results li.result', { has: page.locator('.card-name strong', { hasText: name }) });
    if (!(await row.locator('details').evaluate((d) => d.open))) {
      problems.push('skypass-cards: a card\'s details close when the form changes');
    }
    return problems;
  },

  // fair-pick with no API, as it publishes until one is set up: a poll goes
  // from one phone to another in links, and their votes add up.
  async '/fair-pick/'(page, { base }) {
    const problems = [];
    if (await page.evaluate(() => document.body.dataset.mode) !== 'links') return ['fair-pick does not keep its polls in links'];
    await page.click('#new-link');
    await page.check('input[name="kind"][value="choice"]', { force: true });
    await page.fill('#title-input', '점검 링크');
    await page.locator('#choice-list input').nth(0).fill('가');
    await page.locator('#choice-list input').nth(1).fill('나');
    await page.fill('#id-input', 'smoke-links');
    await page.fill('#pin-input', '48291573');
    await page.click('#create-submit');
    await page.waitForSelector('#poll-body:not([hidden])');
    const linkOf = async (on) => {
      await on.waitForFunction(() => document.getElementById('share-link').href.includes('#1.'));
      return on.getAttribute('#share-link', 'href');
    };
    await rankVote(page, '갑', [0]);
    if (!(await page.isVisible('#send'))) problems.push('fair-pick: no link to send after a vote');
    if (!/마감한 뒤에/.test(await page.textContent('#results'))) problems.push('fair-pick shows the results before the close');
    const first = await linkOf(page);

    // Another phone opens the link with the group ID and PIN, and votes.
    const other = await page.context().browser().newContext({ viewport: { width: 375, height: 800 }, hasTouch: true, ...KOREAN });
    await other.route('**', (route) => (route.request().url().startsWith(base) ? route.continue() : route.abort()));
    const second = await other.newPage();
    second.on('pageerror', (error) => problems.push(`fair-pick, second phone: ${error.message}`));
    await second.goto(first);
    await second.waitForSelector('#gate-id-field:not([hidden])');
    await second.fill('#gate-id', 'smoke-links');
    await second.fill('#gate-pin', '11112222');
    await second.click('#gate-submit');
    await second.waitForFunction(() => document.getElementById('gate-message').textContent !== '');
    if (!/맞지 않아요/.test(await second.textContent('#gate-message'))) problems.push('fair-pick takes a wrong PIN for a link');
    await second.fill('#gate-pin', '48291573');
    await second.click('#gate-submit');
    await second.waitForSelector('#poll-body:not([hidden])');
    await rankVote(second, '을', [1]);
    const back = await linkOf(second);

    // Its link brings that vote to the first phone, and the close goes back.
    await page.goto(back);
    await page.waitForSelector('#poll-body:not([hidden])');
    const voters = await page.locator('#voters li').count();
    if (voters !== 2) problems.push(`fair-pick: the maker sees ${voters} voters after opening the other's link`);
    // 가 and 나 draw, so the maker spins the roulette, and its pick goes back too.
    await page.locator('#admin').evaluate((details) => { details.open = true; });
    await page.click('#admin-close');
    await page.waitForSelector('#decision:not([hidden])');
    await spinRoulette(page, problems);
    if (/false|undefined/.test(await page.textContent('#decision'))) {
      problems.push('fair-pick: the decision for a place drawn by the roulette writes out what does not apply to it');
    }
    const picked = await page.textContent('#decided');
    await second.goto(await linkOf(page));
    await second.waitForSelector('#decided');
    if (await second.textContent('#decided') !== picked) problems.push('fair-pick: the roulette\'s pick does not reach the other phone');
    if (!(await second.isHidden('#vote-form'))) problems.push('fair-pick: the closing link leaves the other phone voting');
    const shown = await second.textContent('#results');
    if (!shown.includes('갑') || !shown.includes('을')) problems.push('fair-pick: the closed poll does not show who picked what');
    await other.close();
    return problems;
  },

  // fair-pick in links with research's records sent to the API: a date
  // poll's maker is told its answers go to research, with nothing to untick,
  // and so is every voter, with that whoever does not want it need not vote;
  // the maker's phone sends them without names once the poll closes, and
  // takes them back.
  async '/fair-pick/?research'(page, { base }) {
    const problems = [];
    await page.click('#new-link');
    await page.waitForSelector('#picker .cal-day');
    if (!(await page.isVisible('#research-fieldset'))) problems.push('fair-pick does not tell the maker about research');
    if (await page.locator('#research-fieldset input').count()) problems.push('fair-pick still lets the maker leave research out');
    // Slack for a big group is the maker's to ask for, unticked until then.
    if (!(await page.isVisible('#slack-input'))) problems.push('fair-pick does not offer a date poll\'s maker slack for a big group');
    else if (await page.isChecked('#slack-input')) problems.push('fair-pick makes a date poll with slack unless its maker says not to');
    await page.check('#slack-input');
    await page.click('#picker [data-focus="next"]');
    await page.click('#picker [data-focus="wd:5"]');
    await page.fill('#title-input', '점검 연구');
    await page.fill('#id-input', 'smoke-research');
    await page.fill('#pin-input', '48291573');
    await page.click('#create-submit');
    await page.waitForSelector('#poll-body:not([hidden])');
    if (!/7명마다/.test(await page.textContent('#how-steps'))) problems.push('fair-pick does not say how a poll made with slack picks');
    if (!(await page.isVisible('#research-note'))) problems.push('fair-pick does not tell the voters about research');
    if (!/하지 않아도 돼요/.test(await page.textContent('#research-note'))) {
      problems.push('fair-pick does not tell the voters they need not vote in a poll they do not want in research');
    }
    if (await page.locator('#research-note input').count()) problems.push('fair-pick still offers to keep the poll out of research');
    await dateVote(page, '갑', 0);

    const { other, second } = await secondPhone(page, base, await shareLinkOf(page), 'smoke-research', '48291573', problems);
    if (!(await second.isVisible('#research-note'))) problems.push('fair-pick does not tell the other phone about research');
    await dateVote(second, '을', 1);
    await page.goto(await shareLinkOf(second));
    await page.waitForSelector('#poll-body:not([hidden])');
    await page.locator('#admin').evaluate((details) => { details.open = true; });
    await page.click('#admin-close');
    await page.waitForFunction(() => /보냈어요/.test(document.getElementById('research-status').textContent), null, { timeout: 10000 });
    const kept = () => [...researchEnv.POLLS.objects.get('~research').storage.data].filter(([name]) => name.startsWith('d:'));
    const [record] = kept().map(([, entry]) => entry.record);
    if (kept().length !== 1) problems.push(`fair-pick sent ${kept().length} records to research`);
    else if (/갑|을|점검|smoke/.test(JSON.stringify(record)) || record.answers.length !== 2) {
      problems.push(`fair-pick sent ${JSON.stringify(record)} to research`);
    } else if (record.slackEvery !== 7) {
      problems.push(`fair-pick sent research a record without the slack its poll was counted with: ${JSON.stringify(record)}`);
    }
    await page.click('#research-status button');
    await page.waitForFunction(() => /지웠어요/.test(document.getElementById('research-status').textContent));
    if (kept().length !== 0) problems.push('fair-pick leaves the record with research after taking it back');
    await other.close();
    return problems;
  },

  // fair-pick whose site gets an API while a poll goes round in links: that
  // poll and its links keep going in links, on the phone that keeps it and
  // on one that opens its link, while a new poll goes to the API, and the
  // group ID and PIN open it from another phone.
  async '/fair-pick/?switch'(page, { base }) {
    const problems = [];
    const modeOf = (on) => on.evaluate(() => document.body.dataset.mode);
    const home = async (on) => {
      await on.click('#view-poll .eyebrow a');
      await on.waitForSelector('#view-home:not([hidden])');
    };
    const fridays = async (title, id, pin) => {
      await page.click('#new-link');
      await page.waitForSelector('#picker .cal-day');
      await page.click('#picker [data-focus="next"]');
      await page.click('#picker [data-focus="wd:5"]');
      await page.fill('#title-input', title);
      await page.fill('#id-input', id);
      await page.fill('#pin-input', pin);
      await page.click('#create-submit');
    };
    await fridays('점검 전환 전', 'smoke-before', '48291573');
    await page.waitForSelector('#poll-body:not([hidden])');
    await dateVote(page, '갑', 0);
    const link = await shareLinkOf(page);

    // The site gets its API; the poll in links stays there.
    switching.api = FAIR_PICK_API;
    await page.reload();
    await page.waitForSelector('#poll-body:not([hidden])');
    if (await modeOf(page) !== 'links') problems.push('fair-pick: the poll kept in links goes to the API once there is one');
    if (await page.locator('#voters li').count() !== 1) problems.push('fair-pick: the poll kept in links loses its vote');
    await home(page);
    if (await modeOf(page) !== 'server') problems.push('fair-pick: home keeps to links though there is an API');
    if (!(await page.textContent('#recent')).includes('smoke-before')) problems.push('fair-pick: home forgets the poll kept in links');

    // Another phone opens its link, in links, and votes.
    const other = await page.context().browser().newContext({ viewport: { width: 375, height: 800 }, hasTouch: true, ...KOREAN });
    await other.route('**', (route) => (route.request().url().startsWith(base) ? route.continue() : route.abort()));
    await answerFairPick(other, switchEnv, switching);
    const second = await other.newPage();
    second.on('pageerror', (error) => problems.push(`fair-pick, second phone: ${error.message}`));
    await second.goto(link);
    await second.waitForSelector('#gate-id-field:not([hidden])');
    if (await modeOf(second) !== 'links') problems.push('fair-pick: a link from before the API does not open in links');
    await second.fill('#gate-id', 'smoke-before');
    await second.fill('#gate-pin', '48291573');
    await second.click('#gate-submit');
    await second.waitForSelector('#poll-body:not([hidden])');
    await dateVote(second, '을', 1);
    const back = await shareLinkOf(second);

    // Its link, put into the maker's home on the API, adds the vote.
    await page.goto(back);
    await page.waitForSelector('#poll-body:not([hidden])');
    if (await page.locator('#voters li').count() !== 2) problems.push('fair-pick: a link from before the API no longer adds its vote');

    // The group ID and PIN of the poll in links open it from home.
    await home(page);
    await page.fill('#enter-id', 'smoke-before');
    await page.fill('#enter-pin', '48291573');
    await page.click('#enter-submit');
    await page.waitForSelector('#poll-body:not([hidden])');
    if (await modeOf(page) !== 'links') problems.push('fair-pick: the group ID and PIN of a poll in links look for it on the API');

    // A new poll goes to the API, though not under the poll in links' group ID.
    await home(page);
    await fridays('점검 전환 후', 'smoke-before', '59302684');
    await page.waitForFunction(() => document.getElementById('create-message').textContent !== '');
    if (!/같은 그룹 ID/.test(await page.textContent('#create-message'))) {
      problems.push('fair-pick makes a poll on the API under the group ID of one it keeps in links');
    }
    await page.fill('#id-input', 'smoke-after');
    await page.click('#create-submit');
    await page.waitForSelector('#poll-body:not([hidden])');
    if (await modeOf(page) !== 'server') problems.push('fair-pick: a new poll goes to links though there is an API');
    await page.waitForFunction(() => document.getElementById('share-link').href.includes('?g=smoke-after'));
    if ((await page.getAttribute('#share-link', 'href')).includes('#')) problems.push('fair-pick: the new poll\'s link carries the poll');
    await dateVote(page, '갑', 0);

    // The other phone gets into it from home with the group ID and PIN.
    await second.goto(`${base}/fair-pick/`);
    await second.waitForSelector('#view-home:not([hidden])');
    await second.fill('#enter-id', 'smoke-after');
    await second.fill('#enter-pin', '59302684');
    await second.click('#enter-submit');
    await second.waitForSelector('#poll-body:not([hidden])');
    if (await modeOf(second) !== 'server') problems.push('fair-pick: the other phone does not find the new poll on the API');
    if (await second.locator('#voters li').count() !== 1) problems.push('fair-pick: the other phone does not see the vote on the API');
    await other.close();
    return problems;
  },

  async '/fair-pick/?server'(page, { base }) {
    const problems = [];
    // The foot says what date polls give to research on home and on a date
    // poll, and nothing of it on a place poll or the form making one.
    const foot = () => page.isVisible('#research-foot');
    if (!(await foot())) problems.push('fair-pick: home does not say in its foot what date polls give to research');

    // A poll of dates picked on the calendar: every Friday of next month at
    // once, from the weekday's name, which keeps the focus when pressed from
    // the keyboard.
    await page.click('#new-link');
    await page.waitForSelector('#picker .cal-day');
    await page.click('#picker [data-focus="next"]');
    const friday = page.locator('#picker [data-focus="wd:5"]');
    await friday.focus();
    await page.keyboard.press('Enter');
    if (!(await page.evaluate(() => document.activeElement?.dataset.focus === 'wd:5'))) {
      problems.push('fair-pick: a weekday pressed from the keyboard loses the focus');
    }
    const fridays = await page.locator('#picked-list li').count();
    if (fridays < 4) problems.push(`fair-pick: pressing 금 picked ${fridays} dates`);
    await page.fill('#title-input', '점검 회식');
    await page.fill('#id-input', 'smoke-check');
    await page.fill('#pin-input', '1234');
    await page.click('#create-submit');
    if (!/쉽게 맞힐/.test(await page.textContent('#create-message'))) problems.push('fair-pick takes the PIN 1234');
    await page.fill('#pin-input', '482915');
    await page.click('#create-submit');
    await page.waitForSelector('#poll-body:not([hidden])');
    if (!(await foot())) problems.push('fair-pick: a date poll does not say in its foot what it gives to research');

    // A named vote, every date ○ at once, shows who voted but not how until
    // the close; a second, every date ✕, is named as absent from the day
    // picked once the maker closes the poll.
    await page.fill('#voter-name', '점검');
    await page.locator('#quick-fill button').first().click();
    await page.click('#vote-submit');
    await page.waitForFunction(() => document.getElementById('vote-message').textContent !== '');
    const said = await page.textContent('#vote-message');
    if (!/투표했어요/.test(said)) problems.push(`fair-pick: voting says "${said}"`);
    if (!(await page.textContent('#voters')).includes('점검')) problems.push('fair-pick: the voters do not name the voter');
    if ((await page.textContent('#results')).includes('점검')) problems.push('fair-pick: the results show a vote before the close');
    await page.click('#vote-other');
    await page.fill('#voter-name', '못감');
    await page.locator('#quick-fill button').last().click();
    await page.click('#vote-submit');
    await page.waitForFunction(() => /투표했어요/.test(document.getElementById('vote-message').textContent));
    // Every date is level. Another phone, with only the group ID and PIN,
    // closes the poll and spins the roulette for one, and the maker sees it.
    if (await page.isVisible('#close-row')) problems.push('fair-pick shows the maker the close button meant for the others');
    const other = await page.context().browser().newContext({ viewport: { width: 375, height: 800 }, hasTouch: true, ...KOREAN });
    await other.route('**', (route) => (route.request().url().startsWith(base) ? route.continue() : route.abort()));
    await answerFairPick(other, serverEnv, { api: FAIR_PICK_API, research: FAIR_PICK_API });
    const member = await other.newPage();
    member.on('pageerror', (error) => problems.push(`fair-pick, other phone: ${error.message}`));
    member.on('dialog', (dialog) => dialog.accept());
    await member.goto(`${base}/fair-pick/`);
    await member.fill('#enter-id', 'smoke-check');
    await member.fill('#enter-pin', '482915');
    await member.click('#enter-submit');
    await member.waitForSelector('#poll-body:not([hidden])');
    if (!/누군가 마감할 때까지/.test(await member.textContent('#poll-status'))) {
      problems.push('fair-pick does not say that anyone may close the poll');
    }
    await member.click('#close-now');
    await member.waitForSelector('#decision:not([hidden])');
    await spinRoulette(member, problems);
    const drawn = await member.textContent('#decided');
    await other.close();
    await page.click('#refresh');
    await page.waitForSelector('#decided');
    if (await page.textContent('#decided') !== drawn) problems.push('fair-pick: the maker does not see what the other phone\'s roulette drew');
    const absent = await page.locator('#absent').textContent().catch(() => '');
    if (!absent.includes('못감')) problems.push(`fair-pick: the day picked names no one absent: "${absent}"`);
    if (!(await page.textContent('#results')).includes('점검')) problems.push('fair-pick: the closed poll does not name the voters');

    // The API kept the closed poll's record for research itself, without
    // names, which its maker sees and takes back from the page.
    const kept = () => [...(serverEnv.POLLS.objects.get('~research')?.storage.data || [])]
      .filter(([name]) => name.startsWith('d:')).map(([, entry]) => entry);
    const [record] = kept();
    if (kept().length !== 1 || record.source !== 'server' || record.record.answers.length !== 2
      || record.record.slackEvery !== 0 || /점검|못감|smoke/.test(JSON.stringify(record.record))) {
      problems.push(`fair-pick: the API kept ${JSON.stringify(kept())} for research`);
    }
    const status = await page.textContent('#research-status').catch(() => '');
    if (!/보냈어요/.test(status)) problems.push(`fair-pick: the maker is told "${status}" of the record the API kept`);
    else {
      await page.click('#research-status button');
      await page.waitForFunction(() => /지웠어요/.test(document.getElementById('research-status').textContent));
      if (kept().length !== 0) problems.push('fair-pick: the record the API kept stays once its maker takes it back');
    }

    // A wrong PIN is turned away with the tries left.
    await page.click('#view-poll .eyebrow a');
    await page.fill('#enter-id', 'smoke-check');
    await page.fill('#enter-pin', '111222');
    await page.click('#enter-submit');
    await page.waitForFunction(() => document.getElementById('enter-message').textContent !== '');
    const wrong = await page.textContent('#enter-message');
    if (!/번 더 틀리면/.test(wrong)) problems.push(`fair-pick: a wrong PIN says "${wrong}"`);

    // Dates split into times: every Friday of next month in a morning and an
    // afternoon, but the first in a morning alone, each time an option.
    await page.click('#new-link');
    await page.waitForSelector('#picker .cal-day');
    await page.click('#picker [data-focus="next"]');
    await page.click('#picker [data-focus="wd:5"]');
    // Times put on every date at once come off every date at once.
    await page.click('#slot-presets [data-focus="preset:2"]');
    await page.click('#slot-list [data-focus="slot:clear"]');
    if (await page.locator('#picked-list .slot-day').count() || await page.isVisible('#slot-list')) {
      problems.push('fair-pick: 모두 빼기 leaves times on the dates');
    }
    await page.click('#slot-presets [data-focus="preset:1"]');
    const days = await page.locator('#picked-list li').count();
    await page.locator('#picked-list li').first().locator('.slot-toggle', { hasText: '오후' }).click();
    if (!(await page.textContent('#picked-count')).includes(`후보 ${days * 2 - 1}개`)) {
      problems.push(`fair-pick: ${days} Fridays in halves, one without its afternoon, count "${await page.textContent('#picked-count')}"`);
    }
    await page.fill('#title-input', '점검 시간대');
    await page.fill('#id-input', 'smoke-slots');
    await page.fill('#pin-input', '482915');
    await page.click('#create-submit');
    await page.waitForSelector('#poll-body:not([hidden])');
    const times = await page.$$eval('#ballot legend', (legends) => legends.map((legend) => legend.textContent));
    const mornings = times.filter((time) => time.includes('오전')).length;
    const afternoons = times.filter((time) => time.includes('오후')).length;
    if (times.length !== days * 2 - 1 || mornings !== days || afternoons !== days - 1 || times[1].includes('오후')) {
      problems.push(`fair-pick: the times of the poll split into them read ${JSON.stringify(times)}`);
    }
    await page.click('#view-poll .eyebrow a');
    await page.waitForSelector('#view-home:not([hidden])');

    // Majorities that go round in a circle, 가 over 나 3-2, 나 over 다 4-1 and
    // 다 over 가 3-2, show as the Condorcet paradox once the poll closes, and
    // 나 wins on Borda points.
    await page.click('#new-link');
    await page.check('input[name="kind"][value="choice"]', { force: true });
    if (await foot()) problems.push('fair-pick: the form making a place poll says what date polls give to research');
    if (await page.isVisible('#slack-input')) problems.push('fair-pick offers slack to a place poll, which counts no one absent');
    await page.fill('#title-input', '점검 장소');
    await page.locator('#choice-list input').nth(0).fill('가');
    await page.locator('#choice-list input').nth(1).fill('나');
    await page.click('#add-choice');
    await page.locator('#choice-list input').nth(2).fill('다');
    await page.fill('#id-input', 'smoke-circle');
    await page.fill('#pin-input', '482915');
    await page.click('#create-submit');
    await page.waitForSelector('#poll-body:not([hidden])');
    if (await foot()) problems.push('fair-pick: a place poll says in its foot what date polls give to research');
    const circle = [['갑', [0, 1]], ['을', [0, 1]], ['병', [1, 2]], ['정', [1, 2]], ['무', [2, 0]]];
    for (const [name, order] of circle) {
      if (await page.isVisible('#vote-other')) await page.click('#vote-other');
      await rankVote(page, name, order);
    }
    await page.locator('#admin').evaluate((details) => { details.open = true; });
    await page.click('#admin-close');
    await page.waitForSelector('#decision:not([hidden])');
    if (!(await page.isVisible('#paradox'))) problems.push('fair-pick: a circle of majorities shows no paradox');
    if (/false|undefined/.test(await page.textContent('#decision'))) {
      problems.push('fair-pick: the decision for a place writes out what does not apply to it');
    }
    const first = await page.locator('#results .result').first().textContent();
    if (!/^나결정/.test(first) || !/보르다/.test(first)) {
      problems.push(`fair-pick: the circle's pick is "${first.slice(0, 60)}"`);
    }
    return problems;
  },

  // fair-pick for a visitor with no sign of Korean about them, in English
  // throughout: a date poll split into mornings and afternoons, made, voted
  // on and closed. The toggle at the top right then turns the page into
  // Korean, which the device keeps, and back.
  async '/fair-pick/?english'(page) {
    const problems = [];
    page.on('dialog', (dialog) => dialog.accept());
    const hangul = async () => (await page.evaluate(() => document.body.innerText)).match(/[가-힣]+/g) || [];
    if (await page.evaluate(() => document.documentElement.lang) !== 'en') return ['fair-pick speaks Korean to a visitor with no sign of Korean'];
    if (await page.textContent('#lang-toggle') !== '한국어') problems.push(`fair-pick's toggle reads "${await page.textContent('#lang-toggle')}"`);
    const home = await hangul();
    if (home.length !== 1 || home[0] !== '한국어') problems.push(`fair-pick's English home shows ${home.slice(0, 6).join(', ')}`);
    await page.click('#new-link');
    await page.waitForSelector('#picker .cal-day');
    await page.click('#picker [data-focus="next"]');
    await page.click('#picker [data-focus="wd:5"]');
    await page.click('#slot-presets [data-focus="preset:1"]');
    await page.fill('#title-input', 'Smoke dinner');
    await page.fill('#id-input', 'smoke-english');
    await page.fill('#pin-input', '482915');
    await page.click('#create-submit');
    await page.waitForSelector('#poll-body:not([hidden])');
    // Both like the first morning and cannot come to anything else, so it is decided.
    for (const name of ['Ann', 'Bo']) {
      if (await page.isVisible('#vote-other')) await page.click('#vote-other');
      await page.fill('#voter-name', name);
      await page.locator('#ballot > li').first().locator('.tone-best').click();
      await page.locator('#quick-fill button').last().click();
      await page.click('#vote-submit');
      await page.waitForFunction(() => /^Voted/.test(document.getElementById('vote-message').textContent));
    }
    await page.locator('#admin').evaluate((details) => { details.open = true; });
    await page.click('#admin-close');
    await page.waitForSelector('#decided');
    const decided = await page.textContent('#decided');
    if (!/^[A-Z][a-z]{2}, [A-Z][a-z]{2} \d+.* Morning/.test(decided)) problems.push(`fair-pick decides "${decided}" in English`);
    const words = (await hangul()).filter((word) => word !== '한국어');
    if (words.length) problems.push(`fair-pick's English poll shows ${words.slice(0, 6).join(', ')}`);

    // Korean at a tap, kept on the device, and English again.
    await page.click('#lang-toggle');
    if (await page.textContent('#results-title') !== '결과' || await page.textContent('#lang-toggle') !== 'English') {
      problems.push('fair-pick does not turn Korean at its toggle');
    }
    await page.reload();
    await page.waitForSelector('#decided');
    if (await page.evaluate(() => document.documentElement.lang) !== 'ko') problems.push('fair-pick forgets the language picked');
    await page.click('#lang-toggle');
    if (await page.textContent('#results-title') !== 'Results') problems.push('fair-pick does not turn English again at its toggle');
    return problems;
  },

  // A browser in English, but in Korea's time zone: one sign is enough for Korean.
  async '/fair-pick/?kst'(page) {
    if (await page.evaluate(() => document.documentElement.lang) !== 'ko') return ['fair-pick speaks English to a visitor in Korea\'s time zone'];
    const title = await page.textContent('#enter-title');
    return title === '투표에 들어가기' ? [] : [`fair-pick's home in Korea's time zone reads "${title}"`];
  },

  async '/sparemine/'(page) {
    const problems = [];
    const line = () => page.textContent('#oneliner');
    if (!/YOUR_BTC_ADDRESS/.test(await line())) problems.push('sparemine: the command lacks the address placeholder');
    if (!(await page.isVisible('#pool-note'))) problems.push('sparemine: the NiceHash pool says nothing of its address');

    // --idle-only goes on Windows and comes back on Linux.
    if (!/ --idle-only/.test(await line())) problems.push('sparemine: the Linux command lacks --idle-only');
    await page.selectOption('#platform', 'windows');
    if (/--idle-only/.test(await line()) || !(await page.isDisabled('#idle-only'))) {
      problems.push('sparemine: the Windows command keeps --idle-only');
    }
    await page.selectOption('#platform', 'linux-static');
    if (!/ --idle-only/.test(await line())) problems.push('sparemine: --idle-only does not come back on Linux');

    // A pool typed in by hand is quoted, and half a thread is no thread count.
    await page.selectOption('#pool', 'custom');
    await page.fill('#pool-url', 'host:1; echo hi');
    if (!(await line()).includes("--url 'host:1; echo hi'")) {
      problems.push('sparemine: a pool typed in is not quoted');
    }
    await page.fill('#threads', '0.5');
    if (/--threads/.test(await line())) problems.push('sparemine: half a thread makes a --threads flag');

    // A copy button says how it went, and goes back to its label however often it is pressed.
    const copy = page.locator('[data-copy="oneliner"]');
    const label = await copy.textContent();
    await copy.click();
    await copy.click();
    await page.waitForTimeout(1600);
    if (await copy.textContent() !== label) problems.push(`sparemine: the copy button stays "${await copy.textContent()}"`);
    return problems;
  },
};

async function main([dir]) {
  if (!dir) throw new Error('usage: node smoke/smoke.js <site directory>');
  const site = resolve(dir);
  const server = await serve(site);
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const failures = [];
  try {
    for (const [path, check] of Object.entries(checks)) {
      const context = await browser.newContext({
        viewport: { width: 375, height: 800 }, hasTouch: true, ...(path.startsWith('/fair-pick/') ? LOCALES[path] || KOREAN : {}),
      });
      await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
      await context.route('**', (route) => (
        route.request().url().startsWith(base) ? route.continue() : route.abort()));
      await setups[path]?.(context);
      const page = await context.newPage();
      const problems = [];
      page.on('pageerror', (error) => problems.push(`script error: ${error.message}`));
      page.on('console', (message) => {
        // A file that does not load is told by its response below, and another site's is kept off.
        if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) {
          problems.push(`console error: ${message.text()}`);
        }
      });
      // The site's own files; an API's refusals are a check's to judge.
      page.on('response', (res) => {
        const url = new URL(res.url());
        if (res.url().startsWith(base) && res.status() >= 400 && !OPTIONAL.includes(url.pathname)) {
          problems.push(`${res.status()} ${url.pathname}`);
        }
      });
      await page.goto(base + path);
      await page.waitForLoadState('networkidle');
      try {
        problems.push(...await check(page, { base, site }));
      } catch (error) {
        problems.push(`the check stopped: ${error.message.split('\n')[0]}`);
      }
      const { scroll, width } = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth, width: document.documentElement.clientWidth,
      }));
      if (scroll > width) problems.push(`${scroll}px wide on a ${width}px screen`);
      console.log(`${problems.length ? 'FAIL' : 'ok  '} ${path}`);
      failures.push(...problems.map((problem) => `${path}: ${problem}`));
      await context.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  for (const failure of failures) console.error(failure);
  return failures.length ? 1 : 0;
}

process.exitCode = await main(process.argv.slice(2));
