// Draws the page's three views and keeps its polls: home, with the way
// into a poll and to a new one; the form for a new poll, with a Korean
// calendar for dates; and a poll, with the voter's ballot, the results and
// the maker's menu. With an API address in config.js the polls live on the
// API, which api.js calls; without one they live in links, which link.js
// seals and merges, and those that went round in links before the API came
// keep going there. What a poll may hold, how the group's choice is picked,
// what a poll gives to research and the calendar are in ../common/, which
// the API shares.

import { API_BASE, RESEARCH_BASE } from './config.js';
import { createClient } from './api.js';
import { createLinkClient, payloadsIn, randomId } from './link.js';
import {
  L, holidayName, holidayShort, lang, messageOf, plural, setLang, translateStatic,
} from './i18n.js';
import {
  MONTHS_EN, WEEKDAYS, WEEKDAYS_EN, dateLabel, dayKind, holidaysThrough, isDate, koreaDate, monthLabel, monthOf, monthWeeks,
  monthsBetween, shiftMonth, toggleAll, weekdayDates,
} from '../common/calendar.js';
import { $, el } from '../common/dom.js';
import * as pollRules from '../common/poll-rules.js';
import { donationOf } from '../common/research.js';
import { decide, mileage, otherRules, pairwise, pick, scoreOf } from '../common/social-choice.js';

const {
  DATE_GRADES, LIMITS, MEH, NO, RESEARCH_IN, RESEARCH_OUT, YES, checkBallot, checkPoll, cleanText, idProblem, lengthOf,
  newPinProblem, normalizeId, orderOf, pinProblem, pointsOf, weakPin,
} = pollRules;

// Where this browser keeps, for each poll it has been in, the token the
// PIN unlocked, the PIN, the maker's admin key, the keys of the ballots
// cast from it and the grades they were last sent with, which no one is
// told until the poll closes, whether each kept the poll out of research,
// as voters could until the page told them that voting goes along, and on
// the maker's device what went to research:
// { [id]: { token, pin, adminKey, keys, mine, optOut, current, title, kind, seen, donation } },
// `donation` { id, key, sent, failed, withdrawn }.
const STORE_KEY = 'fair-pick.polls';

// Where this browser keeps, when polls live in links, each poll it has by
// group ID: { uid, key, state }.
const LINKS_KEY = 'fair-pick.links';

// How many months past this one the calendar goes.
const MONTHS_AHEAD = 12;

// What each kind of poll is called, and examples for a choice poll's options.
const kindName = (kind) => (kind === 'date' ? L('날짜 투표', 'date poll') : L('장소·메뉴 투표', 'place poll'));
const choiceExamples = () => L(['예: 삼겹살집', '예: 횟집', '예: 중식당'], ['e.g. Korean BBQ', 'e.g. Sushi bar', 'e.g. Dim sum']);

// The weekdays as the page speaks.
const weekdays = () => (lang() === 'en' ? WEEKDAYS_EN : WEEKDAYS);

let linkMemory = null;
const linkStorage = {
  read() {
    try {
      const raw = localStorage.getItem(LINKS_KEY);
      return raw === null ? linkMemory : JSON.parse(raw);
    } catch {
      return linkMemory;
    }
  },
  write(polls) {
    linkMemory = polls;
    try {
      localStorage.setItem(LINKS_KEY, JSON.stringify(polls));
    } catch {
      // `linkMemory` keeps them as long as the page.
    }
  },
};

// Whether this device keeps the poll `id` in links.
function keptInLinks(id) {
  return Boolean(linkStorage.read()?.[id]);
}

// Whether the page at `url` keeps its poll in links though there is an
// API: one a link brings, one waiting for its group ID and PIN, or one
// this device keeps in links. So the polls that went round in links before
// the API keep going there, each page of theirs loading on its own, while
// home and every new poll go to the API.
function linksFor({ search, hash }) {
  if (payloadsIn(hash).length > 0) return true;
  const params = new URLSearchParams(search);
  if (params.has('new')) return false;
  if (params.has('join')) return true;
  return params.has('g') && keptInLinks(normalizeId(params.get('g')));
}

// Polls live on the API when config.js names one, and in links otherwise,
// as do those of the pages linksFor names.
const LINKS = !API_BASE || linksFor(location);

// The rules the links check a poll by, saying what is wrong as the page speaks.
const linkRules = () => ({
  ...pollRules,
  isDate,
  checkPoll: (input, now) => checkPoll(input, now, lang()),
  checkBallot: (input, poll) => checkBallot(input, poll, lang()),
  idProblem: (id) => idProblem(id, lang()),
  pinProblem: (pin) => pinProblem(pin, lang()),
  newPinProblem: (pin) => newPinProblem(pin, lang()),
});
const linkClient = () => createLinkClient({ rules: linkRules(), decide, storage: linkStorage });
const api = LINKS ? linkClient() : createClient(API_BASE);

const pad = (n) => String(n).padStart(2, '0');

const state = {
  holidays: {},
  through: null,
  today: koreaDate(),
  route: { view: 'home' },
  // The form for a new poll. A date poll's dates may be split into times:
  // `slots` every date has, but those a date leaves out (`slotsOff`, by
  // date, their slotKey), and those a date has of its own (`ownSlots`, by
  // date); `hours` whether the grid of hours is open, and `addingSlot` the
  // date whose own time is being typed in.
  kind: 'date',
  month: null,
  picked: new Set(),
  slots: [],
  slotsOff: new Map(),
  ownSlots: new Map(),
  hours: false,
  addingSlot: null,
  choices: ['', ''],
  // The poll shown, its ballots and when they were loaded, and the ballot
  // being filled in: { pollId, ballotId, count, name, grades, order }, as
  // ensureDraft makes it. It outlives a reload of the poll, so what the
  // voter has picked stays picked.
  poll: null,
  ballots: [],
  loadedAt: 0,
  draft: null,
  justMade: false,
  flash: '',
  // In link mode: a link's payload waiting for its group ID and PIN, the
  // link that carries this device's poll, the names cast from more than one
  // phone, and what to say once the poll shows.
  pending: null,
  link: '',
  sameNames: [],
  notice: '',
};

// What this browser keeps. Without storage it lasts as long as the page.
let memory = {};

function loadStore() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw === null) return memory;
    const store = JSON.parse(raw);
    return store && typeof store === 'object' && !Array.isArray(store) ? store : memory;
  } catch {
    return memory;
  }
}

function saveStore(store) {
  memory = store;
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(store));
  } catch {
    // `memory` keeps it.
  }
}

function entryOf(id) {
  return loadStore()[id] || null;
}

function updateEntry(id, patch) {
  const store = loadStore();
  store[id] = { ...(store[id] || {}), ...patch, seen: Date.now() };
  saveStore(store);
  return store[id];
}

function forgetEntry(id) {
  const store = loadStore();
  delete store[id];
  saveStore(store);
}

function authOf(entry) {
  return { token: entry?.token || '', adminKey: entry?.adminKey || '' };
}

function say(id, text = '', ok = false) {
  const node = $(id);
  if (!node) return;
  node.textContent = text;
  node.classList.toggle('ok', ok);
}

// Runs `task` while `button` says it is busy, and not again until it is done.
async function withBusy(button, task) {
  if (button.getAttribute('aria-busy') === 'true') return undefined;
  button.setAttribute('aria-busy', 'true');
  try {
    return await task();
  } finally {
    button.removeAttribute('aria-busy');
  }
}

// Draws `container` again with `draw`, and puts the focus back on what had
// it, found by its data-focus, or on `fallback` when that is gone.
function keepFocus(container, draw, fallback) {
  const had = container.contains(document.activeElement) ? document.activeElement.dataset.focus : null;
  draw();
  if (!had) return;
  const again = container.querySelector(`[data-focus="${CSS.escape(had)}"]`);
  const target = again && !again.disabled ? again : fallback?.();
  target?.focus();
}

const copyTimers = new WeakMap();

// Copies `text` and says so on `button` for a moment.
async function copyText(text, button) {
  const label = button.dataset.label || button.textContent;
  button.dataset.label = label;
  let ok = false;
  try {
    await navigator.clipboard.writeText(text);
    ok = true;
  } catch {
    const area = el('textarea', { class: 'offscreen', readonly: true, 'aria-hidden': 'true' });
    area.value = text;
    document.body.append(area);
    area.select();
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    area.remove();
  }
  button.textContent = ok ? L('복사했어요', 'Copied') : L('복사 실패', 'Copy failed');
  clearTimeout(copyTimers.get(button));
  copyTimers.set(button, setTimeout(() => {
    button.textContent = label;
  }, 1500));
}

// A time in Korea as the page speaks: 12월 1일 (화) 오후 2:42, or
// Tue, Dec 1, 2:42 PM KST.
const TIME = {
  ko: new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', weekday: 'short', hour: 'numeric', minute: '2-digit',
  }),
  en: new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Seoul', month: 'short', day: 'numeric', weekday: 'short', hour: 'numeric', minute: '2-digit',
  }),
};

function timeText(iso) {
  return lang() === 'en' ? `${TIME.en.format(new Date(iso))} KST` : TIME.ko.format(new Date(iso));
}

function thisYear() {
  return Number(state.today.slice(0, 4));
}

// What option `index` of `poll` says, and for a date how the calendar
// marks it, the holiday it is, and the time on it, if it is one.
function optionOf(poll, index) {
  const option = poll.options[index];
  if (poll.kind !== 'date') return { text: option.label, day: option.label, mark: '', holiday: null, slot: null };
  const day = dateLabel(option.date, thisYear(), lang());
  return {
    text: option.slot ? `${day} ${option.slot}` : day,
    day,
    mark: dayKind(option.date, state.holidays),
    holiday: holidayName(state.holidays[option.date]) || null,
    slot: option.slot || null,
  };
}

function optionNode(poll, index, tag = 'span') {
  const { day, mark, holiday, slot } = optionOf(poll, index);
  return [
    el(tag, { class: `opt ${mark}` }, day, slot && [' ', el('span', { class: 'opt-slot' }, slot)]),
    holiday && el('span', { class: 'tag holiday' }, holiday),
  ];
}

// Whether a date poll's dates are split into times.
function isSplit(poll) {
  return poll.kind === 'date' && poll.options.some((option) => option.slot);
}

// What a date poll's options are called in a sentence: days, or times
// once its dates are split into them. In Korean the two take the same
// particles (날이, 시간이), so a sentence holds either.
function unitOf(poll) {
  return isSplit(poll) ? L('시간', 'time') : L('날', 'day');
}

// When, pointing at the day or the time: 이날, 이 시간에; on this day, at
// this time.
function thatUnit(poll, near = '이') {
  if (lang() === 'en') return isSplit(poll) ? `at ${near === '이' ? 'this' : 'that'} time` : `on ${near === '이' ? 'this' : 'that'} day`;
  return isSplit(poll) ? `${near} 시간에` : `${near}날`;
}

// --- Views -----------------------------------------------------------------

function readRoute() {
  const params = new URLSearchParams(location.search);
  if (params.has('new')) return { view: 'create' };
  if (params.has('join')) return { view: 'poll', join: true };
  if (params.has('g')) return { view: 'poll', id: normalizeId(params.get('g')) };
  return { view: 'home' };
}

function navigate(search, { replace = false } = {}) {
  const url = search || location.pathname;
  // A page that keeps its poll the other way loads on its own.
  if (API_BASE && linksFor(new URL(url, location.href)) !== LINKS) {
    location[replace ? 'replace' : 'assign'](url);
    return;
  }
  history[replace ? 'replaceState' : 'pushState'](null, '', url);
  show();
}

function show() {
  state.route = readRoute();
  const { view } = state.route;
  for (const name of ['home', 'create', 'poll']) $(`view-${name}`).hidden = name !== view;
  if (view === 'home') showHome();
  else if (view === 'create') showCreate();
  else showPoll(state.route.id);
  renderFoot();
  window.scrollTo(0, 0);
}

// The foot tells what date polls give to research: on home, on the form
// while it makes a date poll, and on a date poll. A place poll gives
// nothing, so the form making one and its page leave it out, as does a
// poll's page until the poll has loaded.
function renderFoot() {
  const { view, id } = state.route;
  let kind = 'date';
  if (view === 'create') kind = state.kind;
  else if (view === 'poll') kind = state.poll && state.poll.id === id ? state.poll.kind : null;
  $('research-foot').hidden = !RESEARCH_BASE || kind !== 'date';
}

// --- Home ------------------------------------------------------------------

function showHome() {
  document.title = L('모임 투표', 'Group Vote');
  say('home-message', state.flash, true);
  state.flash = '';
  say('enter-message');
  const entries = Object.entries(loadStore())
    .filter(([, entry]) => entry.token || entry.adminKey)
    .sort(([, a], [, b]) => (b.seen || 0) - (a.seen || 0));
  $('recent-section').hidden = entries.length === 0;
  $('recent').replaceChildren(...entries.map(([id, entry]) => el('li', null,
    el('a', { href: `?g=${encodeURIComponent(id)}`, 'data-nav': true },
      el('strong', null, entry.title || id),
      el('span', null, `${entry.kind ? kindName(entry.kind) : L('투표', 'poll')} · ${id}`)))));
}

async function onEnter(event) {
  event.preventDefault();
  const id = normalizeId($('enter-id').value);
  const pin = $('enter-pin').value.trim();
  const problem = idProblem(id, lang()) || pinProblem(pin, lang());
  if (problem) {
    say('enter-message', problem);
    return;
  }
  say('enter-message');
  await withBusy($('enter-submit'), async () => {
    try {
      // A poll this device keeps in links from before the API opens there.
      const data = await (!LINKS && keptInLinks(id) ? linkClient() : api).enter(id, pin);
      updateEntry(id, { token: data.token, pin, title: data.poll.title, kind: data.poll.kind });
      $('enter-pin').value = '';
      take(data);
      navigate(`?g=${encodeURIComponent(id)}`);
    } catch (error) {
      say('enter-message', messageOf(error.message));
    }
  });
}

// --- A new poll ------------------------------------------------------------

function showCreate() {
  document.title = L('새 투표 · 모임 투표', 'New poll · Group Vote');
  state.today = koreaDate();
  for (const date of [...state.picked]) if (date < state.today) dropDate(date);
  const first = monthOf(state.today);
  if (!state.month || monthsBetween(first, state.month) < 0) state.month = first;
  const now = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 16);
  $('deadline-input').min = now;
  renderKind();
  renderPicker();
  renderSlots();
  renderChoices();
}

function renderKind() {
  for (const radio of document.querySelectorAll('input[name="kind"]')) radio.checked = radio.value === state.kind;
  $('dates-fieldset').hidden = state.kind !== 'date';
  $('slots-fieldset').hidden = state.kind !== 'date';
  $('picked-box').hidden = state.kind !== 'date';
  $('choices-fieldset').hidden = state.kind === 'date';
  // Only a date poll counts who cannot come, so only it may have slack.
  $('slack-fieldset').hidden = state.kind !== 'date';
  // Only a date poll may go to research, and only when the page has somewhere to send it.
  $('research-fieldset').hidden = !RESEARCH_BASE || state.kind !== 'date';
  renderFoot();
}

function moveMonth(step) {
  const first = monthOf(state.today);
  const next = shiftMonth(state.month, step);
  const offset = monthsBetween(first, next);
  if (offset < 0 || offset > MONTHS_AHEAD) return;
  state.month = next;
  keepFocus($('picker'), renderPicker, () => $('picker').querySelector('.cal-nav:not(:disabled)'));
}

function pickDates(next) {
  if (next.size > LIMITS.dates) {
    say('create-message', L(`날짜는 ${LIMITS.dates}개까지 고를 수 있어요.`, `Pick at most ${LIMITS.dates} dates.`));
    return;
  }
  say('create-message');
  for (const date of [...state.picked]) if (!next.has(date)) dropDate(date);
  state.picked = next;
  keepFocus($('picker'), renderPicker);
  renderPicked();
}

// Takes date `date` out of the new poll, with what it had of its own times.
function dropDate(date) {
  state.picked.delete(date);
  state.slotsOff.delete(date);
  state.ownSlots.delete(date);
  if (state.addingSlot === date) state.addingSlot = null;
}

function pickDate(iso) {
  const next = new Set(state.picked);
  if (next.has(iso)) next.delete(iso);
  else next.add(iso);
  pickDates(next);
}


