import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LIMITS, MEH, NO, RESEARCH_IN, RESEARCH_OUT, SLACK_EVERY, YES, checkBallot, checkPoll, researchStatus,
} from '../site/poll-rules.js';
import { RESEARCH_VERSION, donationOf, donationProblem, isToken } from '../site/research.js';

// 20 November 2026, 10:00 in Korea.
const NOW = Date.parse('2026-11-20T01:00:00Z');

const OPTIONS = [{ date: '2026-12-24' }, { date: '2026-12-25' }, { date: '2026-12-26' }];
const BALLOTS = [
  { id: 'b1', name: '민수', grades: [YES, MEH, NO], at: '2026-11-20T02:00:00Z' },
  { id: 'b2', name: '지영', grades: [NO, YES, YES], at: '2026-11-20T03:00:00Z' },
  { id: 'b3', name: '현우', grades: [MEH, YES, NO], at: '2026-11-20T04:00:00Z' },
];

test('only a date poll may ask for research, and only when its maker ticks it', () => {
  const dates = { kind: 'date', title: '송년회', note: '', options: ['2026-12-24', '2026-12-26'] };
  assert.equal(checkPoll({ ...dates, research: true }, NOW).poll.research, true);
  assert.equal('research' in checkPoll(dates, NOW).poll, false);
  assert.equal('research' in checkPoll({ ...dates, research: 'yes' }, NOW).poll, false);
  const choice = { kind: 'choice', title: '송년회 장소', note: '', options: ['횟집', '고깃집'], research: true };
  assert.equal('research' in checkPoll(choice, NOW).poll, false);
});

test('a ballot keeps its voter\'s answer to the question only when the poll asks it', () => {
  const asking = { kind: 'date', options: OPTIONS, research: true };
  const input = { name: '민수', grades: [YES, MEH, NO] };
  assert.equal(checkBallot({ ...input, research: RESEARCH_IN }, asking).ballot.research, RESEARCH_IN);
  assert.equal(checkBallot({ ...input, research: RESEARCH_OUT }, asking).ballot.research, RESEARCH_OUT);
  assert.equal('research' in checkBallot({ ...input, research: 7 }, asking).ballot, false);
  assert.equal('research' in checkBallot({ ...input, research: RESEARCH_IN }, { kind: 'date', options: OPTIONS }).ballot, false);
});

test('a poll goes to research only when every ballot, two or more, went along', () => {
  assert.equal(researchStatus(false, [RESEARCH_IN, RESEARCH_IN]), null);
  assert.equal(researchStatus(true, [RESEARCH_IN, RESEARCH_IN]), 'ok');
  assert.equal(researchStatus(true, [RESEARCH_IN, RESEARCH_OUT, RESEARCH_IN]), 'declined');
  assert.equal(researchStatus(true, [RESEARCH_IN, undefined]), 'unasked');
  assert.equal(researchStatus(true, [RESEARCH_IN]), 'few');
  assert.equal(researchStatus(true, []), 'few');
});

test('the record has the answers, each date\'s weekday and holiday, and the slack, and nothing else', () => {
  const record = donationOf({ options: OPTIONS, ballots: BALLOTS }, { '2026-12-25': '성탄절' });
  assert.deepEqual(record, {
    v: RESEARCH_VERSION,
    weekdays: [4, 5, 6],
    holidays: [0, 1, 0],
    answers: [[0, 2, 2], [1, 2, 0], [2, 1, 0]],
    slackEvery: 0,
  });
  const text = JSON.stringify(record);
  for (const word of ['민수', '지영', '현우', 'b1', '2026', '성탄절']) assert.equal(text.includes(word), false, word);
  assert.equal(donationProblem(record), null);
});

test('the record takes each time on a date for an option of its own, each voter for a row', () => {
  // Options a, b, c: the 25th's 아침, 점심 and 저녁; d: the 26th, whole.
  const options = [
    { date: '2026-12-25', slot: '아침' }, { date: '2026-12-25', slot: '점심' }, { date: '2026-12-25', slot: '저녁' },
    { date: '2026-12-26' },
  ];
  // Voters A, B and C answer the three times of one day each differently.
  const ballots = [
    { name: '민수', grades: [YES, NO, MEH, YES] },
    { name: '지영', grades: [NO, YES, MEH, MEH] },
    { name: '현우', grades: [MEH, MEH, NO, YES] },
  ];
  const record = donationOf({ options, ballots }, { '2026-12-25': '성탄절' });
  assert.deepEqual(record, {
    v: RESEARCH_VERSION,
    weekdays: [5, 5, 5, 6],
    holidays: [1, 1, 1, 0],
    answers: [[0, 2, 1, 1], [1, 1, 0, 2], [2, 0, 1, 2]],
    slackEvery: 0,
  });
  // A row for each voter, a column for each option: every time apart.
  for (const row of record.answers) assert.equal(row.length, options.length);
  assert.equal(new Set(record.answers.map((row) => row.slice(0, 3).join(''))).size, 3);
  const text = JSON.stringify(record);
  for (const word of ['민수', '아침', '점심', '저녁', '2026', '성탄절']) assert.equal(text.includes(word), false, word);
  assert.equal(donationProblem(record), null);
});

