// A poll, kept by a Durable Object of its own: what it holds, who may
// read and change it, and when it closes and goes. The Worker in worker.js
// routes each call here; see there for the calls. Two objects are not
// polls: GATE counts what each address makes, and RESEARCH keeps the
// records closed polls give to research (common/site/research.js).
//
// A date poll made here that asks for research gives its record itself:
// the moment it closes, by hand or at its deadline, its object builds the
// record from the ballots it keeps and hands it to RESEARCH, marked as
// from the server, so that only a poll that really closed gives one.
// Reopening the poll takes the record back until it closes again, and
// its maker's device gets the record's ID and key to show it and take it
// back. A record a device sends, from a poll kept in links, which no
// server sees, is marked as from a device.
//
// The PIN is kept as a salted hash, and the admin and ballot keys as
// hashes. Each address may get a poll's PIN wrong five times before it
// waits ten minutes, and the poll takes fifty wrong PINs an hour from
// everywhere before it stops taking any until the hour is out. A poll is
// deleted 60 days after it last changed.
//
// workerd takes every name the Worker's main module exports for an entry
// point, so the constants the tests read live here, not there.

import {
  LIMITS, checkBallot, checkPoll, nameKey, newPinProblem, pinProblem, researchStatus,
} from '../../../common/site/poll-rules.js';
import { donationOf, donationProblem, isToken } from '../../../common/site/research.js';
import { decide, tieKey } from '../../../common/site/social-choice.js';
import HOLIDAYS from '../../../common/site/holidays.json' with { type: 'json' };

const MINUTE = 60e3;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// How long a poll is kept after it last changed.
export const KEEP = 60 * DAY;

// Wrong PINs one address may try on a poll before it waits IP_LOCK, and
// wrong PINs a poll takes in an hour from everywhere.
export const IP_TRIES = 5;
export const IP_LOCK = 10 * MINUTE;
export const POLL_TRIES = 50;

// Polls one address may try to make in an hour.
export const CREATES = 20;

// The object that counts new polls and records. No group ID can be this.
export const GATE = '~gate';

// The object that keeps the records given to research. No group ID can be
// this either.
export const RESEARCH = '~research';

// Records one export answers with at most.
export const EXPORT_PAGE = 500;

export function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}

function problem(status, error, message, extra = {}) {
  return { status, body: { error, message, ...extra } };
}

export const WRONG = '그룹 ID나 PIN이 맞지 않아요.';
export const SIGNED_OUT = problem(401, 'token', '투표가 지워졌거나 PIN이 바뀌었어요. 다시 들어와 주세요.');
const NOT_ADMIN = problem(403, 'admin', '투표를 만든 사람만 할 수 있어요. 관리 코드를 넣어 주세요.');
const CLOSED = problem(423, 'closed', '마감된 투표예요.');

// A random key of `bytes` bytes, in base64url.
function randomKey(bytes = 18) {
  const raw = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...raw)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// A random whole number from 0 to n - 1, without modulo bias.
function randomBelow(n) {
  const limit = Math.floor(2 ** 32 / n) * n;
  const word = new Uint32Array(1);
  do crypto.getRandomValues(word); while (word[0] >= limit);
  return word[0] % n;
}