function renderPicker() {
  const at = state.month;
  const offset = monthsBetween(monthOf(state.today), at);
  const prefix = `${at.year}-${pad(at.month)}`;
  const head = el('div', { class: 'cal-head' },
    el('button', {
      type: 'button', class: 'cal-nav', 'aria-label': L('이전 달', 'Previous month'), 'data-focus': 'prev', disabled: offset <= 0,
      onclick: () => moveMonth(-1),
    }, '‹'),
    el('strong', { 'aria-live': 'polite' }, monthLabel(at.year, at.month, lang())),
    el('button', {
      type: 'button', class: 'cal-nav', 'aria-label': L('다음 달', 'Next month'), 'data-focus': 'next', disabled: offset >= MONTHS_AHEAD,
      onclick: () => moveMonth(1),
    }, '›'));

  const heads = weekdays().map((name, weekday) => {
    const cls = `cal-wd${weekday === 0 ? ' sun' : weekday === 6 ? ' sat' : ''}`;
    const dates = weekdayDates(at.year, at.month, weekday, state.today);
    if (dates.length === 0) return el('span', { class: cls }, name);
    const all = dates.every((date) => state.picked.has(date));
    return el('button', {
      type: 'button', class: cls, 'data-focus': `wd:${weekday}`,
      'aria-label': L(`${at.month}월의 ${name}요일 ${all ? '모두 빼기' : '모두 고르기'}`,
        `${all ? 'Take out' : 'Pick'} every ${name} of ${monthLabel(at.year, at.month, 'en')}`),
      onclick: () => pickDates(toggleAll(state.picked, dates)),
    }, name);
  });

  const days = monthWeeks(at.year, at.month).flat().map((iso) => {
    if (!iso) return el('span', { class: 'cal-blank', 'aria-hidden': 'true' });
    const holiday = state.holidays[iso];
    const picked = state.picked.has(iso);
    return el('button', {
      type: 'button',
      class: `cal-day ${dayKind(iso, state.holidays)}${picked ? ' picked' : ''}${iso === state.today ? ' today' : ''}`,
      'aria-pressed': String(picked),
      'aria-label': `${dateLabel(iso, 0, lang())}${holiday ? `, ${holidayName(holiday)}` : ''}${iso === state.today ? L(', 오늘', ', today') : ''}`,
      'data-focus': iso,
      'data-date': iso,
      disabled: iso < state.today,
      onclick: () => pickDate(iso),
    }, el('span', { class: 'day-num' }, String(Number(iso.slice(8)))),
    holiday && el('span', { class: 'day-note', 'aria-hidden': 'true' }, holidayShort(holiday)));
  });

  const holidays = Object.entries(state.holidays).filter(([date]) => date.startsWith(prefix));
  const unknown = state.through !== null && `${prefix}-01` > state.through;
  const dayOf = (date) => L(`${Number(date.slice(8))}일`, `${MONTHS_EN[at.month - 1].slice(0, 3)} ${Number(date.slice(8))}`);
  const note = holidays.length
    ? el('p', { class: 'cal-holidays' }, L('이 달의 공휴일: ', 'Public holidays this month: '), holidays.map(([date, name], i) => [
      i ? ', ' : '', el('b', null, dayOf(date)), ` ${holidayName(name)}`]))
    : unknown && el('p', { class: 'cal-holidays' }, L('이 달의 공휴일은 아직 발표되지 않아 표시하지 않았어요.',
      'The public holidays of this month are not out yet, so none are shown.'));
  $('picker').replaceChildren(head, el('div', { class: 'cal-grid' }, heads, days), note || '');
}

// --- Times on the dates of a new poll ---------------------------------------

// What every date may be split into at once, as the page speaks: nothing,
// the day in halves or by its meals; or hours picked from a grid, 8시 to
// 22시, or 8 AM to 10 PM.
const slotPresets = () => L([
  ['날짜만', []],
  ['오전·오후', ['오전', '오후']],
  ['아침·점심·저녁', ['아침', '점심', '저녁']],
], [
  ['Dates only', []],
  ['Morning · Afternoon', ['Morning', 'Afternoon']],
  ['Breakfast · Lunch · Dinner', ['Breakfast', 'Lunch', 'Dinner']],
]);
const hours = () => Array.from({ length: 15 }, (_, i) => {
  const hour = i + 8;
  return L(`${hour}시`, `${hour > 12 ? hour - 12 : hour} ${hour < 12 ? 'AM' : 'PM'}`);
});

// What two names of a time compare as, as poll-rules.js compares them.
const slotKey = (slot) => cleanText(slot).toLowerCase();

// The hour a part of the day stands for, when it is named alone.
const DAY_PARTS = {
  새벽: 4, 아침: 8, 오전: 10, 브런치: 11, 점심: 12, 낮: 13, 오후: 15, 저녁: 18, 밤: 21,
  dawn: 5, breakfast: 8, morning: 10, brunch: 11, noon: 12, lunch: 12, afternoon: 15, evening: 18, dinner: 19, night: 21,
};

// The minutes after midnight a time's name stands for, or null when it
// names none: 19:30, 13시, 7시 반, 오후 2시, 저녁 7시, 점심, 7 PM, 7:30pm,
// lunch. An hour from 1 to 7 alone, in Korean, is taken for the
// afternoon, as a dinner at 7 is at 19:00.
function minuteOf(slot) {
  const text = slot.replace(/\s+/g, '').toLowerCase();
  if (Object.hasOwn(DAY_PARTS, text)) return DAY_PARTS[text] * 60;
  const clock = /^(\d{1,2}):(\d{2})$/.exec(text);
  if (clock) {
    const [hour, minute] = [Number(clock[1]), Number(clock[2])];
    return hour < 24 && minute < 60 ? hour * 60 + minute : null;
  }
  const english = /^(\d{1,2})(?::(\d{2}))?(am|pm)$/.exec(text);
  if (english) {
    const [hour, minute] = [Number(english[1]), Number(english[2] || 0)];
    if (hour < 1 || hour > 12 || minute >= 60) return null;
    return ((hour % 12) + (english[3] === 'pm' ? 12 : 0)) * 60 + minute;
  }
  const said = /^(새벽|아침|오전|점심|낮|오후|저녁|밤)?(\d{1,2})시(?:(\d{1,2})분|(반))?$/.exec(text);
  if (!said) return null;
  const [, part, h, m, half] = said;
  let hour = Number(h);
  const minute = half ? 30 : Number(m || 0);
  if (hour > 24 || minute >= 60) return null;
  if (part === '점심') hour += hour < 6 ? 12 : 0;
  else if (part ? ['낮', '오후', '저녁', '밤'].includes(part) : hour >= 1 && hour <= 7) hour += hour < 12 ? 12 : 0;
  return hour * 60 + minute;
}

// `slots` in the order of the day when every one of them names a time,
// else as they are.
function inDayOrder(slots) {
  const minutes = slots.map(minuteOf);
  if (minutes.some((minute) => minute === null)) return slots;
  return slots.map((slot, i) => [slot, minutes[i]]).sort((a, b) => a[1] - b[1]).map(([slot]) => slot);
}

// The times date `date` of the new poll is split into: those of every
// date it keeps, and its own; none for a whole day.
function slotsOf(date) {
  const off = state.slotsOff.get(date);
  return inDayOrder([...state.slots.filter((slot) => !off?.has(slotKey(slot))), ...(state.ownSlots.get(date) || [])]);
}

// Whether any date of the new poll is split into times.
function slotted() {
  return state.slots.length > 0 || [...state.ownSlots.values()].some((own) => own.length > 0);
}

// The options of the new date poll: each picked date whole, or each of
// its times.
function dateOptions() {
  return [...state.picked].sort().flatMap((date) => {
    const slots = slotsOf(date);
    return slots.length ? slots.map((slot) => ({ date, slot })) : [{ date }];
  });
}

// A time as typed in, cleaned, or null with what is wrong said at `where`.
function newSlot(value, where) {
  const slot = cleanText(value);
  if (!slot) return null;
  if (lengthOf(slot) > LIMITS.slot) {
    say(where, L(`시간대 이름은 ${LIMITS.slot}자까지 쓸 수 있어요.`, `A time's name takes at most ${LIMITS.slot} characters.`));
    return null;
  }
  return slot;
}

// Splits every date into `slots`, as a preset does, and drops what each
// date had of its own.
function setSlots(slots, { hours = false } = {}) {
  state.slots = inDayOrder([...slots]);
  state.slotsOff = new Map();
  state.ownSlots = new Map();
  state.hours = hours;
  state.addingSlot = null;
  say('slot-message');
  renderSlots();
}

// Adds a time every date is split into; a date that had it of its own
// now has it with the others. Says whether it did.
function addSlot(value) {
  const slot = newSlot(value, 'slot-message');
  if (!slot) return false;
  const key = slotKey(slot);
  if (state.slots.some((other) => slotKey(other) === key)) {
    say('slot-message', L('이미 있는 시간대예요.', 'That time is already there.'));
    return false;
  }
  for (const [date, own] of state.ownSlots) state.ownSlots.set(date, own.filter((other) => slotKey(other) !== key));
  state.slots = inDayOrder([...state.slots, slot]);
  say('slot-message');
  renderSlots();
  return true;
}

function removeSlot(slot) {
  const key = slotKey(slot);
  state.slots = state.slots.filter((other) => slotKey(other) !== key);
  for (const off of state.slotsOff.values()) off.delete(key);
  say('slot-message');
  renderSlots();
}

// Leaves out time `slot` of every date on date `date` alone, or takes it
// back there.
function toggleDateSlot(date, slot) {
  const key = slotKey(slot);
  const off = new Set(state.slotsOff.get(date));
  if (off.has(key)) off.delete(key);
  else off.add(key);
  state.slotsOff.set(date, off);
  keepFocus($('picked-list'), renderPicked);
}

// Adds a time of its own to date `date`; one every date has comes back
// on there instead. Says whether it did.
function addOwnSlot(date, value) {
  const slot = newSlot(value, 'slot-message');
  if (!slot) return false;
  const key = slotKey(slot);
  const off = state.slotsOff.get(date);
  if (state.slots.some((other) => slotKey(other) === key)) {
    off?.delete(key);
  } else {
    const own = state.ownSlots.get(date) || [];
    if (own.some((other) => slotKey(other) === key)) {
      say('slot-message', L('그날에 이미 있는 시간대예요.', 'That date has that time already.'));
      return false;
    }
    state.ownSlots.set(date, [...own, slot]);
  }
  say('slot-message');
  state.addingSlot = null;
  renderPicked();
  $('picked-list').querySelector(`[data-focus="more:${date}"]`)?.focus();
  return true;
}

function removeOwnSlot(date, slot) {
  const key = slotKey(slot);
  state.ownSlots.set(date, (state.ownSlots.get(date) || []).filter((other) => slotKey(other) !== key));
  keepFocus($('picked-list'), renderPicked, () => $('picked-list').querySelector(`[data-focus="more:${date}"]`));
}

// Enter in a box that adds a time adds it, and does not send the form.
function onSlotKey(event, add) {
  if (event.key === 'Enter') {
    event.preventDefault();
    add();
  } else if (event.key === 'Escape' && state.addingSlot) {
    const date = state.addingSlot;
    state.addingSlot = null;
    renderPicked();
    $('picked-list').querySelector(`[data-focus="more:${date}"]`)?.focus();
  }
}

function addTypedSlot() {
  if (addSlot($('slot-input').value)) $('slot-input').value = '';
}

function renderSlots() {
  const keys = state.slots.map(slotKey).join('|');
  const presets = slotPresets().map(([name, slots], i) => el('button', {
    type: 'button', class: 'act', 'data-focus': `preset:${i}`,
    'aria-pressed': String(!state.hours && keys === slots.map(slotKey).join('|')),
    onclick: () => setSlots(slots),
  }, name));
  presets.push(el('button', {
    type: 'button', class: 'act', 'data-focus': 'preset:hours', 'aria-pressed': String(state.hours),
    'aria-expanded': String(state.hours), 'aria-controls': 'slot-hours',
    onclick: () => {
      // The grid starts from no hours, unless every time is one of its hours already.
      if (!state.hours && !state.slots.every((slot) => hours().includes(slot))) setSlots([], { hours: true });
      else {
        state.hours = !state.hours;
        renderSlots();
      }
    },
  }, L('시각 고르기', 'Pick hours')));
  keepFocus($('slot-presets'), () => $('slot-presets').replaceChildren(...presets));
  $('slot-hours').hidden = !state.hours;
  keepFocus($('slot-hours'), () => $('slot-hours').replaceChildren(...hours().map((hour) => {
    const on = state.slots.includes(hour);
    return el('button', {
      type: 'button', class: 'hour', 'data-focus': `hour:${hour}`, 'aria-pressed': String(on),
      onclick: () => (on ? removeSlot(hour) : addSlot(hour)),
    }, hour);
  })));
  $('slot-list').hidden = state.slots.length === 0;
  keepFocus($('slot-list'), () => $('slot-list').replaceChildren(
    ...state.slots.map((slot) => el('li', null, el('button', {
      type: 'button', 'data-focus': `slot:${slotKey(slot)}`, 'aria-label': L(`모든 날짜에서 ${slot} 빼기`, `Take ${slot} off every date`),
      onclick: () => removeSlot(slot),
    }, slot, el('span', { class: 'x', 'aria-hidden': 'true' }, '×')))),
    el('li', { class: 'slot-clear' }, el('button', {
      type: 'button', 'data-focus': 'slot:clear', 'aria-label': L('모든 날짜에서 이 시간대들을 한 번에 빼기', 'Take all these times off every date at once'),
      onclick: clearSlots,
    }, L('모두 빼기', 'Remove all')))), () => $('slot-input'));
  renderPicked();
}

// Takes every time all dates have off all of them at once, as a preset
// put them on; the times a date has of its own stay, and 날짜만 takes
// those off too.
function clearSlots() {
  state.slots = [];
  state.slotsOff = new Map();
  say('slot-message');
  renderSlots();
}

// The dates picked, each with its times once any date is split: those of
// every date, each to leave out or take back on that date, those of its
// own, and a way to add one there.
function renderPicked() {
  const dates = [...state.picked].sort();
  const split = slotted();
  const count = state.kind === 'date' ? dateOptions().length : 0;
  const over = count > LIMITS.options.date;
  let said = L('아직 고른 날짜가 없어요.', 'No dates picked yet.');
  if (dates.length && !split) said = L(`${dates.length}개 골랐어요. (최대 ${LIMITS.dates}개)`, `${plural(dates.length, 'date')} picked (at most ${LIMITS.dates}).`);
  else if (dates.length) {
    said = L(`날짜 ${dates.length}개, 후보 ${count}개예요. (후보는 최대 ${LIMITS.options.date}개)`,
      `${plural(dates.length, 'date')}, ${plural(count, 'option')} (at most ${LIMITS.options.date} options).`);
    if (over) said += L(' 날짜나 시간대를 줄여 주세요.', ' Take out some dates or times.');
  }
  $('picked-count').textContent = said;
  $('picked-count').classList.toggle('over', over);
  const list = $('picked-list');
  list.className = split ? 'slot-days' : 'chips';
  const drop = (iso, i) => () => {
    const neighbour = dates[i + 1] || dates[i - 1];
    dropDate(iso);
    renderPicker();
    renderPicked();
    const next = neighbour && list.querySelector(`[data-focus="chip:${neighbour}"]`);
    (next || $('picker').querySelector('.cal-day:not(:disabled)'))?.focus();
  };
  if (!split) {
    list.replaceChildren(...dates.map((iso, i) => el('li', null,
      el('button', {
        type: 'button', 'data-focus': `chip:${iso}`, 'aria-label': L(`${dateLabel(iso, 0)} 빼기`, `Take out ${dateLabel(iso, 0, 'en')}`), onclick: drop(iso, i),
      }, el('span', { class: dayKind(iso, state.holidays) }, dateLabel(iso, thisYear(), lang())),
      el('span', { class: 'x', 'aria-hidden': 'true' }, '×')))));
    return;
  }
  list.replaceChildren(...dates.map((iso, i) => {
    const label = dateLabel(iso, 0, lang());
    const off = state.slotsOff.get(iso);
    const own = state.ownSlots.get(iso) || [];
    const toggles = state.slots.map((slot) => {
      const on = !off?.has(slotKey(slot));
      return el('button', {
        type: 'button', class: 'slot-toggle', 'aria-pressed': String(on), 'data-focus': `ds:${iso}:${slotKey(slot)}`,
        'aria-label': L(`${label} ${slot} ${on ? '빼기' : '넣기'}`, `${on ? 'Leave out' : 'Take back'} ${slot} on ${label}`),
        onclick: () => toggleDateSlot(iso, slot),
      }, slot);
    });
    const mine = own.map((slot) => el('button', {
      type: 'button', class: 'slot-toggle own', 'aria-pressed': 'true', 'data-focus': `own:${iso}:${slotKey(slot)}`,
      'aria-label': L(`${label} ${slot} 빼기`, `Take ${slot} off ${label}`),
      onclick: () => removeOwnSlot(iso, slot),
    }, slot, el('span', { class: 'x', 'aria-hidden': 'true' }, '×')));
    const adding = state.addingSlot === iso;
    const input = adding && el('input', {
      type: 'text', class: 'own-slot', maxlength: LIMITS.slot, autocomplete: 'off', enterkeyhint: 'done',
      placeholder: L('예: 19시', 'e.g. 7 PM'), 'aria-label': L(`${label}에만 더할 시간대`, `A time for ${label} alone`), 'data-focus': `in:${iso}`,
      onkeydown: (event) => onSlotKey(event, () => addOwnSlot(iso, event.currentTarget.value)),
    });
    const whole = slotsOf(iso).length === 0;
    const holiday = holidayName(state.holidays[iso]);
    return el('li', { class: 'slot-day' },
      el('div', { class: 'slot-day-head' },
        el('span', { class: `day ${dayKind(iso, state.holidays)}` }, dateLabel(iso, thisYear(), lang())),
        holiday && el('span', { class: 'tag holiday' }, holiday),
        whole && el('span', { class: 'fine' }, L('하루 전체', 'whole day')),
        el('button', {
          type: 'button', class: 'day-x', 'data-focus': `chip:${iso}`, 'aria-label': L(`${label} 빼기`, `Take out ${label}`), onclick: drop(iso, i),
        }, '×')),
      el('div', { class: 'slot-toggles' }, toggles, mine, !adding && el('button', {
        type: 'button', class: 'slot-more', 'data-focus': `more:${iso}`, 'aria-label': L(`${label}에만 시간대 더하기`, `Add a time to ${label} alone`),
        onclick: () => {
          state.addingSlot = iso;
          renderPicked();
          list.querySelector(`[data-focus="in:${iso}"]`)?.focus();
        },
      }, L('+ 이날만', '+ This day only'))),
      adding && el('div', { class: 'slot-add' }, input, el('button', {
        type: 'button', class: 'ghost', onclick: () => addOwnSlot(iso, input.value),
      }, L('더하기', 'Add'))));
  }));
}