test('the record is the same whatever order the ballots came in, and holidays may be unknown', () => {
  const one = donationOf({ options: OPTIONS, ballots: BALLOTS }, {});
  const other = donationOf({ options: OPTIONS, ballots: [...BALLOTS].reverse() }, {});
  assert.deepEqual(one, other);
  const unknown = donationOf({ options: OPTIONS, ballots: BALLOTS }, null);
  assert.equal(unknown.holidays, null);
  assert.equal(donationProblem(unknown), null);
});

test('the record says the slack its poll was counted with, and 0 for a poll made with none', () => {
  const slack = donationOf({ options: OPTIONS, ballots: BALLOTS, slackEvery: SLACK_EVERY }, {});
  assert.equal(slack.slackEvery, 7);
  assert.equal(donationProblem(slack), null);
  // A poll made while every date poll had slack for each ten voters says so.
  const ten = donationOf({ options: OPTIONS, ballots: BALLOTS, slackEvery: 10 }, {});
  assert.equal(ten.slackEvery, 10);
  assert.equal(donationProblem(ten), null);
  // Polls made with and without the slack give records research tells apart.
  assert.notDeepEqual(slack, donationOf({ options: OPTIONS, ballots: BALLOTS }, {}));
  assert.notDeepEqual(slack, ten);
  for (const slackEvery of [undefined, 0, -1, 1.5, '10', null]) {
    assert.equal(donationOf({ options: OPTIONS, ballots: BALLOTS, slackEvery }, {}).slackEvery, 0, String(slackEvery));
  }
  // A record as version 1 made it, with no slack in it, is not taken any more.
  const { slackEvery, ...old } = slack;
  assert.equal(donationProblem({ ...old, v: 1 }), 'version');
});

test('a record that does not fit is turned down', () => {
  const good = donationOf({ options: OPTIONS, ballots: BALLOTS }, {});
  assert.equal(donationProblem(null), 'not a record');
  assert.equal(donationProblem({ ...good, title: '송년회' }), 'unknown field');
  assert.equal(donationProblem({ ...good, v: 1 }), 'version');
  assert.equal(donationProblem({ ...good, v: RESEARCH_VERSION + 1 }), 'version');
  const { slackEvery, ...none } = good;
  assert.equal(donationProblem(none), 'slack');
  for (const bad of [-1, 1.5, '10', null, LIMITS.ballots + 1]) {
    assert.equal(donationProblem({ ...good, slackEvery: bad }), 'slack', String(bad));
  }
  assert.equal(donationProblem({ ...good, slackEvery: LIMITS.ballots }), null);
  assert.equal(donationProblem({ ...good, weekdays: [4] }), 'dates');
  assert.equal(donationProblem({ ...good, weekdays: Array(LIMITS.options.date + 1).fill(1) }), 'dates');
  assert.equal(donationProblem({ ...good, weekdays: [4, 5, 7] }), 'weekdays');
  assert.equal(donationProblem({ ...good, holidays: [0, 1] }), 'holidays');
  assert.equal(donationProblem({ ...good, holidays: [0, 2, 0] }), 'holidays');
  assert.equal(donationProblem({ ...good, answers: [[0, 1, 2]] }), 'voters');
  assert.equal(donationProblem({ ...good, answers: Array(LIMITS.ballots + 1).fill([0, 1, 2]) }), 'voters');
  assert.equal(donationProblem({ ...good, answers: [[0, 1, 2], [0, 1, 3]] }), 'answers');
  assert.equal(donationProblem({ ...good, answers: [[0, 1, 2], [0, 1]] }), 'answers');
});

test('a record goes under a random ID and key of 16 to 64 URL-safe characters', () => {
  assert.equal(isToken('Abc_def-1234567890'), true);
  assert.equal(isToken('short'), false);
  assert.equal(isToken('has space in it 12345'), false);
  assert.equal(isToken(undefined), false);
});