export async function sha256(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

// Whether two strings are equal, taking as long whichever character
// differs.
export function sameText(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const iso = (ms) => new Date(ms).toISOString();

// When a poll's object next has to act: at the deadline of a poll still
// open, to close it, else when it expires.
function wakeAt(poll) {
  const expires = Date.parse(poll.expiresAt);
  return !poll.closedAt && poll.deadline ? Math.min(Date.parse(poll.deadline), expires) : expires;
}

// Whether a poll's answers may go to research, and not which voter said what.
function researchOf(poll, ballots) {
  return researchStatus(Boolean(poll.research), ballots.map((ballot) => ballot.research));
}

// What the page may see of a poll and its ballots: no PIN hash and no
// keys, and until the poll closes who voted but not how, so that nobody
// votes by what the others did. Whether the API keeps the poll's record
// for research itself (`serverRecord`) is anyone's to see; the record's
// ID and key, with what is kept under them, only its maker's (`admin`).
function view(poll, ballots, admin = false) {
  const { id, kind, title, note, options, createdAt, deadline, closedAt, decision, expiresAt, slackEvery } = poll;
  const research = researchOf(poll, ballots);
  const donation = admin && poll.donation && {
    id: poll.donation.id,
    key: poll.donation.key,
    record: poll.donation.record || null,
    withdrawn: Boolean(poll.donation.withdrawn),
  };
  return {
    poll: {
      id, kind, title, note, options, createdAt, deadline, closedAt, decision, expiresAt, research,
      ...(slackEvery && { slackEvery }),
      ...(poll.serverRecord && { serverRecord: true }),
      ...(donation && { donation }),
    },
    ballots: ballots.map(({ id: ballotId, name, grades, at }) => ({
      id: ballotId, name, at, ...(closedAt && { grades }),
    })),
  };
}

// How long `key` must wait before trying another PIN, in ms, 0 for none.
function lockedFor(guard, key, now) {
  const ip = guard.ips[key];
  return Math.max(0, guard.window.until - now, ip ? ip.until - now : 0);
}

// Counts a wrong PIN from `key`, and gives how many more it may try.
function fail(guard, key, now) {
  const all = guard.window;
  if (now - all.start >= HOUR) Object.assign(all, { start: now, fails: 0, until: 0 });
  all.fails += 1;
  if (all.fails >= POLL_TRIES) all.until = all.start + HOUR;
  let ip = guard.ips[key];
  if (!ip || now - ip.at >= HOUR || (ip.until && ip.until <= now)) {
    ip = { fails: 0, at: now, until: 0 };
    guard.ips[key] = ip;
  }
  ip.fails += 1;
  ip.at = now;
  if (ip.fails >= IP_TRIES) ip.until = now + IP_LOCK;
  for (const [other, entry] of Object.entries(guard.ips)) {
    if (entry.until <= now && now - entry.at >= HOUR) delete guard.ips[other];
  }
  return Math.max(0, Math.min(IP_TRIES - ip.fails, POLL_TRIES - all.fails));
}

function lockedProblem(wait) {
  return problem(429, 'locked', `PIN을 여러 번 틀려서 잠겼어요. ${Math.ceil(wait / MINUTE)}분 뒤에 다시 해 주세요.`, {
    retryAfter: Math.ceil(wait / 1000),
  });
}

// One poll, or under the name GATE the count of polls each address makes,
// or under RESEARCH the records polls give to research.
export class Poll {
  constructor(state, env) {
    this.storage = state.storage;
    // The bindings, through which a poll reaches RESEARCH.
    this.env = env;
    // Tests set the clock.
    this.now = env?.clock || Date.now;
    this.queue = Promise.resolve();
  }

  async fetch(request) {
    const action = new URL(request.url).pathname.slice(1);
    const input = await request.json();
    const { status, body } = await this.serialize(() => this.handle(action, input));
    return json(status, body);
  }

  // Goes off at an open poll's deadline, which closes it and keeps its
  // record for research even when nobody opens it again, and when a poll
  // expires, which deletes it. One that goes off early, as one left from
  // before may, is set again.
  async alarm() {
    await this.serialize(async () => {
      const poll = await this.storage.get('poll');
      if (!poll) return;
      const now = this.now();
      const ballots = (await this.storage.get('ballots')) || [];
      if (Date.parse(poll.expiresAt) <= now) {
        await this.keepRecord(poll, ballots);
        await this.storage.deleteAll();
        return;
      }
      if (this.settle(poll, ballots, now)) await this.save(poll, ballots, now);
      await this.keepRecord(poll, ballots);
      await this.storage.setAlarm(wakeAt(poll));
    });
  }

  // Runs `task` after every task before it, so that what one call reads
  // no other call changes before it writes, however long it waits on a hash.
  serialize(task) {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => {});
    return run;
  }

  async save(poll, ballots, now) {
    poll.expiresAt = iso(now + KEEP);
    await this.storage.put({ poll, ballots });
    await this.storage.setAlarm(wakeAt(poll));
  }

  // Brings what RESEARCH keeps of this poll in line with it: the record of
  // its ballots while it is closed, its voters went along and its maker has
  // not taken it back, else nothing. A poll made before the API kept
  // records itself has its maker's device send them, and none from here.
  // What RESEARCH did not take is tried again on the poll's next call.
  async keepRecord(poll, ballots) {
    if (!poll.serverRecord) return;
    const donation = poll.donation || { id: randomKey(18), key: randomKey(18), record: null };
    const want = poll.closedAt && researchOf(poll, ballots) === 'ok' && !donation.withdrawn
      ? donationOf({ options: poll.options, ballots, slackEvery: poll.slackEvery }, HOLIDAYS.dates)
      : null;
    if (JSON.stringify(want) === JSON.stringify(donation.record || null)) return;
    const answer = want
      ? await this.research('record', { id: donation.id, key: donation.key, record: want })
      : await this.research('unrecord', { id: donation.id });
    if (answer === 410) Object.assign(donation, { record: null, withdrawn: true });
    else if (answer >= 200 && answer < 300) donation.record = want;
    else return;
    poll.donation = donation;
    await this.storage.put('poll', poll);
  }

  // Asks RESEARCH to keep or drop a record, and gives the status it
  // answered with, or 0 when it could not be reached.
  async research(action, input) {
    try {
      const { POLLS } = this.env;
      const res = await POLLS.get(POLLS.idFromName(RESEARCH)).fetch(`https://poll/${action}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(input),
      });
      return res.status;
    } catch {
      return 0;
    }
  }

  // Counted with the slack the poll was made with, none for one made
  // before the rule had any.
  decisionOf(poll, ballots) {
    return decide(poll.kind, ballots, poll.options.length, poll.draws || {}, poll.slackEvery);
  }

  // Closes a poll whose deadline has passed; says whether it did.
  settle(poll, ballots, now) {
    if (poll.closedAt || !poll.deadline || Date.parse(poll.deadline) > now) return false;
    poll.closedAt = poll.deadline;
    poll.decision = this.decisionOf(poll, ballots);
    return true;
  }

  async handle(action, input) {
    const now = this.now();
    if (action === 'gate') return this.gate(input, now);
    if (action === 'create') return this.create(input, now);
    if (action === 'donate') return this.donate(input, now);
    if (action === 'withdraw') return this.withdraw(input, now);
    if (action === 'donations') return this.donations(input);
    // From a poll's object, never from the Worker's routes.
    if (action === 'record') return this.record(input, now);
    if (action === 'unrecord') return this.unrecord(input);
    const poll = await this.storage.get('poll');
    if (!poll) return action === 'enter' ? problem(401, 'wrong', WRONG) : SIGNED_OUT;
    if (action === 'enter') return this.enter(poll, input, now);

    const { token, adminKey } = input.auth;
    const admin = typeof adminKey === 'string' && adminKey !== '' && sameText(await sha256(adminKey), poll.adminHash);
    if (!admin && !sameText(token, poll.memberToken)) return SIGNED_OUT;
    const ballots = (await this.storage.get('ballots')) || [];
    if (this.settle(poll, ballots, now)) await this.save(poll, ballots, now);
    await this.keepRecord(poll, ballots);

    switch (action) {
      case 'get':
        return { status: 200, body: view(poll, ballots, admin) };
      case 'vote':
        return this.vote(poll, ballots, input, now, admin);
      case 'unvote':
        return this.unvote(poll, ballots, input, now, admin);
      case 'close':
        // Anyone with the PIN may close the poll, so that it decides even
        // when its maker has lost the admin key; reopening it is the maker's.
        if (!poll.closedAt) {
          poll.closedAt = iso(now);
          poll.decision = this.decisionOf(poll, ballots);
          await this.save(poll, ballots, now);
          await this.keepRecord(poll, ballots);
        }
        return { status: 200, body: view(poll, ballots, admin) };
      case 'draw': {
        // The roulette among the options level at the top, which anyone with
        // the PIN may spin: drawn here, once for each set of them, so that
        // neither who stops the wheel, nor when, nor closing again draws
        // another.
        if (!poll.closedAt) return problem(409, 'open', '마감한 뒤에 룰렛을 돌릴 수 있어요.');
        if (poll.decision?.pending) {
          const { tied } = poll.decision;
          poll.draws = { ...poll.draws, [tieKey(tied)]: tied[randomBelow(tied.length)] };
          poll.decision = this.decisionOf(poll, ballots);
          await this.save(poll, ballots, now);
        }
        return { status: 200, body: view(poll, ballots, admin) };
      }
      case 'reopen':
        if (!admin) return NOT_ADMIN;
        if (poll.closedAt) {
          poll.closedAt = null;
          poll.decision = null;
          if (poll.deadline && Date.parse(poll.deadline) <= now) poll.deadline = null;
          await this.save(poll, ballots, now);
          // Its voters may take their ballots back again until it closes.
          await this.keepRecord(poll, ballots);
        }
        return { status: 200, body: view(poll, ballots, admin) };
      case 'delete':
        if (!admin) return NOT_ADMIN;
        await this.storage.deleteAlarm();
        await this.storage.deleteAll();
        return { status: 200, body: { deleted: true } };
      default:
        return problem(404, 'route', '없는 요청이에요.');
    }
  }

  async gate({ key, what = 'create' }, now) {
    const counts = (await this.storage.get('gate')) || {};
    for (const [other, entry] of Object.entries(counts)) {
      if (now - entry.start >= HOUR) delete counts[other];
    }
    const entry = counts[key] || { start: now, count: 0 };
    if (entry.count >= CREATES) {
      const message = what === 'donate'
        ? '여기서 연구용 기록을 너무 많이 보냈어요. 한 시간쯤 뒤에 다시 해 주세요.'
        : '여기서 투표를 너무 많이 만들었어요. 한 시간쯤 뒤에 다시 해 주세요.';
      return problem(429, 'busy', message, {
        retryAfter: Math.ceil((entry.start + HOUR - now) / 1000),
      });
    }
    entry.count += 1;
    counts[key] = entry;
    await this.storage.put('gate', counts);
    return { status: 200, body: { ok: true } };
  }

  async create({ id, body }, now) {
    if (await this.storage.get('poll')) {
      return problem(409, 'taken', '이미 쓰고 있는 그룹 ID예요. 다른 ID를 정해 주세요.', { field: 'id' });
    }
    const pinError = newPinProblem(body.pin);
    if (pinError) return problem(400, 'invalid', pinError, { field: 'pin' });
    const checked = checkPoll(body, now);
    if (checked.problem) return problem(400, 'invalid', checked.problem);
    const salt = randomKey(16);
    const adminKey = randomKey();
    const poll = {
      v: 1,
      id,
      ...checked.poll,
      createdAt: iso(now),
      closedAt: null,
      decision: null,
      pinSalt: salt,
      pinHash: await sha256(`${salt}:${body.pin}`),
      memberToken: randomKey(),
      adminHash: await sha256(adminKey),
      // What the roulette drew, whoever spun it, by the options it was
      // spun among.
      draws: {},
      // A poll that asks for research gives its record from here
      // (keepRecord), and its maker's device sends none.
      ...(checked.poll.research && { serverRecord: true }),
    };
    await this.save(poll, [], now);
    return { status: 201, body: { token: poll.memberToken, adminKey, ...view(poll, []) } };
  }

  async enter(poll, { body, key }, now) {
    const guard = (await this.storage.get('guard')) || { ips: {}, window: { start: 0, fails: 0, until: 0 } };
    const wait = lockedFor(guard, key, now);
    if (wait > 0) return lockedProblem(wait);
    const { pin } = body;
    const right = !pinProblem(pin) && sameText(await sha256(`${poll.pinSalt}:${pin}`), poll.pinHash);
    if (!right) {
      const left = fail(guard, key, now);
      await this.storage.put('guard', guard);
      if (left === 0) return lockedProblem(lockedFor(guard, key, now));
      return problem(401, 'wrong', `${WRONG} ${left}번 더 틀리면 잠시 잠겨요.`, { left });
    }
    if (guard.ips[key]) {
      delete guard.ips[key];
      await this.storage.put('guard', guard);
    }
    const ballots = (await this.storage.get('ballots')) || [];
    if (this.settle(poll, ballots, now)) await this.save(poll, ballots, now);
    await this.keepRecord(poll, ballots);
    return { status: 200, body: { token: poll.memberToken, ...view(poll, ballots) } };
  }

  async vote(poll, ballots, { body, auth }, now, admin) {
    if (poll.closedAt) return CLOSED;
    const checked = checkBallot(body, poll);
    if (checked.problem) return problem(400, 'invalid', checked.problem);
    const { name, grades, research } = checked.ballot;
    let mine = null;
    if (typeof body.ballotId === 'string' && body.ballotId !== '') {
      mine = ballots.find((ballot) => ballot.id === body.ballotId);
      if (!mine) return problem(404, 'ballot', '고치려던 투표가 지워졌어요. 새로 투표해 주세요.');
      const owner = typeof auth.ballotKey === 'string' && sameText(await sha256(auth.ballotKey), mine.keyHash);
      if (!owner && !admin) return problem(403, 'ballot-key', '이 기기에서 한 투표가 아니라서 고칠 수 없어요.');
    }
    if (ballots.some((ballot) => ballot !== mine && nameKey(ballot.name) === nameKey(name))) {
      return problem(409, 'name', '같은 이름으로 한 투표가 이미 있어요. 내 투표라면 처음 투표한 기기에서 고치거나, 투표를 만든 사람에게 지워 달라고 하세요.', {
        field: 'name',
      });
    }
    let ballotKey;
    if (mine) {
      Object.assign(mine, { name, grades, research, at: iso(now) });
    } else {
      if (ballots.length >= LIMITS.ballots) {
        return problem(409, 'full', `한 투표에는 ${LIMITS.ballots}명까지 참여할 수 있어요.`);
      }
      ballotKey = randomKey();
      mine = { id: randomKey(9), name, grades, research, keyHash: await sha256(ballotKey), at: iso(now) };
      ballots.push(mine);
    }
    await this.save(poll, ballots, now);
    return { status: 200, body: { ballotId: mine.id, ...(ballotKey && { ballotKey }), ...view(poll, ballots, admin) } };
  }

  async unvote(poll, ballots, { ballotId, auth }, now, admin) {
    if (poll.closedAt) return CLOSED;
    const index = ballots.findIndex((ballot) => ballot.id === ballotId);
    if (index < 0) return problem(404, 'ballot', '이미 지워진 투표예요.');
    const owner = typeof auth.ballotKey === 'string' && sameText(await sha256(auth.ballotKey), ballots[index].keyHash);
    if (!owner && !admin) return problem(403, 'ballot-key', '내 투표나, 투표를 만든 사람만 지울 수 있어요.');
    ballots.splice(index, 1);
    await this.save(poll, ballots, now);
    return { status: 200, body: view(poll, ballots, admin) };
  }

  // RESEARCH keeps each record under `d:` and its ID, with the hash of its
  // key, the month it came, and where it came from: `server` for one a
  // poll's object built from the ballots it keeps, `device` for one a
  // maker's device sent, which nothing checks came from a poll that closed.
  // An ID whose record was taken back is kept under `w:`, without the
  // record, so that nothing is kept under it again.

  // A record a maker's device sends, from a poll kept in links, under a
  // random ID and key of its own: sent again under the same ID and key, it
  // replaces what was kept. It never replaces a record built by a poll.
  async donate({ body }, now) {
    const { id, key, record } = body;
    if (!isToken(id) || !isToken(key) || donationProblem(record)) {
      return problem(400, 'invalid', '연구용 기록을 읽지 못했어요.');
    }
    if (await this.storage.get(`w:${id}`)) return problem(410, 'withdrawn', '지운 연구용 기록이에요.');
    const name = `d:${id}`;
    const had = await this.storage.get(name);
    if (had && (had.source === 'server' || !sameText(await sha256(key), had.keyHash))) {
      return problem(409, 'taken', '같은 이름의 연구용 기록이 이미 있어요.');
    }
    const month = had?.month || iso(now).slice(0, 7);
    await this.storage.put(name, { keyHash: had?.keyHash || await sha256(key), month, record, source: 'device' });
    return { status: had ? 200 : 201, body: { kept: true } };
  }

  // A record a poll's object built when the poll closed, under the ID and
  // key it drew for it, which replaces what it kept there before; 410 when
  // its maker has taken it back.
  async record({ id, key, record }, now) {
    if (!isToken(id) || !isToken(key) || donationProblem(record)) {
      return problem(400, 'invalid', '연구용 기록을 읽지 못했어요.');
    }
    if (await this.storage.get(`w:${id}`)) return problem(410, 'withdrawn', '지운 연구용 기록이에요.');
    const name = `d:${id}`;
    const had = await this.storage.get(name);
    if (had && !sameText(await sha256(key), had.keyHash)) {
      return problem(409, 'taken', '같은 이름의 연구용 기록이 이미 있어요.');
    }
    const month = had?.month || iso(now).slice(0, 7);
    await this.storage.put(name, { keyHash: had?.keyHash || await sha256(key), month, record, source: 'server' });
    return { status: had ? 200 : 201, body: { kept: true } };
  }

  // Drops the record of a poll that was reopened, until it closes again.
  async unrecord({ id }) {
    const name = `d:${id}`;
    const had = isToken(id) ? await this.storage.get(name) : null;
    if (had?.source === 'server') await this.storage.delete(name);
    return { status: 200, body: { kept: false } };
  }

  // Takes back a record, with the key it was kept under, for good.
  async withdraw({ id, key }, now) {
    const name = `d:${id}`;
    const had = isToken(id) ? await this.storage.get(name) : null;
    if (!had) return problem(404, 'gone', '이미 지워진 연구용 기록이에요.');
    if (!sameText(await sha256(key || ''), had.keyHash)) return problem(403, 'key', '이 기기에서 보낸 기록이 아니라서 지울 수 없어요.');
    await this.storage.delete(name);
    await this.storage.put(`w:${id}`, { month: iso(now).slice(0, 7) });
    return { status: 200, body: { deleted: true } };
  }

  // The records, EXPORT_PAGE at a time in the order of their IDs, each
  // without its key's hash; `after` is the ID the last page ended with. A
  // record kept before records said where they came from came from a
  // device.
  async donations({ after }) {
    const start = isToken(after) ? { startAfter: `d:${after}` } : {};
    const found = await this.storage.list({ prefix: 'd:', limit: EXPORT_PAGE + 1, ...start });
    const records = [...found].map(([name, { month, record, source = 'device' }]) => ({
      id: name.slice(2), month, source, record,
    }));
    const more = records.length > EXPORT_PAGE;
    const page = records.slice(0, EXPORT_PAGE);
    return { status: 200, body: { donations: page, next: more ? page[page.length - 1].id : null } };
  }
}