function renderChoices() {
  $('choice-list').replaceChildren(...state.choices.map((value, i) => el('li', null,
    el('input', {
      type: 'text', value, maxlength: LIMITS.label, placeholder: choiceExamples()[i] || L('후보', 'Option'), autocomplete: 'off',
      'aria-label': L(`후보 ${i + 1}`, `Option ${i + 1}`), 'data-focus': `choice:${i}`,
      oninput: (event) => {
        state.choices[i] = event.target.value;
      },
    }),
    el('button', {
      type: 'button', class: 'ghost remove', 'aria-label': L(`후보 ${i + 1} 빼기`, `Take out option ${i + 1}`),
      disabled: state.choices.length <= LIMITS.minOptions,
      onclick: () => {
        state.choices.splice(i, 1);
        renderChoices();
        $('choice-list').querySelector(`[data-focus="choice:${Math.min(i, state.choices.length - 1)}"]`)?.focus();
      },
    }, L('빼기', 'Remove')))));
  $('add-choice').disabled = state.choices.length >= LIMITS.options.choice;
}

function addChoice() {
  if (state.choices.length >= LIMITS.options.choice) return;
  state.choices.push('');
  renderChoices();
  $('choice-list').querySelector(`[data-focus="choice:${state.choices.length - 1}"]`)?.focus();
}

function randomPin() {
  const digits = new Uint32Array(6);
  let pin;
  do {
    crypto.getRandomValues(digits);
    pin = [...digits].map((digit) => digit % 10).join('');
  } while (weakPin(pin));
  $('pin-input').value = pin;
}

function resetCreate() {
  $('create-form').reset();
  state.kind = 'date';
  state.picked = new Set();
  state.slots = [];
  state.slotsOff = new Map();
  state.ownSlots = new Map();
  state.hours = false;
  state.addingSlot = null;
  state.choices = ['', ''];
  state.month = null;
}

async function onCreate(event) {
  event.preventDefault();
  const deadline = $('deadline-input').value;
  const input = {
    kind: state.kind,
    title: $('title-input').value,
    note: $('note-input').value,
    options: state.kind === 'date' ? dateOptions() : state.choices,
    deadline: deadline ? `${deadline.length === 16 ? `${deadline}:00` : deadline}+09:00` : null,
    // Slack for a big group only when the maker ticked it; left alone, a
    // date poll keeps the dates the fewest cannot come to.
    slack: state.kind === 'date' && $('slack-input').checked,
    // Every date poll goes to research once it closes, as the form tells its maker.
    research: Boolean(RESEARCH_BASE) && state.kind === 'date',
  };
  const id = normalizeId($('id-input').value);
  const pin = $('pin-input').value.trim();
  const problem = checkPoll(input, Date.now(), lang()).problem || idProblem(id, lang()) || newPinProblem(pin, lang())
    // Its pages would open the poll this device keeps in links.
    || (!LINKS && keptInLinks(id) && L('이 기기에 같은 그룹 ID의 투표가 있어요. 다른 ID를 정해 주세요.',
      'This device has a poll under that group ID. Choose another ID.'));
  if (problem) {
    say('create-message', problem);
    return;
  }
  say('create-message');
  await withBusy($('create-submit'), async () => {
    try {
      const data = await api.create({ ...input, id, pin });
      updateEntry(data.poll.id, {
        token: data.token, adminKey: data.adminKey, pin, title: data.poll.title, kind: data.poll.kind,
      });
      take(data);
      markUnsent(data.poll.id, 'made');
      state.justMade = true;
      resetCreate();
      navigate(`?g=${encodeURIComponent(data.poll.id)}`);
    } catch (error) {
      say('create-message', messageOf(error.message));
      if (error.body?.field === 'id') $('id-input').focus();
      else if (error.body?.field === 'pin') $('pin-input').focus();
    }
  });
}

// --- A poll ----------------------------------------------------------------

function take(data) {
  state.poll = data.poll;
  state.ballots = data.ballots;
  state.sameNames = data.sameNames || [];
  state.loadedAt = Date.now();
  state.link = '';
}

// After a change kept in links, what the send box asks for until it is
// sent: 'made' for the invitation, 'changed' for the link.
function markUnsent(id, why) {
  if (LINKS) updateEntry(id, { unsent: why });
}

function showPoll(id) {
  say('poll-message');
  say('vote-message');
  $('poll-id').textContent = id || '';
  $('poll-id-wrap').hidden = !id;
  $('poll-kind').textContent = '';
  $('poll-note').hidden = true;
  $('poll-status').textContent = '';
  if (state.route.join) {
    showJoin();
    return;
  }
  const problem = idProblem(id, lang());
  if (problem) {
    $('poll-title').textContent = L('없는 투표 주소예요', 'No such poll address');
    $('gate-form').hidden = true;
    $('poll-body').hidden = true;
    say('poll-message', problem);
    return;
  }
  const entry = entryOf(id);
  $('poll-title').textContent = entry?.title || id;
  document.title = `${entry?.title || id} · ${L('모임 투표', 'Group Vote')}`;
  if (!entry?.token && !entry?.adminKey) {
    if (LINKS) missing();
    else showGate();
    return;
  }
  if (state.poll?.id === id && Date.now() - state.loadedAt < 5000) {
    renderPoll();
    return;
  }
  if (state.poll?.id !== id) {
    state.poll = null;
    state.draft = null;
  }
  $('gate-form').hidden = true;
  $('poll-body').hidden = !state.poll;
  refresh();
}

function showGate(message = '', { askId = false } = {}) {
  $('gate-form').hidden = false;
  $('poll-body').hidden = true;
  $('gate-id-field').hidden = !askId;
  $('gate-title').textContent = askId ? L('그룹 ID와 PIN을 넣고 열기', 'Open with the group ID and PIN') : L('PIN을 넣고 들어가기', 'Enter with the PIN');
  $('gate-pin').value = '';
  say('gate-message', message);
}

// In link mode, a poll this device does not keep: only a link brings it.
function missing(message = L('이 기기에 없는 투표예요. 단톡방에서 받은 투표 링크를 열어 주세요.',
  "This device does not have this poll. Open the poll's link from the group chat.")) {
  $('gate-form').hidden = true;
  $('poll-body').hidden = true;
  say('poll-message', message);
}

// A link's poll new to this device, which its group ID and PIN open.
function showJoin() {
  document.title = L('받은 투표 열기 · 모임 투표', 'Open a poll you received · Group Vote');
  $('poll-title').textContent = L('받은 투표 열기', 'Open a poll you received');
  if (state.pending) showGate('', { askId: true });
  else missing(L('받은 투표 링크를 다시 열어 주세요.', 'Open the poll link you received again.'));
}

// After an answer that the poll is gone or the token no longer opens it.
function signedOut(error) {
  forgetEntry(state.route.id);
  state.poll = null;
  state.draft = null;
  renderFoot();
  if (LINKS) missing(messageOf(error.message));
  else showGate(messageOf(error.message));
}

async function onGate(event) {
  event.preventDefault();
  const joining = LINKS && state.route.join;
  const id = joining ? normalizeId($('gate-id').value) : state.route.id;
  const pin = $('gate-pin').value.trim();
  const problem = (joining && idProblem(id, lang())) || pinProblem(pin, lang());
  if (problem) {
    say('gate-message', problem);
    return;
  }
  say('gate-message');
  await withBusy($('gate-submit'), async () => {
    try {
      const data = joining ? await api.open(state.pending, id, pin) : await api.enter(id, pin);
      const pollId = data.poll.id;
      updateEntry(pollId, { token: data.token, pin, title: data.poll.title, kind: data.poll.kind });
      $('gate-pin').value = '';
      $('gate-id').value = '';
      take(data);
      if (!joining) {
        renderPoll();
        return;
      }
      state.pending = null;
      state.notice = L('투표를 열었어요. 이름을 걸고 투표한 뒤, 나오는 링크를 단톡방에 올려 주세요.',
        'The poll is open. Vote under your name, then post the link you get in the group chat.');
      navigate(`?g=${encodeURIComponent(pollId)}`, { replace: true });
    } catch (error) {
      say('gate-message', messageOf(error.message));
    }
  });
}

async function refresh() {
  const { id } = state.route;
  if (!state.poll) $('poll-status').textContent = L('불러오는 중…', 'Loading…');
  try {
    const data = await api.load(id, authOf(entryOf(id)));
    if (state.route.view !== 'poll' || state.route.id !== id) return;
    take(data);
    renderPoll();
  } catch (error) {
    if (state.route.view !== 'poll' || state.route.id !== id) return;
    if (error.status === 401) {
      signedOut(error);
      return;
    }
    if (!state.poll) $('poll-status').textContent = '';
    say('poll-message', messageOf(error.message));
  }
}

// Draws the poll; `quiet` keeps what the page last said, as when the
// holidays arrive after the poll did.
function renderPoll({ quiet = false } = {}) {
  $('gate-form').hidden = true;
  $('poll-body').hidden = false;
  if (!quiet) {
    say('poll-message');
    say('vote-message');
  }
  if (state.notice) {
    say('poll-message', state.notice, true);
    state.notice = '';
  }
  updateEntry(state.poll.id, { title: state.poll.title, kind: state.poll.kind });
  renderFoot();
  renderHeader();
  renderDecision();
  renderResearch();
  renderSend();
  renderShare();
  renderBallot();
  renderResults();
  renderCloseRow();
  renderVoters();
  renderAdmin();
  if (LINKS) updateLink();
  if (state.poll.closedAt) syncResearch();
}

function renderHeader() {
  const { poll, ballots } = state;
  document.title = `${poll.title} · ${L('모임 투표', 'Group Vote')}`;
  $('poll-kind').textContent = ` · ${kindName(poll.kind)}`;
  $('poll-id').textContent = poll.id;
  $('poll-title').textContent = poll.title;
  $('poll-note').textContent = poll.note;
  $('poll-note').hidden = !poll.note;
  const bits = [L(`${ballots.length}명 투표`, plural(ballots.length, 'vote'))];
  if (poll.closedAt) bits.unshift(L('마감됨', 'Closed'));
  else if (poll.deadline) bits.push(L(`${timeText(poll.deadline)} 마감`, `closes ${timeText(poll.deadline)}`));
  else if (LINKS) bits.push(L('만든 사람이 마감할 때까지', 'until its maker closes it'));
  else bits.push(L('누군가 마감할 때까지', 'until someone closes it'));
  $('poll-status').textContent = bits.join(' · ');
}

function renderDecision() {
  const { poll, ballots } = state;
  const box = $('decision');
  box.hidden = !poll.closedAt;
  if (!poll.closedAt) return;
  // A wheel that is turning is left alone until it rests.
  if (roulette.turning) return;
  if (!poll.decision) {
    box.className = 'decision none';
    box.replaceChildren(
      el('span', { class: 'label' }, L(`${timeText(poll.closedAt)} 마감`, `Closed ${timeText(poll.closedAt)}`)),
      el('p', null, L('아무도 투표하지 않은 채 마감되어 정하지 못했어요.', 'It closed with no votes, so nothing was decided.')));
    return;
  }
  const { index, tied, drawn, pending } = poll.decision;
  if (pending) {
    // On the API, which draws, anyone with the PIN spins; in links only the
    // maker's phone, which draws itself.
    const spins = !LINKS || Boolean(entryOf(poll.id)?.adminKey);
    box.className = 'decision none';
    box.replaceChildren(
      el('span', { class: 'label' }, L(`${timeText(poll.closedAt)} 마감 · ${ballots.length}명 투표`,
        `Closed ${timeText(poll.closedAt)} · ${plural(ballots.length, 'vote')}`)),
      el('strong', null, L(`공동 1위 ${tied.length}개`, `${tied.length} tied for first`)),
      el('p', null, spins
        ? L('가운데 시작을 누르면 룰렛이 돌고, 멈춤을 누르면 그때 속도에서 서서히 멈추며 하나가 뽑혀요. 한 번 뽑힌 결과는 바뀌지 않아요.',
          'Press Start in the middle to spin the roulette, and Stop to have it slow down from that speed until it draws one. A draw never changes.')
        : L('투표를 만든 사람이 공동 1위를 룰렛에 올려 돌리면 정해져요.',
          "It is settled when the poll's maker spins a roulette of the options tied for first.")),
      wheelOf(tied, { spin: spins }),
      el('p', { class: 'message', id: 'wheel-message', role: 'alert' }));
    return;
  }
  const { text, holiday } = optionOf(poll, index);
  // How the rule picked it, from the ballots it was decided by.
  const picked = pick(poll.kind, ballots, poll.options.length, poll.slackEvery);
  // Who said they cannot come on the day picked, named for all to see.
  const absent = poll.kind === 'date' ? ballots.filter((ballot) => ballot.grades?.[index] === NO) : [];
  box.className = 'decision';
  // What does not apply comes as false, which el() leaves out but
  // replaceChildren would write out as the word.
  box.replaceChildren(...[
    el('span', { class: 'label' }, L(`${timeText(poll.closedAt)} 마감 · ${ballots.length}명 투표 · 결정`,
      `Closed ${timeText(poll.closedAt)} · ${plural(ballots.length, 'vote')} · decided`)),
    el('strong', { id: 'decided' }, holiday ? `${text} · ${holiday}` : text),
    el('p', null, drawn
      ? L(`공동 1위 ${tied.length}개를 룰렛에 올려 뽑았어요.`, `Drawn by the roulette from the ${tied.length} tied for first.`)
      : reason(picked, index)),
    poll.kind === 'date' && (absent.length > 0
      ? el('div', { class: 'absent', id: 'absent' },
        el('span', { class: 'absent-head' }, L(`불참 ${absent.length}명`, `${absent.length} absent`)),
        el('span', { class: 'absent-names' }, absent.map((ballot) => ballot.name).join(', ')),
        el('small', null, L(`${thatUnit(poll)} ✕ 못 가요로 답한 사람이에요.`, `They answered ✕ No ${thatUnit(poll)}.`)))
      : el('p', { class: 'all-in' }, L(`투표한 사람 모두 ${thatUnit(poll)} 올 수 있어요.`, `Everyone who voted can come ${thatUnit(poll)}.`))),
    drawn && wheelOf(tied, { winner: index }),
  ].filter(Boolean));
}

// --- Research ----------------------------------------------------------------

// A closed date poll that asked, as every date poll the page makes now
// does, and whose voters went along by voting once told so, goes to
// research without names (../common/research.js). A poll on the API
// builds its record there the moment it closes (`serverRecord`), from the
// ballots the API keeps, and tells its maker under which ID and key, which
// the maker's device keeps to show the record and take it back. A poll in
// links, which no server sees, and one made on the API before it kept
// records, have their maker's device send it: once, again when a link
// brings a later ballot, and not after the maker takes it back. The page
// says which, and on the other devices only whether it goes.

let sendingResearch = false;

// What the API keeps of a poll's record, as its answers to the maker tell
// it, kept on this device as a record the device sent would be, so that
// the maker sees it and takes it back, also once the poll is gone.
function keepDonation() {
  const { poll } = state;
  if (!poll.serverRecord || !poll.donation) return;
  const { id, key, record, withdrawn } = poll.donation;
  const had = entryOf(poll.id)?.donation;
  updateEntry(poll.id, {
    donation: {
      id,
      key,
      server: true,
      sent: record ? JSON.stringify(record) : null,
      // Taken back from this device before the poll closed again and heard of it.
      withdrawn: withdrawn || Boolean(had?.id === id && had.withdrawn),
    },
  });
}

