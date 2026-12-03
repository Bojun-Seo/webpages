// What a closed date poll gives to research when its maker asked and every
// voter went along (poll-rules.js, researchStatus): each voter's ✕ △ ○ for
// each option, a date or a time on one, each time an option of its own; of
// each option only the weekday and whether the day is a public holiday; and
// the slack the poll was counted with (poll-rules.js, SLACK_EVERY), so that
// research can tell the rules apart. No name, title, note, date, time,
// group ID or PIN, and no order of the voters: the rows are sorted, so that
// nobody can tell from the record who voted first. The API builds it for a
// poll it keeps, and the maker's phone for a poll in links; the API checks
// it with the same rules before it keeps it. fair-pick/README.md says more.

import { LIMITS, gradesFit } from './poll-rules.js';
import { weekdayOf } from './calendar.js';

// Version 2 says the slack; a record kept as version 1, from before, has
// none, and every poll it came from was counted with none.
export const RESEARCH_VERSION = 2;

// The fields a record has, and the form of the random ID and key a phone
// sends it under: the key, kept as a hash, lets that phone change or
// take back what it sent.
const FIELDS = ['v', 'weekdays', 'holidays', 'answers', 'slackEvery'];
const TOKEN = /^[A-Za-z0-9_-]{16,64}$/;

// The record of a closed date poll: `options` its dates in order,
// `ballots` the ballots that count, each with its grades, `slackEvery`
// the poll's, 0 in the record for one made with none, and `holidays`
// the public holidays as { date: name }, or null when the page could not
// load them, which leaves `holidays` out of the record as null too.
export function donationOf({ options, ballots, slackEvery }, holidays) {
  const answers = ballots.map((ballot) => ballot.grades.join('')).sort().map((row) => [...row].map(Number));
  return {
    v: RESEARCH_VERSION,
    weekdays: options.map(({ date }) => weekdayOf(date)),
    holidays: holidays ? options.map(({ date }) => (holidays[date] ? 1 : 0)) : null,
    answers,
    slackEvery: Number.isInteger(slackEvery) && slackEvery > 0 ? slackEvery : 0,
  };
}

// What is wrong with a record as it arrives, or null.
export function donationProblem(record) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return 'not a record';
  if (Object.keys(record).some((field) => !FIELDS.includes(field))) return 'unknown field';
  if (record.v !== RESEARCH_VERSION) return 'version';
  const { slackEvery } = record;
  if (!Number.isInteger(slackEvery) || slackEvery < 0 || slackEvery > LIMITS.ballots) return 'slack';
  const { weekdays, holidays, answers } = record;
  if (!Array.isArray(weekdays) || weekdays.length < LIMITS.minOptions || weekdays.length > LIMITS.options.date) {
    return 'dates';
  }
  if (!weekdays.every((day) => Number.isInteger(day) && day >= 0 && day <= 6)) return 'weekdays';
  if (holidays !== null && !(Array.isArray(holidays) && holidays.length === weekdays.length
    && holidays.every((flag) => flag === 0 || flag === 1))) return 'holidays';
  if (!Array.isArray(answers) || answers.length < 2 || answers.length > LIMITS.ballots) return 'voters';
  if (!answers.every((row) => gradesFit('date', weekdays.length, row))) return 'answers';
  return null;
}

// Whether `text` is an ID or key a record may be sent under.
export function isToken(text) {
  return typeof text === 'string' && TOKEN.test(text);
}