// The record the poll gives, or null when it gives none yet.
function researchRecord() {
  const { poll, ballots } = state;
  if (!poll.closedAt || poll.kind !== 'date' || poll.research !== 'ok') return null;
  if (!ballots.every((ballot) => Array.isArray(ballot.grades))) return null;
  return donationOf({ options: poll.options, ballots, slackEvery: poll.slackEvery }, state.holidaysLoaded ? state.holidays : null);
}

async function syncResearch({ retry = false } = {}) {
  const { poll } = state;
  const entry = entryOf(poll.id);
  // The API builds the record of a poll that keeps its own.
  if (poll.serverRecord) return;
  if (!RESEARCH_BASE || !entry?.adminKey || !state.holidaysTried || sendingResearch) return;
  const record = researchRecord();
  const donation = entry.donation || { id: randomId(18), key: randomId(18) };
  const text = record && JSON.stringify(record);
  if (!record || donation.withdrawn || donation.sent === text || (donation.failed && !retry)) return;
  sendingResearch = true;
  let failed = false;
  try {
    const res = await fetch(`${RESEARCH_BASE}/donations`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: donation.id, key: donation.key, record }),
    });
    failed = !res.ok;
  } catch {
    failed = true;
  }
  sendingResearch = false;
  updateEntry(poll.id, { donation: failed ? { ...donation, failed: true } : { ...donation, sent: text, failed: false } });
  if (state.poll?.id === poll.id) renderResearch();
}

async function withdrawResearch(button) {
  const { poll } = state;
  const donation = entryOf(poll.id)?.donation;
  if (!donation?.sent) return;
  // A record the API built is kept beside the poll, on the API.
  const base = donation.server ? API_BASE : RESEARCH_BASE;
  await withBusy(button, async () => {
    try {
      const res = await fetch(`${base}/donations/${encodeURIComponent(donation.id)}`, {
        method: 'DELETE', headers: { 'x-donation-key': donation.key },
      });
      if (!res.ok && res.status !== 404) throw new Error(`${res.status}`);
      updateEntry(poll.id, { donation: { ...donation, sent: null, withdrawn: true } });
      renderResearch();
    } catch {
      say('research-message', L('지우지 못했어요. 잠시 뒤에 다시 해 주세요.', 'It could not be taken back. Try again in a moment.'));
    }
  });
}

function renderResearch() {
  const { poll } = state;
  const box = $('research-status');
  box.hidden = !RESEARCH_BASE || !poll.research || !poll.closedAt;
  if (box.hidden) return;
  keepDonation();
  const entry = entryOf(poll.id) || {};
  const donation = entry.donation || {};
  const line = (text) => el('p', null, text);
  let parts;
  if (poll.research === 'declined') parts = [line(L('원하지 않은 사람이 있어서 이 투표의 답은 연구용으로 보내지 않아요.', 'Someone did not want it, so this poll’s answers do not go to research.'))];
  else if (poll.research === 'unasked') parts = [line(L('연구 안내가 없던 화면에서 한 투표가 있어서, 이 투표의 답은 연구용으로 보내지 않아요.', 'A vote was cast from a page that did not say so, so this poll’s answers do not go to research.'))];
  else if (poll.research === 'few') parts = [line(L('투표한 사람이 두 명이 안 되어 연구용으로 보내지 않아요.', 'Fewer than two voted, so nothing goes to research.'))];
  else if (!entry.adminKey) {
    parts = [line(poll.serverRecord
      ? L('이 페이지의 서버가 이름을 뺀 답(○ △ ✕)만 연구용으로 보내요.', 'This page’s server sends only the answers (○ △ ✕), without names, to research.')
      : L('투표를 만든 사람의 기기가 이름을 뺀 답(○ △ ✕)만 연구용으로 보내요.', 'The poll maker’s device sends only the answers (○ △ ✕), without names, to research.'))];
  }
  else if (donation.withdrawn) parts = [line(L('연구용으로 보낸 답을 지웠어요. 이 투표는 다시 보내지 않아요.', 'The answers sent to research were taken back. This poll does not send them again.'))];
  else if (donation.sent) {
    parts = [
      line(L('이름을 뺀 답을 연구용으로 보냈어요. 고마워요!', 'The answers went to research without names. Thank you!')),
      el('details', null, el('summary', null, L('보낸 내용 보기', 'See what was sent')), el('pre', null, donation.sent)),
      el('div', { class: 'actions' }, el('button', {
        type: 'button', class: 'act', onclick: (event) => withdrawResearch(event.currentTarget),
      }, L('보낸 기록 지우기', 'Take the record back'))),
    ];
  } else if (donation.failed) {
    parts = [
      line(L('연구용으로 보내지 못했어요.', 'It could not be sent to research.')),
      el('div', { class: 'actions' }, el('button', {
        type: 'button', class: 'act', onclick: () => syncResearch({ retry: true }),
      }, L('다시 보내기', 'Send it again'))),
    ];
  } else parts = [line(L('이름을 뺀 답을 연구용으로 보내고 있어요…', 'Sending the answers to research without names…'))];
  box.replaceChildren(...parts, el('p', { class: 'message', id: 'research-message', role: 'alert' }));
}

// --- The roulette ------------------------------------------------------------

// When a closed poll has several options first, a roulette of them is
// spun, by anyone with the group ID and PIN on the API and by the poll's
// maker in links. The button in the middle sets the wheel going; pressed again,
// it asks the API, or in links this phone, to draw one, and the wheel
// slows from the speed it has as a wheel on its axle does: drag, which
// grows with the speed, takes most of it within the first seconds, and
// the axle's steady friction then stops it, so that it creeps past the
// last pegs before it rests on the option drawn. How far the drag
// outweighs the friction is picked within a natural range, and both are
// then set so that the wheel comes to rest on that option. The moment the
// button is pressed decides nothing, so nobody can aim. Once drawn, anyone
// may watch the wheel land on it again.

const SVG_NS = 'http://www.w3.org/2000/svg';
const WHEEL = { centre: 150, radius: 138 };

// How the wheel moves, in degrees and seconds: how long it takes to get up
// to speed, the speeds it turns at, the shortest it takes to stop, how many
// times the drag outweighs the friction as it starts to slow, how many pegs
// a second go by, at most, when the slice under the pointer lights up, and
// how long it rests on the option drawn before the decision shows.
const MOTION = {
  spinUp: 0.8, slowest: 780, fastest: 1000, stopping: 8, replayStopping: 6.5, drag: [9, 15], calm: 3, linger: 1.5,
};

const roulette = {
  // Whether a wheel is turning, which no redraw of the decision stops.
  turning: false,
  // Where each wheel last came to rest, by poll and options, so that one
  // drawn again rests where it stopped.
  rest: new Map(),
};

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function svg(tag, attrs, ...children) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value != null && value !== false) node.setAttribute(key, String(value));
  }
  for (const child of children.flat(Infinity)) if (child != null && child !== false) node.append(child);
  return node;
}

// The point at `degrees` clockwise from the top, `radius` from the centre.
function onWheel(degrees, radius) {
  const angle = (degrees * Math.PI) / 180;
  const { centre } = WHEEL;
  return [centre + radius * Math.sin(angle), centre - radius * Math.cos(angle)];
}

// How wide `text` is in ems, roughly: a Hangul syllable or other wide
// character one, a digit, a Latin letter or a mark about half.
function emsOf(text) {
  return [...text].reduce((sum, char) => sum + (/[ᄀ-ᇿ　-鿿가-힯＀-￯]/u.test(char) ? 1 : 0.55), 0);
}

// `text` cut to `most` ems, with … where it was cut.
function cutTo(text, most) {
  if (emsOf(text) <= most) return text;
  const chars = [...text];
  while (chars.length > 1 && emsOf(`${chars.join('')}…`) > most) chars.pop();
  return `${chars.join('')}…`;
}

// What a slice says of option `index` in at most `most` ems: a date short,
// 12/4 (금), whole; a time on one after it, 12/4 (금) 오후, or on a wheel
// whose times do not all fit so (`short`), 12/4 오후, as the time is what
// tells it from the others that day; a label cut to fit.
function sliceLabel(index, most, short = false) {
  const option = state.poll.options[index];
  if (state.poll.kind !== 'date') return cutTo(option.label, most);
  const [, month, day] = option.date.split('-').map(Number);
  const weekday = weekdays()[new Date(`${option.date}T00:00:00Z`).getUTCDay()];
  if (!option.slot) return `${month}/${day} (${weekday})`;
  if (!short) return `${month}/${day} (${weekday}) ${option.slot}`;
  return cutTo(`${month}/${day} ${option.slot}`, Math.max(most, emsOf(`${month}/${day}`) + 2));
}

// The colour of slice `i` of `count`, never the same as the slice beside it.
function sliceTone(i, count) {
  const tone = i % 6;
  return i === count - 1 && tone === 0 && count > 1 ? 2 : tone;
}

// The slice under the pointer when the wheel is turned `angle` degrees.
function sliceAt(angle, count) {
  const under = ((-angle % 360) + 360) % 360;
  return Math.floor(under / (360 / count)) % count;
}

// The angle at which the wheel rests with the pointer on slice `slot`,
// somewhere inside it rather than on its edge.
function restingAngle(slot, count, inside = 0.18 + Math.random() * 0.64) {
  const under = (slot + inside) * (360 / count);
  return ((-under % 360) + 360) % 360;
}

// A roulette of the options `tied`, with a button to spin it for whoever
// may (`spin`), or one for anyone to watch it land on `winner` again.
function wheelOf(tied, { spin = false, winner = null }) {
  const { centre, radius } = WHEEL;
  const count = tied.length;
  const slice = 360 / count;
  const key = `${state.poll.id}:${tied.join(',')}`;
  const slot = winner === null ? -1 : tied.indexOf(winner);
  const angle = roulette.rest.get(key) ?? (slot >= 0 ? restingAngle(slot, count, 0.5) : 0);
  // Labels run round the rim for a few slices and out from the centre for many.
  const along = count <= 8;
  const size = along ? (count <= 3 ? 17 : count <= 5 ? 15 : 13) : (count <= 16 ? 12 : 10);
  const room = along ? (2 * Math.PI * radius * 0.6 * 0.82) / count : radius * 0.62;
  const most = Math.max(2, Math.floor(room / (size * 0.98)));
  // Every time without its weekday once one does not fit with it.
  const short = tied.some((index) => emsOf(sliceLabel(index, most)) > most);
  const slices = tied.map((index, i) => {
    const from = i * slice;
    const to = (i + 1) * slice;
    const mid = from + slice / 2;
    const [x0, y0] = onWheel(from, radius);
    const [x1, y1] = onWheel(to, radius);
    const path = `M ${centre} ${centre} L ${x0.toFixed(2)} ${y0.toFixed(2)} `
      + `A ${radius} ${radius} 0 ${slice > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)} Z`;
    const at = along ? radius * 0.62 : radius * 0.6;
    const turn = along
      ? `rotate(${mid} ${centre} ${centre})`
      : `rotate(${mid} ${centre} ${centre}) rotate(-90 ${centre} ${centre - at})`;
    return svg('g', { class: `slice slice-${sliceTone(i, count)}${i === slot ? ' won' : ''}`, 'data-slot': i },
      svg('path', { d: path }),
      svg('text', {
        x: centre, y: centre - at, 'text-anchor': 'middle', 'dominant-baseline': 'central', transform: turn,
        'font-size': size,
      }, sliceLabel(index, most, short)));
  });
  const pegs = tied.map((_, i) => {
    const [x, y] = onWheel(i * slice, radius + 1);
    return svg('circle', { class: 'peg', cx: x.toFixed(2), cy: y.toFixed(2), r: 3.2 });
  });
  const disc = svg('g', { class: 'wheel-disc', transform: `rotate(${angle} ${centre} ${centre})` }, slices,
    svg('circle', { class: 'rim', cx: centre, cy: centre, r: radius + 1 }), pegs);
  const pointer = svg('g', { class: 'wheel-pointer' },
    svg('path', { d: `M ${centre} ${centre - radius + 18} L ${centre - 12} ${centre - radius - 9} L ${centre + 12} ${centre - radius - 9} Z` }));
  const names = tied.map((index) => nameOf(index)).join(', ');
  const picture = svg('svg', { viewBox: '0 0 300 300', class: 'wheel-svg', role: 'img', 'aria-label': L(`룰렛: ${names}`, `Roulette: ${names}`) },
    disc, svg('circle', { class: 'hub', cx: centre, cy: centre, r: radius * 0.2 }), pointer);
  const live = el('p', { class: 'sr-only', 'aria-live': 'polite' });
  let button = el('span', { class: 'wheel-button idle', 'aria-hidden': 'true' }, '?');
  if (spin || winner !== null) {
    button = el('button', { type: 'button', class: 'wheel-button', id: 'wheel-button' }, spin ? L('시작', 'Start') : L('다시 보기', 'Replay'));
  }
  const wrap = el('div', { class: `wheel${winner !== null ? ' drawn' : ''}` },
    el('div', { class: 'wheel-stage' }, picture, button), live);
  const view = { tied, key, disc, slices, pointer, picture, button, live, wrap, angle, count, lit: false };
  if (spin) button.addEventListener('click', () => spinWheel(view));
  else if (winner !== null) button.addEventListener('click', () => replayWheel(view, slot));
  return wrap;
}

// Turns the wheel of `view` to `angle`, ticking the pointer as each peg
// goes by; once the wheel is slow enough to have the slice under the
// pointer lit, the light moves on with it, and the phone, where it can,
// gives each peg a tap.
function turnWheel(view, angle) {
  const before = sliceAt(view.angle, view.count);
  view.angle = angle;
  view.disc.setAttribute('transform', `rotate(${angle % 360} ${WHEEL.centre} ${WHEEL.centre})`);
  const under = sliceAt(angle, view.count);
  if (under === before) return;
  view.pointer.classList.remove('tick');
  // Reading a box restarts the tick's animation.
  view.pointer.getBoundingClientRect();
  view.pointer.classList.add('tick');
  if (view.lit) {
    lightUnder(view, under);
    navigator.vibrate?.(8);
  }
}

// Lights the slice under the pointer of `view` and dims the others, for
// the eye to follow which one the slowing wheel is on.
function lightUnder(view, under = sliceAt(view.angle, view.count)) {
  view.lit = true;
  view.wrap.classList.add('slowing');
  for (const node of view.slices) node.classList.toggle('under', Number(node.dataset.slot) === under);
}

// Every slice as bright as the others again.
function unlight(view) {
  view.lit = false;
  view.wrap.classList.remove('slowing');
  for (const node of view.slices) node.classList.remove('under');
}

// Runs `step` on every frame, with the seconds since it started, until it
// says it is done.
function frames(step) {
  return new Promise((done) => {
    let start = null;
    const next = (time) => {
      if (start === null) start = time;
      if (step((time - start) / 1000)) done();
      else requestAnimationFrame(next);
    };
    requestAnimationFrame(next);
  });
}

// Spins the wheel up to `top` degrees a second, easing in as a push would.
function spinUp(view, top, seconds) {
  const from = view.angle;
  return frames((t) => {
    const done = t >= seconds;
    const s = Math.min(t, seconds);
    // The angle is the integral of a speed that grows as the square of time.
    turnWheel(view, from + (top * s * s * s) / (3 * seconds * seconds));
    return done;
  }).then(() => from + (top * seconds) / 3);
}

// Slows the wheel from `speed` to rest on slice `slot` after at least
// `least` seconds. Drag, in proportion to the speed, and steady friction
// take the speed, w' = -k w - k c, so that w(t) = (speed + c) e^(-kt) - c:
// the drag outweighs the friction `ratio` times at the start, which makes
// c = speed / ratio, and k is set for the wheel to stop on the slice.
// Stopping takes ln(1 + ratio) / k seconds and turns the wheel
// (speed / k)(1 - ln(1 + ratio) / ratio) degrees, a whole number of turns
// more than it takes to bring the slice under the pointer. Once the pegs
// go by at most MOTION.calm times a second, the slice under the pointer
// is lit.
function slowDown(view, speed, slot, least) {
  const from = view.angle;
  const [low, high] = MOTION.drag;
  const ratio = low + Math.random() * (high - low);
  const loss = Math.log(1 + ratio);
  // The seconds stopping takes for each degree it turns the wheel.
  const pace = loss / (speed * (1 - loss / ratio));
  let travel = (((restingAngle(slot, view.count) - from) % 360) + 360) % 360;
  while (travel * pace < least) travel += 360;
  const seconds = travel * pace;
  const k = loss / seconds;
  const c = speed / ratio;
  const calm = (MOTION.calm * 360) / view.count;
  return frames((t) => {
    const s = Math.min(t, seconds);
    const decay = Math.exp(-k * s);
    turnWheel(view, from + ((speed + c) / k) * (1 - decay) - c * s);
    if (!view.lit && (speed + c) * decay - c <= calm) lightUnder(view);
    return t >= seconds;
  }).then(() => from + travel);
}

// Shows the slice the wheel came to rest on.
function landed(view, slot) {
  for (const node of view.slices) node.classList.toggle('won', Number(node.dataset.slot) === slot);
  roulette.rest.set(view.key, view.angle % 360);
  view.live.textContent = L(`당첨: ${nameOf(view.tied[slot])}`, `Drawn: ${nameOf(view.tied[slot])}`);
  navigator.vibrate?.(40);
}

function pause(seconds) {
  return new Promise((wait) => setTimeout(wait, seconds * 1000));
}

// A spin, by anyone with the PIN on the API or by the maker in links: up
// to speed, round and round until the button is pressed again, then the
// draw and the slow stop on what it drew.
async function spinWheel(view) {
  const { poll } = state;
  const { button } = view;
  if (roulette.turning) return;
  roulette.turning = true;
  say('wheel-message');
  const top = MOTION.slowest + Math.random() * (MOTION.fastest - MOTION.slowest);
  const quick = reducedMotion();
  let stopRequested = false;
  let speed = top;
  if (!quick) {
    button.disabled = true;
    button.textContent = L('돌리는 중', 'Spinning');
    view.live.textContent = L('룰렛이 돌아가요.', 'The roulette is spinning.');
    await spinUp(view, top, MOTION.spinUp);
    button.disabled = false;
    button.textContent = L('멈춤', 'Stop');
    button.onclick = () => {
      stopRequested = true;
    };
    // Round and round at full speed until the button is pressed.
    const from = view.angle;
    await frames((t) => {
      turnWheel(view, from + top * t);
      return stopRequested;
    });
    button.onclick = null;
    button.disabled = true;
    button.textContent = L('멈추는 중', 'Stopping');
    view.live.textContent = L('멈추는 중이에요.', 'It is stopping.');
  }
  // The wheel keeps turning while the draw is asked for.
  let asked = true;
  const turning = quick ? Promise.resolve() : (() => {
    const from = view.angle;
    return frames((t) => {
      turnWheel(view, from + top * t);
      return !asked;
    });
  })();
  let data = null;
  let failure = null;
  try {
    data = await api.draw(poll.id, authOf(entryOf(poll.id)));
  } catch (error) {
    failure = error;
  }
  asked = false;
  await turning;
  const index = data?.poll.decision?.drawn ? data.poll.decision.index : null;
  const slot = index === null ? Math.floor(Math.random() * view.count) : view.tied.indexOf(index);
  if (quick) {
    turnWheel(view, view.angle + (((restingAngle(slot, view.count) - view.angle) % 360) + 360) % 360);
  } else {
    await slowDown(view, speed, slot, MOTION.stopping);
  }
  if (index === null) {
    // Nothing was drawn: the wheel stops where friction takes it, and may go again.
    unlight(view);
    roulette.turning = false;
    button.disabled = false;
    button.textContent = L('시작', 'Start');
    say('wheel-message', messageOf(failure?.message) || L('결과를 받지 못했어요. 다시 돌려 주세요.', 'No result came back. Spin it again.'));
    if (failure?.status === 401) signedOut(failure);
    else if (failure?.code === 'open' || failure?.code === 'admin') refresh();
    return;
  }
  landed(view, slot);
  // The wheel rests on what it drew for a moment, left alone by any redraw,
  // before the decision takes its place.
  if (!quick) await pause(MOTION.linger);
  roulette.turning = false;
  markUnsent(poll.id, 'changed');
  state.notice = L(`룰렛이 ${nameOf(index)}에서 멈췄어요.`, `The roulette stopped on ${nameOf(index)}.`);
  take(data);
  renderPoll();
}

// Anyone's look at the wheel landing again on what was drawn.
async function replayWheel(view, slot) {
  if (roulette.turning) return;
  roulette.turning = true;
  view.button.disabled = true;
  if (reducedMotion()) {
    turnWheel(view, view.angle + 360 + (((restingAngle(slot, view.count) - view.angle) % 360) + 360) % 360);
    landed(view, slot);
  } else {
    // What was drawn shows again only once the wheel rests on it.
    for (const node of view.slices) node.classList.remove('won');
    const top = MOTION.slowest;
    await spinUp(view, top, MOTION.spinUp * 0.6);
    await slowDown(view, top, slot, MOTION.replayStopping);
    landed(view, slot);
    await pause(MOTION.linger);
    unlight(view);
  }
  roulette.turning = false;
  view.button.disabled = false;
}

// The link to the poll: on the API, its address; in link mode, the link
// that carries everything this device has of it, once it is sealed.
function shareLink(id) {
  return LINKS ? state.link : `${location.origin}${location.pathname}?g=${encodeURIComponent(id)}`;
}

// The link in link mode, sealed now if it is not yet.
async function linkNow() {
  if (!state.link) state.link = `${location.origin}${location.pathname}#${await api.linkOf(state.poll.id)}`;
  return state.link;
}

// Seals the link for the poll shown, and shows it once it is ready.
let linkRun = 0;
async function updateLink() {
  const run = ++linkRun;
  const { id } = state.poll;
  try {
    const link = `${location.origin}${location.pathname}#${await api.linkOf(id)}`;
    if (run !== linkRun || state.poll?.id !== id) return;
    state.link = link;
    renderShareLink();
  } catch {
    // The poll is gone from this device; the next load says so.
  }
}

function inviteText(poll, pin) {
  const how = LINKS
    ? L('링크를 열고 그룹 ID와 PIN을 넣은 뒤 이름을 걸고 투표해 주세요. 투표하면 나오는 새 링크를 이 방에 올려 주시면 서로의 투표가 합쳐져요.',
      'Open the link, enter the group ID and PIN, and vote under your name. Post the new link you get after voting in this chat, and the votes add up.')
    : L('링크를 열고 PIN을 넣은 뒤, 이름을 걸고 투표해 주세요.', 'Open the link, enter the PIN, and vote under your name.');
  return [`[${L('모임 투표', 'Group Vote')}] ${poll.title}`, how, shareLink(poll.id), `${L('그룹 ID', 'Group ID')}: ${poll.id}`, pin && `PIN: ${pin}`]
    .filter(Boolean).join('\n');
}

// What the send box hands on: the invitation after the poll is made, and
// the link after a change.
function sendText() {
  const { poll, ballots } = state;
  const entry = entryOf(poll.id) || {};
  if (entry.unsent === 'made') return inviteText(poll, entry.pin);
  return [`[${L('모임 투표', 'Group Vote')}] ${poll.title} · ${L(`${ballots.length}명 투표`, plural(ballots.length, 'vote'))}${poll.closedAt ? L(' · 마감', ' · closed') : ''}`,
    state.link].join('\n');
}

function renderSend() {
  const why = LINKS ? entryOf(state.poll.id)?.unsent : null;
  $('send').hidden = !why;
  if (!why) return;
  const made = why === 'made';
  $('send-title').textContent = made ? L('단톡방에 초대해 주세요', 'Invite them in the group chat') : L('단톡방에 올려 주세요', 'Post it in the group chat');
  $('send-text').textContent = made
    ? L('투표를 만들었어요. 링크와 그룹 ID, PIN이 든 초대 메시지를 단톡방에 올려 주세요.',
      'The poll is made. Post the invitation, with the link, the group ID and the PIN, in the group chat.')
    : L('방금 바뀐 내용은 아직 이 기기에만 있어요. 이 링크를 단톡방에 올려야 다른 사람에게도 반영돼요.',
      'What just changed is on this device only. Post this link in the group chat for the others to get it too.');
  delete $('send-copy').dataset.label;
  $('send-copy').textContent = made ? L('초대 메시지 복사', 'Copy the invitation') : L('링크 복사', 'Copy the link');
  $('send-native').hidden = typeof navigator.share !== 'function';
}

// Hides the send box a moment after its text went out.
function sent(id) {
  setTimeout(() => {
    updateEntry(id, { unsent: null });
    if (state.poll?.id === id) renderSend();
  }, 1600);
}

function renderShareLink() {
  const link = shareLink(state.poll.id);
  let shown = link;
  if (LINKS) {
    shown = link
      ? `${link.slice(0, link.indexOf('#') + 12)}… (${L(`${link.length.toLocaleString('ko-KR')}자`, `${link.length.toLocaleString('en-US')} characters`)})`
      : L('링크를 만드는 중…', 'Making the link…');
  } else {
    // The link as a person reads it; what is copied keeps a Hangul ID encoded.
    try {
      shown = decodeURI(link);
    } catch {
      // Shown encoded.
    }
  }
  $('share-link').textContent = shown;
  $('share-link').href = link || './';
}

function renderShare() {
  const { poll } = state;
  const entry = entryOf(poll.id) || {};
  renderShareLink();
  $('share-id').textContent = poll.id;
  $('share-pin').textContent = entry.pin || L('이 기기에 없어요', 'Not on this device');
  $('share-native').hidden = typeof navigator.share !== 'function';
  if (state.justMade) {
    $('share').open = true;
    state.justMade = false;
  }
}

// The ballot this device is changing, if it still is in the poll.
function currentBallot() {
  const { poll, ballots } = state;
  const entry = entryOf(poll.id) || {};
  const keys = entry.keys || {};
  return ballots.find((ballot) => ballot.id === entry.current && keys[ballot.id]) || null;
}

// The grades this device last sent for ballot `id`, which the page is not
// told before the poll closes, its own no more than anyone's.
function sentGrades(entry, id) {
  const grades = entry?.mine?.[id];
  return Array.isArray(grades) ? grades : null;
}

function ensureDraft() {
  const { poll } = state;
  const count = poll.options.length;
  const mine = currentBallot();
  const want = mine ? mine.id : null;
  const { draft } = state;
  if (draft && draft.pollId === poll.id && draft.ballotId === want && draft.count === count) return draft;
  const had = mine ? mine.grades || sentGrades(entryOf(poll.id), mine.id) : null;
  const fits = Boolean(had) && had.length === count;
  state.draft = {
    pollId: poll.id,
    ballotId: want,
    count,
    name: mine ? mine.name : '',
    // For a date, each date's grade, null until picked; for a choice, the
    // order so far, best first.
    grades: poll.kind === 'date' ? (fits ? [...had] : Array(count).fill(null)) : null,
    order: poll.kind === 'choice' ? (fits ? orderOf(had) : []) : null,
    showMissing: false,
  };
  return state.draft;
}

// The grades of a date ballot as it shows them, ○ first.
const DATE_ORDER = [YES, MEH, NO];

function gradeText(grade) {
  const { short, label, labelEn } = DATE_GRADES[grade];
  return `${short} ${L(label, labelEn)}`;
}

function dateRow(index, closed) {
  const { poll, draft } = state;
  const row = el('li', { 'data-index': index, class: draft.showMissing && draft.grades[index] == null ? 'missing' : null });
  row.append(el('fieldset', null,
    el('legend', null, optionNode(poll, index)),
    el('div', { class: 'grades', style: `--count: ${DATE_ORDER.length}` }, DATE_ORDER.map((grade) => el('label', {
      class: `grade tone-${DATE_GRADES[grade].tone}`,
    }, el('input', {
      type: 'radio', name: `grade-${index}`, value: grade, checked: draft.grades[index] === grade, disabled: closed,
      onchange: () => {
        draft.grades[index] = grade;
        row.classList.remove('missing');
        updateLeft();
      },
    }), el('span', null, gradeText(grade)))))));
  return row;
}

// The order a choice ballot gives: the options put in order, and the one
// left, if one is, last; null while more are left.
function fullOrder(draft, count) {
  if (draft.order.length === count) return draft.order;
  if (draft.order.length !== count - 1) return null;
  return [...draft.order, [...Array(count).keys()].find((index) => !draft.order.includes(index))];
}

// An option of a choice ballot: a button that puts it next in the order,
// or takes it out again. The one left once every other is in goes last.
function choiceRow(index, closed) {
  const { poll, draft } = state;
  const count = poll.options.length;
  const place = draft.order.indexOf(index);
  const last = place < 0 && draft.order.length === count - 1;
  const { text } = optionOf(poll, index);
  const nth = (n) => `${n}${[, 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || 'th'}`;
  let label = L(`${text}, 누르면 ${draft.order.length + 1}위로 넣어요.`, `${text}; tap to put it ${nth(draft.order.length + 1)}.`);
  if (place >= 0) label = L(`${text}, ${place + 1}위. 누르면 순위에서 빼요.`, `${text}, ${nth(place + 1)}; tap to take it out of the order.`);
  else if (last) label = L(`${text}, 하나 남아서 저절로 ${count}위예요.`, `${text}, the one left, so ${nth(count)} by itself.`);
  return el('li', { 'data-index': index, class: draft.showMissing && place < 0 && !last ? 'missing' : null },
    el('button', {
      type: 'button',
      class: `rank-pick${place >= 0 ? ' ranked' : ''}${last ? ' last' : ''}`,
      'aria-pressed': String(place >= 0),
      'aria-label': label,
      'data-focus': `rank:${index}`,
      disabled: closed || last,
      onclick: () => {
        if (place >= 0) draft.order.splice(place, 1);
        else draft.order.push(index);
        keepFocus($('ballot'), renderBallotRows, () => $('ballot').querySelector('button:not(:disabled)'));
        updateLeft();
      },
    },
    el('span', { class: 'rank-num', 'aria-hidden': 'true' }, place >= 0 ? String(place + 1) : last ? String(count) : ''),
    el('span', { class: 'opt' }, text)));
}

function renderBallotRows() {
  const { poll } = state;
  const closed = Boolean(poll.closedAt);
  const row = poll.kind === 'date' ? dateRow : choiceRow;
  $('ballot').classList.toggle('ranking', poll.kind === 'choice');
  $('ballot').replaceChildren(...poll.options.map((_, index) => row(index, closed)));
}

// What each ○ of the date ballot being filled in weighs: its mileage.
function renderMileage() {
  const { poll, draft } = state;
  const node = $('mileage');
  node.hidden = poll.kind !== 'date' || Boolean(poll.closedAt);
  if (node.hidden) return;
  const count = poll.options.length;
  const now = mileage(draft.grades.map((grade) => grade ?? YES));
  node.replaceChildren(el('strong', null, L(`내 마일리지 ${percent(now)}`, `My mileage ${percent(now)}`)),
    L(` · 내 ○ 하나의 무게예요. 100%에서 시작해 ✕ 하나에 1/${count}, △ 하나에 그 절반씩 줄어요.`,
      ` · what each of my ○ weighs. It starts at 100%; each ✕ takes 1/${count} off it, each △ half that.`));
}

function updateLeft() {
  const { poll, draft } = state;
  const mine = currentBallot();
  renderMileage();
  if (poll.closedAt) {
    $('vote-state').textContent = mine
      ? L(`${mine.name} 님으로 투표했고, 마감되어 더 바꿀 수 없어요.`, `You voted as ${mine.name}; the poll is closed, so it cannot change.`)
      : L('마감되어 더 투표할 수 없어요.', 'The poll is closed to votes.');
    return;
  }
  if (mine) {
    $('vote-state').textContent = L(`${mine.name} 님으로 ${timeText(mine.at)}에 투표했어요.`, `You voted as ${mine.name} on ${timeText(mine.at)}.`);
    return;
  }
  if (poll.kind === 'date') {
    const left = draft.grades.filter((grade) => grade == null).length;
    const total = draft.grades.length;
    $('vote-state').textContent = left
      ? L(`${isSplit(poll) ? '후보' : '날짜'} ${total}개 가운데 ${left}개 남았어요.`, `${left} of ${plural(total, isSplit(poll) ? 'option' : 'date')} left.`)
      : L('모두 골랐어요.', 'All answered.');
    return;
  }
  const left = poll.options.length - draft.order.length;
  $('vote-state').textContent = left > 1
    ? L(`순위를 매길 후보가 ${left}개 남았어요.`, `${plural(left, 'option')} left to rank.`)
    : L('순위를 모두 매겼어요.', 'All ranked.');
}

function fillRest(grade) {
  const { draft } = state;
  draft.grades = draft.grades.map((value) => value ?? grade);
  renderBallotRows();
  updateLeft();
}

function resetOrder() {
  state.draft.order = [];
  state.draft.showMissing = false;
  renderBallotRows();
  updateLeft();
  $('ballot').querySelector('button')?.focus();
}

function renderBallot() {
  const { poll } = state;
  const draft = ensureDraft();
  const closed = Boolean(poll.closedAt);
  const mine = currentBallot();
  // A closed poll shows how everyone voted under the results instead.
  $('vote-form').hidden = closed;
  $('voter-name').value = draft.name;
  $('voter-name').disabled = closed;
  $('vote-help').textContent = poll.kind === 'date'
    ? L(`${isSplit(poll) ? '후보' : '날짜'}마다 ○ 좋아요, △ 되긴 해요(올 수는 있지만 다른 ${unitOf(poll)}이 좋아요), ✕ 못 가요 가운데 골라 주세요.`,
      `Answer each ${isSplit(poll) ? 'option' : 'date'} ○ Yes (you would like it), △ If need be (you can come, but would rather another ${unitOf(poll)}) or ✕ No (you cannot come).`)
    : L('좋은 순서대로 후보를 눌러 주세요. 누른 차례대로 1위, 2위가 되고, 마지막 하나는 저절로 꼴찌가 돼요. 순위가 붙은 후보를 다시 누르면 빠져요.',
      'Tap the options from best to worst. They go 1st, 2nd and on in the order you tap them, and the last one left goes last by itself. Tap a ranked option again to take it out.');
  let quick = [];
  if (!closed && poll.kind === 'date') {
    quick = [el('span', null, L(`안 고른 ${unitOf(poll)} 모두`, `Every ${unitOf(poll)} left:`)), ...DATE_ORDER.map((grade) => el('button', {
      type: 'button', class: 'ghost', onclick: () => fillRest(grade),
    }, gradeText(grade)))];
  } else if (!closed) {
    quick = [el('button', { type: 'button', class: 'ghost', onclick: resetOrder }, L('처음부터 다시 고르기', 'Start the order over'))];
  }
  $('quick-fill').replaceChildren(...quick);
  $('research-note').hidden = closed || !poll.research;
  renderBallotRows();
  $('vote-submit').textContent = mine ? L('고치기', 'Change') : L('투표하기', 'Vote');
  $('vote-submit').disabled = closed;
  $('vote-other').hidden = !mine || closed;
  $('vote-remove').hidden = !mine || closed;
  updateLeft();
}

// The grades the ballot being filled in gives, or null after saying what
// is still missing.
function draftGrades() {
  const { poll, draft } = state;
  if (poll.kind === 'date') {
    const missing = draft.grades.findIndex((grade) => grade == null);
    if (missing < 0) return draft.grades;
    draft.showMissing = true;
    for (const row of $('ballot').children) row.classList.toggle('missing', draft.grades[row.dataset.index] == null);
    const count = draft.grades.filter((grade) => grade == null).length;
    say('vote-message', L(`아직 고르지 않은 ${unitOf(state.poll)}이 ${count}개 있어요.`, `${plural(count, unitOf(state.poll))} still unanswered.`));
    $('ballot').children[missing].querySelector('input').focus();
    return null;
  }
  const order = fullOrder(draft, poll.options.length);
  if (order) return pointsOf(order);
  draft.showMissing = true;
  renderBallotRows();
  say('vote-message', L(`아직 순위를 매기지 않은 후보가 ${poll.options.length - draft.order.length}개 있어요.`,
    `${plural(poll.options.length - draft.order.length, 'option')} still unranked.`));
  $('ballot').querySelector('.missing button')?.focus();
  return null;
}

async function onVote(event) {
  event.preventDefault();
  const { poll, draft } = state;
  if (!poll || poll.closedAt) return;
  draft.name = $('voter-name').value;
  const grades = draftGrades();
  if (!grades) return;
  const entry = entryOf(poll.id) || {};
  const changing = draft.ballotId;
  // Voting goes along with research, which the page told the voter of
  // above the ballot; a ballot whose voter kept the poll out, while the
  // page still let them, keeps it out.
  const research = poll.research ? (changing && entry.optOut?.[changing] ? RESEARCH_OUT : RESEARCH_IN) : undefined;
  const checked = checkBallot({ name: draft.name, grades, research }, poll, lang());
  if (checked.problem) {
    say('vote-message', checked.problem);
    $('voter-name').focus();
    return;
  }
  const keys = { ...(entry.keys || {}) };
  await withBusy($('vote-submit'), async () => {
    try {
      const data = await api.vote(
        poll.id,
        { ...authOf(entry), ballotKey: changing ? keys[changing] : '' },
        { ...checked.ballot, ballotId: changing || undefined },
      );
      if (data.ballotKey) keys[data.ballotId] = data.ballotKey;
      const mine = { ...(entry.mine || {}), [data.ballotId]: [...checked.ballot.grades] };
      const optOut = { ...(entry.optOut || {}), [data.ballotId]: checked.ballot.research === RESEARCH_OUT };
      updateEntry(poll.id, { keys, mine, optOut, current: data.ballotId });
      markUnsent(poll.id, 'changed');
      state.draft = null;
      take(data);
      renderPoll();
      say('vote-message', changing
        ? L('고쳤어요. 결과는 마감한 뒤에 공개돼요.', 'Changed. The results show after the close.')
        : L('투표했어요. 마감 전에는 언제든 고칠 수 있고, 결과는 마감한 뒤에 공개돼요.', 'Voted. You can change it any time before the close, and the results show after it.'), true);
    } catch (error) {
      if (error.status === 401) {
        signedOut(error);
        return;
      }
      if (error.code === 'closed') {
        // Closed meanwhile: the page shows it closed, with the decision.
        await refresh();
        return;
      }
      if (error.code === 'ballot') {
        // Taken out meanwhile by the maker: what was picked becomes a new ballot.
        updateEntry(poll.id, { current: null });
        draft.ballotId = null;
        renderBallot();
        renderVoters();
      }
      say('vote-message', messageOf(error.message));
      if (error.body?.field === 'name') $('voter-name').focus();
    }
  });
}

function voteAsSomeoneElse() {
  updateEntry(state.poll.id, { current: null });
  state.draft = null;
  say('vote-message');
  renderBallot();
  renderVoters();
  $('voter-name').focus();
}

function editBallot(ballotId) {
  updateEntry(state.poll.id, { current: ballotId });
  state.draft = null;
  say('vote-message');
  renderBallot();
  renderVoters();
  $('vote-title').scrollIntoView({ block: 'start' });
  $('voter-name').focus({ preventScroll: true });
}

async function onRemoveMine() {
  const { poll } = state;
  const mine = currentBallot();
  if (!mine || !window.confirm(L(`${mine.name} 님의 투표를 지울까요?`, `Take back ${mine.name}'s vote?`))) return;
  const entry = entryOf(poll.id) || {};
  await withBusy($('vote-remove'), async () => {
    try {
      const data = await api.unvote(poll.id, { ...authOf(entry), ballotKey: entry.keys?.[mine.id] }, mine.id);
      const keys = { ...(entry.keys || {}) };
      const sent = { ...(entry.mine || {}) };
      delete keys[mine.id];
      delete sent[mine.id];
      updateEntry(poll.id, { keys, mine: sent, current: null });
      markUnsent(poll.id, 'changed');
      state.draft = null;
      take(data);
      renderPoll();
      say('vote-message', L('투표를 지웠어요.', 'The vote is taken back.'), true);
    } catch (error) {
      if (error.status === 401) signedOut(error);
      else say('vote-message', messageOf(error.message));
    }
  });
}

// `word` with the particle that follows it, the first of `pair` after a
// final consonant and the second after a vowel: 날이, 후보가. Only ㄹ takes
// 로 rather than 으로.
function josa(word, pair) {
  const [consonant, vowel] = pair.split('/');
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  const last = code >= 0 && code < 11172 ? code % 28 : 0;
  return word + (last === 0 || (vowel === '로' && last === 8) ? vowel : consonant);
}

// A number with 으로 or 로 as it is read: 영, 삼, 육 and 십 take 으로.
function withRo(number) {
  return `${number}${/[036]$/.test(number) ? '으로' : '로'}`;
}

// What an option is called in a sentence: its label, for a date with its
// holiday.
function nameOf(index) {
  const { text, holiday } = optionOf(state.poll, index);
  return holiday ? `${text} ${holiday}` : text;
}

// Borda points as they read: 6, or 6.5.
function points(n) {
  const value = Number.isInteger(n) ? n : n.toFixed(1);
  return L(`${value}점`, `${value} ${Number(value) === 1 ? 'point' : 'points'}`);
}

// A share as it reads: 81%.
function percent(share) {
  return `${Math.round(share * 100)}%`;
}

// A date's preference score as it reads: 1.75.
function scoreText(score) {
  return String(Number(scoreOf(score, state.poll.options.length).toFixed(2)));
}

// What the slack let in, when the date `t` picked has more who cannot
// come than the date the fewest cannot come to, from `picked`, what
// pickDate() said: how many more, and why it stayed in the running.
function slackNote(picked, t) {
  const more = t.absent - picked.fewest;
  if (more <= 0) return '';
  const u = unitOf(state.poll);
  const voters = state.ballots.length;
  return L(` 못 오는 사람이 가장 적은 ${u}보다 ${more}명 많지만, ${voters}명이 투표해서 ${picked.slack}명 더까지는 함께 견줘요.`,
    ` That is ${more} more absent than the best-attended ${u}: with ${plural(voters, 'voter')}, ${u}s with up to ${picked.slack} more are weighed together.`);
}

// Why option `index` was picked, from `picked`, what pick() said.
function reason(picked, index) {
  const { poll } = state;
  const t = picked.tallies[index];
  switch (picked.by) {
    case 'absent':
      return t.absent === 0
        ? L(`투표한 사람이 모두 올 수 있는 ${unitOf(poll)}은 이것뿐이에요.`, `It is the only ${unitOf(poll)} everyone who voted can come to.`)
        : L(`못 오는 사람이 ${t.absent}명으로 가장 적어요.`, `The fewest cannot come: ${t.absent}.`);
    case 'score': {
      // The most who cannot come to a date still in the running.
      const most = picked.fewest + picked.slack;
      const which = most === 0 ? L('모두 올 수 있는', 'everyone can come to')
        : picked.slack === 0 ? L(`못 오는 사람이 가장 적은(${most}명)`, `the fewest cannot come to (${most})`)
        : L(`못 오는 사람이 ${most}명 이하인`, `at most ${most} cannot come to`);
      const among = picked.pool.length === poll.options.length ? '' : L(
        `${which} ${unitOf(poll)} ${picked.pool.length}개 가운데 `,
        `Of the ${plural(picked.pool.length, unitOf(poll))} ${which}, `);
      return L(`${among}선호 점수가 ${withRo(scoreText(t.score))} 가장 높아요.`,
        `${among}${among ? 'it has' : 'It has'} the highest preference score, ${scoreText(t.score)}.`) + slackNote(picked, t);
    }
    case 'fewer':
      return L(`선호 점수가 ${withRo(scoreText(t.score))} 같은 ${unitOf(poll)} ${picked.top.length}개 가운데 못 오는 사람이 ${t.absent}명으로 가장 적어요.`,
        `Of the ${plural(picked.top.length, unitOf(poll))} level on preference score at ${scoreText(t.score)}, the fewest cannot come to it: ${t.absent}.`)
        + slackNote(picked, t);
    case 'condorcet':
      return L('맞대결에서 다른 모든 후보를 이겨요 (콩도르세 승자).', 'It beats every other option head to head (the Condorcet winner).');
    case 'borda': {
      const why = picked.cycle
        ? L('맞대결이 서로 물고 물려(콩도르세의 역설)', 'Head-to-heads go round in a circle (the Condorcet paradox), so')
        : L('맞대결에서 비겨', 'Head-to-heads end level, so');
      return L(`${why} 모두를 이기는 후보가 없어, 보르다 점수로 정했어요. ${points(picked.borda[index])}으로 가장 높아요.`,
        `${why} nothing beats everything; the Borda score settled it, the highest at ${points(picked.borda[index])}.`);
    }
    default:
      return poll.decision?.drawn && poll.decision.index === index
        ? L('끝까지 같아 공동 1위였고, 룰렛으로 뽑혔어요.', 'It stayed level for first to the end, and the roulette drew it.')
        : L('끝까지 같아 공동 1위예요.', 'It stays level for first to the end.');
  }
}

// "2승 1무 1패" for a head-to-head record.
function recordText({ won, drew, lost }) {
  return L([`${won}승`, drew > 0 && `${drew}무`, `${lost}패`], [`${won} won`, drew > 0 && `${drew} drawn`, `${lost} lost`])
    .filter(Boolean).join(L(' ', ', '));
}

// A bar of `parts`, { tone, n, label }, each as long as its count.
function barOf(parts) {
  return el('div', { class: 'bar', role: 'img', 'aria-label': parts.map(({ label, n }) => L(`${label} ${n}명`, `${label} ${n}`)).join(', ') },
    parts.filter(({ n }) => n > 0).map(({ tone, n }) => {
      const part = el('span', { class: `tone-${tone}` });
      part.style.flexGrow = String(n);
      return part;
    }));
}

// An option's row of the results, with no place: the option decided on,
// with why, or one of those the roulette is to pick from, or any other.
function resultRow(t, picked, body, who) {
  const { poll } = state;
  const decided = poll.decision?.index === t.index;
  const spinning = poll.decision?.pending && picked.first.includes(t.index);
  return el('li', { class: `result${decided ? ' first' : ''}` },
    el('div', { class: 'result-body' },
      el('div', { class: 'result-label' }, optionNode(poll, t.index, 'strong'),
        decided && el('span', { class: 'tag decided' }, L('결정', 'Decided')),
        spinning && el('span', { class: 'tag' }, L('룰렛 후보', 'On the roulette'))),
      body,
      decided && el('p', { class: 'why' }, reason(picked, t.index)),
      el('details', { class: 'who' }, el('summary', null, who.title), who.body)));
}

function dateResult(t, picked) {
  const { ballots } = state;
  const parts = DATE_ORDER.map((grade) => ({ grade, tone: DATE_GRADES[grade].tone, label: L(DATE_GRADES[grade].label, DATE_GRADES[grade].labelEn), n: t.counts[grade] }));
  const names = (grade) => ballots.filter((ballot) => ballot.grades[t.index] === grade)
    .map((ballot) => (grade === YES ? `${ballot.name} ${percent(mileage(ballot.grades))}` : ballot.name)).join(', ');
  return resultRow(t, picked, [
    barOf(parts),
    el('p', { class: 'stats' }, `${parts.map(({ grade, n }) => `${DATE_GRADES[grade].short} ${n}`).join(' · ')} · ${L('선호 점수', 'preference score')} ${scoreText(t.score)}`),
  ], {
    title: L('누가 어떻게 골랐나요', 'Who answered what'),
    body: [
      el('dl', null, parts.filter(({ n }) => n > 0).map(({ grade, tone }) => [
        el('dt', { class: `tone-${tone}` }, gradeText(grade)),
        el('dd', null, names(grade)),
      ])),
      t.counts[YES] > 0 && el('p', { class: 'fine' }, L('%는 마일리지, 선호 점수는 ○를 준 사람들의 마일리지 합이에요.',
        'The % is mileage; the preference score adds up the mileage of those who gave it ○.')),
    ],
  });
}

// The tone of place `place` of `count`: the first best, the last meh.
function placeTone(place, count) {
  if (place === 0) return 'best';
  if (place === count - 1) return 'meh';
  return place / (count - 1) < 0.5 ? 'good' : 'mid';
}

function choiceResult(t, picked, wins) {
  const { poll, ballots } = state;
  const count = poll.options.length;
  const places = Array.from({ length: count }, (_, place) => ({
    place,
    tone: placeTone(place, count),
    label: L(`${place + 1}순위`, `#${place + 1}`),
    voters: ballots.filter((ballot) => ballot.grades[t.index] === count - 1 - place).map((ballot) => ballot.name),
  })).map((part) => ({ ...part, n: part.voters.length }));
  const duels = picked.tallies.filter((u) => u.index !== t.index).map((u) => {
    const [mine, theirs] = [wins[t.index][u.index], wins[u.index][t.index]];
    const outcome = mine > theirs ? 'won' : mine < theirs ? 'lost' : 'drew';
    return el('li', { class: `duel duel-${outcome}` },
      el('span', null, nameOf(u.index)), L(` ${mine} 대 ${theirs} ${{ won: '승', lost: '패', drew: '무' }[outcome]}`,
        ` ${mine} to ${theirs}, ${{ won: 'won', lost: 'lost', drew: 'drawn' }[outcome]}`));
  });
  const stats = L([`1순위 ${t.firsts}명`, `맞대결 ${recordText(t.record)}`, `보르다 ${points(t.total)}`],
    [`${t.firsts} put it first`, `head to head ${recordText(t.record)}`, `Borda ${points(t.total)}`]);
  return resultRow(t, picked, [barOf(places), el('p', { class: 'stats' }, stats.join(' · '))], {
    title: L('누가 몇 순위로 골랐나요', 'Who ranked it where'),
    body: [
      el('dl', null, places.filter(({ n }) => n > 0).map(({ label, tone, voters }) => [
        el('dt', { class: `tone-${tone}` }, label),
        el('dd', null, voters.join(', ')),
      ])),
      duels.length > 0 && [el('p', { class: 'duels-title' }, L('맞대결 (이 후보를 더 위에 둔 사람 대 상대를 더 위에 둔 사람)',
        'Head to head (voters putting this one higher, to those putting the other higher)')),
        el('ul', { class: 'duels' }, duels)],
    ],
  });
}

// What the page says when majorities give no Condorcet winner at the top:
// the circle they go round, or the draw, and how the rule settles it.
function renderParadox(first, wins) {
  const box = $('paradox');
  box.hidden = first.smith.length < 2;
  if (box.hidden) return;
  if (first.cycle) {
    const circle = [...first.cycle, first.cycle[0]];
    box.replaceChildren(
      el('strong', null, L('콩도르세의 역설', 'The Condorcet paradox')),
      el('p', null, L('다수결로 둘씩 견주면 후보들이 서로 물고 물려서, 모두를 이기는 후보가 없어요. 화살표는 이긴 쪽에서 진 쪽으로, 숫자는 더 위에 둔 사람 수예요.',
        'Compared two at a time by majority, the options go round in a circle, and nothing beats everything. Arrows go from the winner to the loser; the numbers count the voters putting each higher.')),
      el('ol', { class: 'circle' }, circle.slice(0, -1).map((a, i) => {
        const b = circle[i + 1];
        return el('li', null, el('span', null, nameOf(a)), el('span', { class: 'arrow' }, ` ${wins[a][b]}:${wins[b][a]} → `),
          el('span', null, nameOf(b)));
      })),
      el('p', null, L(`그래서 물고 물린 후보들(${first.smith.length}개) 가운데 보르다 점수가 가장 높은 후보를 골라요. 보르다 점수는 모든 맞대결을 한꺼번에 더하므로, 돌고 도는 부분은 서로 지워집니다.`,
        `So the page picks, of the ${first.smith.length} options in the circle, the one with the highest Borda score. The Borda score adds every head-to-head up at once, so what goes round in the circle cancels out.`)));
    return;
  }
  box.replaceChildren(
    el('strong', null, L('맞대결에서 비김', 'Level head to head')),
    el('p', null, L(`맞대결에서 비긴 후보가 있어 모두를 이기는 후보가 없어요. 그래서 맨 위에서 비긴 후보들(${first.smith.length}개) 가운데 보르다 점수가 가장 높은 후보를 골라요.`,
      `Options level head to head leave nothing that beats everything, so the page picks, of the ${first.smith.length} level at the top, the one with the highest Borda score.`)));
}

// The results on a calendar, a day for each date. A date split into times
// shows its best time: the one the fewest cannot come to, then the one
// with the highest score; its cell's title says how many can come to each.
function renderResultCalendar(picked) {
  const { poll, ballots } = state;
  const voters = ballots.length;
  const timesOf = new Map();
  poll.options.forEach((option, index) => {
    timesOf.set(option.date, [...(timesOf.get(option.date) || []), { t: picked.tallies[index], slot: option.slot || null }]);
  });
  const better = (a, b) => (b.t.absent < a.t.absent || (b.t.absent === a.t.absent && b.t.score > a.t.score) ? b : a);
  const byDate = new Map([...timesOf].map(([date, times]) => [date, times.reduce(better).t]));
  const split = isSplit(poll);
  const months = [...new Set(poll.options.map((option) => option.date.slice(0, 7)))];
  $('result-cal').replaceChildren(...months.map((ym) => {
    const { year, month } = monthOf(`${ym}-01`);
    return el('div', { class: 'result-month' },
      el('h3', null, monthLabel(year, month, lang())),
      el('div', { class: 'cal-grid' },
        weekdays().map((name, weekday) => el('span', {
          class: `cal-wd${weekday === 0 ? ' sun' : weekday === 6 ? ' sat' : ''}`, 'aria-hidden': 'true',
        }, name)),
        monthWeeks(year, month).flat().map((iso) => {
          if (!iso) return el('span', { class: 'cal-blank', 'aria-hidden': 'true' });
          const kind = dayKind(iso, state.holidays);
          const t = byDate.get(iso);
          if (!t) return el('span', { class: `rc-day ${kind}`, 'aria-hidden': 'true' }, String(Number(iso.slice(8))));
          const can = voters - t.absent;
          const heat = t.counts[YES] === voters ? 3 : t.absent === 0 ? 2 : can * 2 >= voters ? 1 : 0;
          const times = timesOf.get(iso);
          const decided = times.some((time) => time.t.index === poll.decision?.index);
          const each = split && times.some((time) => time.slot)
            ? times.map((time) => `${time.slot || L('하루', 'whole day')} ${L(`${voters - time.t.absent}명`, voters - time.t.absent)}`).join(', ')
            : L(`${can}명`, String(can));
          return el('span', {
            class: `rc-day candidate ${kind}${decided ? ' top' : ''}`,
            'data-heat': heat,
            title: L(`${dateLabel(iso, 0)} · ${voters}명 중 ${each} 가능`, `${dateLabel(iso, 0, 'en')} · of ${voters}, can come: ${each}`),
          }, el('span', null, String(Number(iso.slice(8)))), el('span', { class: 'rc-count' }, `${can}/${voters}`));
        })));
  }), el('p', { class: 'rc-legend' }, L('칸의 숫자는 올 수 있는 사람(○ 또는 △)/투표한 사람입니다. 진할수록 모두가 되고, 테두리가 진한 날이 결정된 날입니다.',
    'Each day counts those who can come (○ or △) out of those who voted. The darker, the more can come, and the day decided has the dark border.'),
  split ? L(' 시간대를 나눈 날은 가장 많이 올 수 있는 시간대의 숫자예요.', ' A day split into times shows the time the most can come to.') : ''));
}

// Other well-known rules, what each picks, as the page speaks: a date
// rule's text takes the word for the poll's options, a day or a time, and
// `picked`, what pickDate() said, so that the rule without mileage names
// the dates the slack lets in as this page's rule does.
const otherRulesText = () => ({
  date: [
    ['flat', L('마일리지 없이', 'Without mileage'), (u, picked) => (picked.slack
      ? L(`이 페이지처럼 못 오는 사람이 ${picked.fewest + picked.slack}명 이하인 ${u} 가운데, 누구의 ○든 한 표로 세어 가장 많은 ${u}. 같으면 못 오는 사람이 더 적은 ${u}이에요.`,
        `Like this page, of the ${u}s at most ${picked.fewest + picked.slack} cannot come to, the one with the most ○, each counting one vote, whoever gave it; when level, the one fewer cannot come to.`)
      : L(`못 오는 사람이 가장 적은 ${u} 가운데, 누구의 ○든 한 표로 세어 가장 많은 ${u}.`,
        `Of the ${u}s the fewest cannot come to, the one with the most ○, each counting one vote, whoever gave it.`))],
    ['likes', L('○만 센다면', 'Counting ○ alone'), (u) => L(`못 오는 사람은 따지지 않고 ○가 가장 많은 ${u}.`,
      `The ${u} with the most ○, whoever cannot come.`)],
    ['sum', L('점수 합계 (공리주의)', 'Total score (utilitarian)'), (u) => L(`○ 2점, △ 1점, ✕ 0점을 모두 더한 값이 가장 큰 ${u}. 여럿의 작은 만족이 몇 사람의 불참을 덮을 수 있어요.`,
      `The ${u} with the highest sum of ○ 2, △ 1 and ✕ 0 points. Many small likings can outweigh a few people missing out.`)],
  ],
  choice: [
    ['plurality', L('최다 1위', 'Plurality'), L('1위로 꼽은 사람이 가장 많은 후보. 흔한 다수결이지만, 표가 갈리면 다수가 꺼리는 후보가 뽑힐 수 있어요.',
      'The option the most put first. The usual majority vote, but when votes split it can pick an option most would rather avoid.')],
    ['borda', L('보르다 점수', 'Borda score'), L('모든 후보와 견준 보르다 점수가 가장 높은 후보. 역설은 없지만, 비슷한 후보가 늘면 결과가 흔들릴 수 있어요.',
      'The option with the highest Borda score against all others. No paradox, but adding similar options can sway it.')],
    ['copeland', L('맞대결 승수 (코플랜드)', 'Head-to-head wins (Copeland)'), L('맞대결에서 가장 많이 이긴 후보. 비기면 반 승으로 셉니다.',
      'The option that wins the most head-to-heads, a draw counting half a win.')],
    ['rawls', L('최소 수혜자 우선 (롤스)', 'Best for the worst off (Rawls)'), L('가장 낮은 순위가 가장 높은 후보. 누구에게도 꼴찌가 아닌 쪽이지만, 여럿이 크게 원하는 후보를 놓칠 수 있어요.',
      'The option whose lowest place is highest. Nobody’s last, but it can miss an option many want much more.')],
  ],
});

function renderOthers(picked) {
  const { poll, ballots } = state;
  const picks = otherRules(poll.kind, ballots, poll.options.length, poll.slackEvery);
  const fair = picked.first;
  const same = (list) => list.length === fair.length && list.every((index) => fair.includes(index));
  $('others').replaceChildren(...otherRulesText()[poll.kind].map(([key, name, what]) => el('li', null,
    el('span', { class: 'rule-name' }, name),
    el('span', { class: 'fine' }, typeof what === 'function' ? what(unitOf(poll), picked) : what),
    el('span', { class: 'rule-pick' }, `→ ${picks[key].map((index) => nameOf(index)).join(', ')}`,
      same(picks[key]) && el('span', { class: 'same' }, L(' 이 페이지와 같아요', ' the same as this page'))))));
}

function renderHow() {
  const spinner = LINKS ? L('투표를 만든 사람이', 'the poll’s maker') : L('그룹 ID와 PIN을 아는 사람 누구나', 'anyone with the group ID and PIN');
  // Days, or times once the dates are split: the same sentences either way.
  const u = unitOf(state.poll);
  const n = state.poll.options.length;
  // A poll made with slack lets in, for every `k` voters, a date one more
  // cannot come to; one made without keeps the fewest only.
  const k = state.poll.slackEvery || 0;
  const steps = state.poll.kind === 'date'
    ? L([
      `✕(못 가요)가 가장 적은 ${u}만 남겨요. 가장 많은 사람이 올 수 있는 ${u}이에요. 여기서는 누구나 한 사람으로 셉니다.${k ? ` 다만 이 투표는 몇 명 못 와도 괜찮은 투표예요. 투표한 사람이 ${k}명 이상이면 ${k}명마다 한 명씩 더 못 오는 ${u}까지 남겨요(${k}~${2 * k - 1}명이면 한 명, ${2 * k}~${3 * k - 1}명이면 두 명). 큰 모임에서 ✕ 하나 때문에 ${u}이 통째로 빠지지 않게 하려는 것이라, 고른 ${u}에 못 오는 사람이 가장 적은 ${u}보다 그만큼 많을 수 있어요.` : ''}`,
      `그중 선호 점수가 가장 높은 ${u}이에요. 선호 점수는 ${thatUnit(state.poll, '그')} ○를 준 사람들의 마일리지를 더한 값이에요.`,
      `마일리지는 모두 100%에서 시작해 ✕ 하나에 1/${n}(후보 ${isSplit(state.poll) ? '' : '날짜 '}수), △ 하나에 그 절반씩 줄고, 남은 만큼이 그 사람 ○ 하나의 무게예요. 여러 ${u}을 열어 둔 사람의 ○는 더 무겁고, 그런 사람이 △를 준 ${u}은 그만큼 점수를 덜 받아요. ✕는 1단계에서 누구나 한 사람으로 온전히 세고, 마일리지가 재는 것은 그다음 선호뿐이에요.`,
      `${k ? `선호 점수가 같으면 못 오는 사람이 더 적은 ${u}이에요. ` : ''}그래도 같으면 공동 1위로 두고, 마감한 뒤 ${spinner} 공동 1위를 룰렛에 올려 돌려서 하나를 뽑아요.`,
      `뽑힌 ${u}에 ✕를 준 사람은 결정 바로 밑에 불참자로 이름이 나와요.`,
    ], [
      `Only the ${u}s the fewest cannot come to (✕ No) stay: the ${u}s the most can come to. Here everyone counts as one.${k ? ` In this poll it is OK if a few can’t come: with ${k} voters or more, ${u}s with one more absent for every ${k} voters stay too (one more with ${k} to ${2 * k - 1} voters, two with ${2 * k} to ${3 * k - 1}). In a big group no single ✕ knocks a ${u} out, so the ${u} picked may have that many more absent than the best-attended one.` : ''}`,
      `Of those, the ${u} with the highest preference score, which adds up the mileage of those who gave it ○.`,
      `Everyone’s mileage starts at 100%; each ✕ takes 1/${n} off it (${n} being the number of options) and each △ half that, and what is left weighs each of their ○. The ○ of someone who leaves many ${u}s open weighs more, and a ${u} they give △ loses more. A ✕ counts in full in step 1, where everyone counts as one; mileage weighs only the preference that comes next.`,
      `${k ? `Of ${u}s level on preference score, the one fewer cannot come to. ` : ''}When that still leaves a tie, the options level for first wait for the roulette, which ${spinner} spins after the close to draw one.`,
      `Whoever gave ✕ to the ${u} picked is named as absent right under the decision.`,
    ])
    : L([
      '모두가 모든 후보에 순위를 매겨요. 후보가 n개면 누구나 n-1점부터 0점까지를 한 번씩 주는 셈이라, 누구의 표든 무게가 같아요.',
      '맞대결에서 다른 모든 후보를 이기는 후보가 있으면(콩도르세 승자) 그 후보예요. 두 후보 가운데 한쪽을 더 위에 둔 사람이 많으면 그쪽이 이겨요.',
      '서로 물고 물리거나 비겨서 그런 후보가 없으면(콩도르세의 역설), 물고 물린 후보들 가운데 보르다 점수가 가장 높은 후보예요. 한 사람마다 아래에 둔 후보 하나에 1점씩 줘요.',
      `그래도 같으면 공동 1위로 두고, 마감한 뒤 ${spinner} 공동 1위를 룰렛에 올려 돌려서 하나를 뽑아요.`,
    ], [
      'Everyone ranks every option. With n options everyone hands out n−1 points down to 0, once each, so every ballot weighs the same.',
      'An option that beats every other head to head (the Condorcet winner) is picked. Of two options, the one more voters put higher wins.',
      'When there is none, because options go round in a circle or draw (the Condorcet paradox), the one in the circle with the highest Borda score is picked: a point from each voter for every option they put below it.',
      `When that still leaves a tie, the options level for first wait for the roulette, which ${spinner} spins after the close to draw one.`,
    ]);
  steps.push(...L([
    '1위 하나만 고르고, 나머지 후보에는 순위를 매기지 않아요. 결과에는 후보마다 누가 무엇을 골랐는지만 보여요.',
    '누가 무엇을 골랐는지는 마감한 뒤에 공개돼요. 남의 표를 보고 셈을 해서 투표하는 일을 막기 위해서예요.',
  ], [
    'Only first place is picked; the other options are not ranked. The results show, for each option, who picked what.',
    'Who picked what shows after the close, so that nobody votes by working out the others’ votes.',
  ]));
  $('how-steps').replaceChildren(...steps.map((step) => el('li', null, step)));
}

function renderResults() {
  const { poll, ballots } = state;
  const closed = Boolean(poll.closedAt);
  const shown = closed && ballots.length > 0;
  renderHow();
  $('others-panel').hidden = !shown;
  $('result-cal').hidden = !shown || poll.kind !== 'date';
  $('paradox').hidden = true;
  if (!shown) {
    $('results-summary').textContent = closed ? '' : L(`${ballots.length}명 투표 · 마감 뒤 공개`, `${plural(ballots.length, 'vote')} · shown after the close`);
    $('results').replaceChildren(el('li', { class: 'empty' }, closed
      ? L('아무도 투표하지 않았어요.', 'Nobody voted.')
      : L(`${ballots.length ? '' : '아직 아무도 투표하지 않았어요. '}누가 무엇을 골랐는지와 결과는 마감한 뒤에 모두에게 공개돼요. 그 전에는 누가 투표했는지만 보여요.`,
        `${ballots.length ? '' : 'Nobody has voted yet. '}Who picked what, and the result, show to everyone after the close. Until then only who voted shows.`)));
    return;
  }
  const count = poll.options.length;
  const picked = pick(poll.kind, ballots, count, poll.slackEvery);
  // The option decided on first, then the others as the poll lists them.
  const decided = poll.decision?.index ?? null;
  const order = picked.tallies.filter((t) => t.index === decided).concat(picked.tallies.filter((t) => t.index !== decided));
  $('results-summary').textContent = L(`${ballots.length}명 · 마감 결과${LINKS ? ' · 이 기기가 받은 투표' : ''}`,
    `${plural(ballots.length, 'vote')} · final${LINKS ? ' · the votes this device has' : ''}`);
  if (poll.kind === 'date') {
    $('results').replaceChildren(...order.map((t) => dateResult(t, picked)));
    renderResultCalendar(picked);
  } else {
    const wins = pairwise(ballots, count);
    renderParadox(picked, wins);
    $('results').replaceChildren(...order.map((t) => choiceResult(t, picked, wins)));
  }
  renderOthers(picked);
}

function renderVoters() {
  const { poll, ballots } = state;
  const keys = entryOf(poll.id)?.keys || {};
  // After a date poll closes, each voter's mileage, which weighed their ○.
  const weighed = Boolean(poll.closedAt) && poll.kind === 'date';
  $('voters-section').hidden = ballots.length === 0;
  $('voters').replaceChildren(...ballots.map((ballot) => {
    const editable = Boolean(keys[ballot.id]) && !poll.closedAt && state.draft?.ballotId !== ballot.id;
    return el('li', { class: editable ? null : 'plain' }, ballot.name,
      weighed && ballot.grades && el('small', { class: 'mileage-tag' }, L(`마일리지 ${percent(mileage(ballot.grades))}`, `mileage ${percent(mileage(ballot.grades))}`)),
      editable && el('button', {
        type: 'button', class: 'ghost', 'aria-label': L(`${ballot.name} 님의 투표 고치기`, `Change ${ballot.name}'s vote`),
        onclick: () => editBallot(ballot.id),
      }, L('고치기', 'Change')));
  }));
  $('voters-note').hidden = state.sameNames.length === 0;
  $('voters-note').textContent = L(`이름이 같은 투표가 여러 기기에서 들어왔어요: ${state.sameNames.join(', ')}. 가장 나중 것만 셉니다.`,
    `Votes under the same name came from several devices: ${state.sameNames.join(', ')}. Only the latest counts.`);
}

// On the API anyone with the PIN may close the poll, so that it decides
// even when its maker has lost the admin code: from below the results, or
// for the maker from their menu, where they also reopen it. In links only
// the maker closes.
function renderCloseRow() {
  const { poll } = state;
  $('close-row').hidden = LINKS || Boolean(poll.closedAt) || Boolean(entryOf(poll.id)?.adminKey);
  say('close-message');
}

async function onCloseNow(event) {
  const { poll } = state;
  if (!poll || poll.closedAt) return;
  if (!window.confirm(L('지금 마감할까요? 마감하면 투표를 더 받지 않고 결과가 정해져요. 다시 여는 건 투표를 만든 사람만 할 수 있어요.',
    'Close the poll now? Once closed, it takes no more votes and the result is settled. Only its maker can open it again.'))) return;
  await withBusy(event.currentTarget, async () => {
    try {
      reload(await api.close(poll.id, authOf(entryOf(poll.id))));
    } catch (error) {
      if (error.status === 401) {
        signedOut(error);
        return;
      }
      say('close-message', messageOf(error.message));
    }
  });
}

async function adminCall(button, call, done) {
  const { poll } = state;
  await withBusy(button, async () => {
    try {
      done(await call(poll.id, authOf(entryOf(poll.id))));
    } catch (error) {
      if (error.status === 401) {
        signedOut(error);
        return;
      }
      if (error.code === 'admin') {
        updateEntry(poll.id, { adminKey: null });
        renderAdmin();
      }
      say('admin-message', messageOf(error.message));
    }
  });
}

function reload(data) {
  take(data);
  markUnsent(data.poll.id, 'changed');
  renderPoll();
}

async function onAdminKey(event) {
  event.preventDefault();
  const key = $('admin-key-input').value.trim();
  if (!key) return;
  const { poll } = state;
  try {
    const data = await api.load(poll.id, { adminKey: key });
    updateEntry(poll.id, { adminKey: key });
    take(data);
    renderPoll();
    $('admin').open = true;
  } catch (error) {
    say('admin-message', error.status === 401 ? L('관리 코드가 맞지 않아요.', 'The admin code is wrong.') : messageOf(error.message));
  }
}

function renderAdmin() {
  const { poll, ballots } = state;
  const entry = entryOf(poll.id) || {};
  const body = $('admin-body');
  if (!entry.adminKey) {
    body.replaceChildren(el('form', { class: 'admin-block', novalidate: true, onsubmit: onAdminKey },
      el('p', { class: 'fine' }, L('투표를 만든 기기에서는 이 메뉴가 바로 열려요. 다른 기기에서 쓰려면 투표를 만들 때 받은 관리 코드를 넣어 주세요.',
        'This menu opens by itself on the device that made the poll. To use it on another, enter the admin code the poll was made with.')),
      el('label', { class: 'field' }, el('span', null, L('관리 코드', 'Admin code')),
        el('input', { id: 'admin-key-input', type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' })),
      el('p', { class: 'message', id: 'admin-message', role: 'alert' }),
      el('div', { class: 'actions' }, el('button', { type: 'submit', class: 'ghost' }, L('확인', 'OK')))));
    return;
  }
  const closed = Boolean(poll.closedAt);
  body.replaceChildren(
    el('div', { class: 'admin-block' },
      el('h3', null, closed ? L('다시 열기', 'Reopen') : L('마감하기', 'Close')),
      el('p', { class: 'fine' }, closed
        ? L('다시 열면 투표를 더 받고, 결정은 지워집니다. 지난 마감 시각도 지워집니다. 다시 마감했을 때 공동 1위가 같으면 룰렛 결과도 그대로예요.',
          'Reopened, the poll takes votes again and its decision goes, as does a deadline that passed. Closed again on the same tie, it keeps the roulette’s draw.')
        : L('마감하면 투표를 더 받지 않고, 지금까지의 투표로 하나를 정합니다. 공동 1위면 마감한 뒤 룰렛을 돌려 하나를 뽑아요.',
          'Closed, the poll takes no more votes and decides by the votes so far. A tie for first is drawn by the roulette after the close.')),
      LINKS && el('p', { class: 'fine' }, closed
        ? L('다시 연 링크를 단톡방에 올려야 다른 사람에게도 열려요.', 'Post the reopened link in the group chat for it to open for the others too.')
        : L('마감하기 전에 단톡방에 올라온 링크를 모두 열어 투표를 합쳐 주세요. 마감한 뒤에는 마감 링크를 올려야 다른 사람에게도 마감돼요.',
          'Before closing, open every link posted in the group chat to merge the votes. After closing, post the closing link for it to close for the others too.')),
      el('div', { class: 'actions' }, el('button', {
        type: 'button', class: closed ? 'ghost' : 'primary', id: 'admin-close',
        onclick: (event) => adminCall(event.currentTarget, closed ? api.reopen : api.close, reload),
      }, closed ? L('다시 열기', 'Reopen') : L('지금 마감하기', 'Close now')))),
    ballots.length > 0 && el('div', { class: 'admin-block' },
      el('h3', null, L('투표 지우기', 'Take out votes')),
      el('p', { class: 'fine' }, closed
        ? L('마감된 동안에는 투표를 지울 수 없어요.', 'Votes cannot be taken out while the poll is closed.')
        : L('잘못 들어간 투표나, 같은 사람이 다른 이름으로 두 번 한 투표를 지울 수 있어요.',
          'Take out a vote that should not be there, or one person’s second vote under another name.')),
      el('ul', { class: 'voter-list' }, ballots.map((ballot) => el('li', null, ballot.name, el('button', {
        type: 'button', class: 'ghost danger', disabled: closed, 'aria-label': L(`${ballot.name} 님의 투표 지우기`, `Take out ${ballot.name}'s vote`),
        onclick: (event) => {
          if (!window.confirm(L(`${ballot.name} 님의 투표를 지울까요?`, `Take out ${ballot.name}'s vote?`))) return;
          adminCall(event.currentTarget, (id, auth) => api.unvote(id, auth, ballot.id), reload);
        },
      }, L('지우기', 'Take out')))))),
    el('div', { class: 'admin-block' },
      el('h3', null, L('관리 코드', 'Admin code')),
      el('p', { class: 'fine' }, LINKS
        ? L('다른 기기에서 이 메뉴를 쓰려면 이 코드가 필요해요. 이 코드가 있으면 마감하고 룰렛도 돌릴 수 있으니, 아무에게도 알려 주지 마세요.',
          'This menu needs this code on another device. With it anyone can close the poll and spin the roulette, so tell nobody.')
        : L('다른 기기에서 이 메뉴를 쓰려면 이 코드가 필요해요. 다른 사람에게는 알려 주지 마세요.',
          'This menu needs this code on another device. Do not tell it to anyone else.')),
      el('div', { class: 'key-row' }, el('code', null, entry.adminKey), el('button', {
        type: 'button', class: 'act', onclick: (event) => copyText(entry.adminKey, event.currentTarget),
      }, L('복사', 'Copy')))),
    !LINKS && el('div', { class: 'admin-block' },
      el('h3', null, L('투표 삭제', 'Delete the poll')),
      el('p', { class: 'fine' }, L('투표와 모든 기록을 지금 서버에서 지웁니다. 되돌릴 수 없어요.',
        'Deletes the poll and everything of it from the server now. It cannot be undone.')),
      el('div', { class: 'actions' }, el('button', {
        type: 'button', class: 'ghost danger', id: 'admin-delete',
        onclick: (event) => {
          if (!window.confirm(L(`'${poll.title}' 투표와 모든 기록을 지울까요? 되돌릴 수 없어요.`,
            `Delete '${poll.title}' and everything of it? It cannot be undone.`))) return;
          adminCall(event.currentTarget, api.remove, () => {
            forgetEntry(poll.id);
            state.poll = null;
            state.draft = null;
            state.flash = L(`'${poll.title}' 투표를 지웠어요.`, `'${poll.title}' was deleted.`);
            navigate('');
          });
        },
      }, L('투표 삭제', 'Delete the poll')))),
    el('p', { class: 'message', id: 'admin-message', role: 'alert' }));
}

function leave() {
  const { id } = state.route;
  const ask = LINKS
    ? L('이 기기에서 이 투표를 지울까요? 이 기기가 받은 투표와 열쇠, PIN이 사라져요. 단톡방의 링크로 다시 열 수 있고, 만든 사람이라면 관리 코드도 필요해요.',
      'Forget this poll on this device? The votes it received, its key and PIN go. A link from the group chat opens it again, and its maker needs the admin code too.')
    : L('이 기기에서 이 투표의 열쇠와 PIN을 지울까요? 다시 들어오려면 PIN이 필요하고, 만든 사람이라면 관리 코드도 필요해요.',
      'Forget this poll’s key and PIN on this device? Getting back in takes the PIN, and its maker needs the admin code too.');
  if (!window.confirm(ask)) return;
  if (LINKS) api.remove(id);
  forgetEntry(id);
  state.poll = null;
  state.draft = null;
  navigate('');
}

// --- Links -----------------------------------------------------------------

// A link opened on this page: its ballots added to the poll this device
// keeps, or, for a poll new to it, its group ID and PIN asked for. Says
// whether there was a link.
async function receive(text) {
  const [found] = payloadsIn(text);
  if (!found) return false;
  // A link put into a page that keeps its poll on the API loads in links.
  if (!LINKS) {
    location.reload();
    return true;
  }
  history.replaceState(null, '', location.pathname + location.search);
  const [result] = await api.absorb(found.payload);
  if (result) {
    if (!entryOf(result.id)?.token) updateEntry(result.id, { token: 'link' });
    state.loadedAt = 0;
    state.notice = result.added
      ? L(`링크에서 새 투표 ${result.added}개를 합쳤어요.`, `Merged ${plural(result.added, 'new vote')} from the link.`)
      : result.changed ? L('링크에서 마감이나 룰렛 결과를 받았어요.', 'The link brought a close or the roulette’s draw.')
        : L('링크의 내용은 이미 이 기기에 다 있어요.', 'This device already has everything in the link.');
    navigate(`?g=${encodeURIComponent(result.id)}`, { replace: true });
    return true;
  }
  state.pending = found.payload;
  navigate('?join', { replace: true });
  return true;
}

async function onMerge() {
  const text = $('merge-input').value;
  if (payloadsIn(text).length === 0) {
    say('merge-message', L('붙여 넣은 글에서 투표 링크를 찾지 못했어요.', 'No poll link was found in what was pasted.'));
    return;
  }
  const results = (await api.absorb(text)).filter((result) => result.id === state.poll.id);
  if (results.length === 0) {
    say('merge-message', L('이 투표의 링크가 아니에요.', 'That is not a link to this poll.'));
    return;
  }
  const added = results.reduce((sum, result) => sum + result.added, 0);
  const changed = results.some((result) => result.changed);
  $('merge-input').value = '';
  await refresh();
  let said = L('이미 이 기기에 다 있는 내용이에요.', 'This device already has all of it.');
  if (added) said = L(`새 투표 ${added}개를 합쳤어요.`, `Merged ${plural(added, 'new vote')}.`);
  else if (changed) said = L('마감이나 룰렛 결과를 받았어요.', 'Got a close or the roulette’s draw.');
  say('merge-message', said, true);
}

// --- Start -----------------------------------------------------------------

async function loadHolidays() {
  try {
    const res = await fetch('../common/holidays.json', { cache: 'no-cache' });
    if (!res.ok) return;
    const doc = await res.json();
    state.holidays = doc.dates || {};
    state.through = holidaysThrough(state.holidays);
    state.holidaysLoaded = true;
  } catch {
    // The calendar shows weekends without the holidays.
  } finally {
    // What goes to research waits for them, and says when they did not come.
    state.holidaysTried = true;
  }
}

function wire() {
  document.addEventListener('click', (event) => {
    const link = event.target.closest('a[data-nav]');
    if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(new URL(link.href).search);
  });
  window.addEventListener('popstate', () => (API_BASE && linksFor(location) !== LINKS ? location.reload() : show()));
  window.addEventListener('hashchange', () => receive(location.hash));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || state.route.view !== 'poll' || !state.poll) return;
    if (Date.now() - state.loadedAt > 15000) refresh();
  });

  $('enter-form').addEventListener('submit', onEnter);
  $('create-form').addEventListener('submit', onCreate);
  for (const radio of document.querySelectorAll('input[name="kind"]')) {
    radio.addEventListener('change', () => {
      state.kind = radio.value;
      say('create-message');
      renderKind();
    });
  }
  $('add-choice').addEventListener('click', addChoice);
  $('lang-toggle').addEventListener('click', switchLang);
  $('slot-add').addEventListener('click', addTypedSlot);
  $('slot-input').addEventListener('keydown', (event) => onSlotKey(event, addTypedSlot));
  $('random-pin').addEventListener('click', randomPin);
  $('gate-form').addEventListener('submit', onGate);
  $('vote-form').addEventListener('submit', onVote);
  $('voter-name').addEventListener('input', () => {
    if (state.draft) state.draft.name = $('voter-name').value;
  });
  $('vote-other').addEventListener('click', voteAsSomeoneElse);
  $('vote-remove').addEventListener('click', onRemoveMine);
  $('refresh').addEventListener('click', (event) => withBusy(event.currentTarget, refresh));
  $('close-now').addEventListener('click', onCloseNow);
  $('leave').addEventListener('click', leave);
  $('copy-invite').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    if (LINKS) await linkNow();
    copyText(inviteText(state.poll, entryOf(state.poll.id)?.pin), button);
  });
  $('copy-link').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    copyText(LINKS ? await linkNow() : shareLink(state.poll.id), button);
  });
  $('share-native').addEventListener('click', async () => {
    try {
      if (LINKS) await linkNow();
      await navigator.share({ title: state.poll.title, text: inviteText(state.poll, entryOf(state.poll.id)?.pin) });
    } catch {
      // Cancelled, or the browser would not share.
    }
  });
  $('send-copy').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    const { id } = state.poll;
    await linkNow();
    await copyText(sendText(), button);
    sent(id);
  });
  $('send-native').addEventListener('click', async () => {
    const { id } = state.poll;
    try {
      await linkNow();
      await navigator.share({ title: state.poll.title, text: sendText() });
      sent(id);
    } catch {
      // Cancelled, or the browser would not share.
    }
  });
  $('merge-submit').addEventListener('click', (event) => withBusy(event.currentTarget, onMerge));
}

// The toggle at the top right names the other language, in that language.
function renderToggle() {
  const toggle = $('lang-toggle');
  const other = lang() === 'en' ? 'ko' : 'en';
  toggle.textContent = other === 'en' ? 'English' : '한국어';
  toggle.lang = other;
  toggle.setAttribute('aria-label', other === 'en' ? 'Switch to English' : '한국어로 보기');
}

// Speaks the other language from now on, on this device, and draws the
// view again in it, where the page was.
function switchLang() {
  setLang(lang() === 'en' ? 'ko' : 'en');
  translateStatic();
  renderToggle();
  const at = window.scrollY;
  const { view } = state.route;
  if (view === 'home') showHome();
  else if (view === 'create') showCreate();
  else if (state.poll && state.poll.id === state.route.id && !$('poll-body').hidden) renderPoll({ quiet: true });
  else showPoll(state.route.id);
  renderFoot();
  window.scrollTo(0, at);
}

async function main() {
  document.body.dataset.mode = LINKS ? 'links' : 'server';
  translateStatic();
  renderToggle();
  wire();
  if (!await receive(location.hash)) show();
  await loadHolidays();
  if (state.route.view === 'create') {
    renderPicker();
    renderPicked();
  } else if (state.route.view === 'poll' && state.poll && !$('poll-body').hidden) {
    renderPoll({ quiet: true });
  }
}

main();
