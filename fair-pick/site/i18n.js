// The language the page speaks: Korean, or English for a visitor with no
// sign of Korean about them. Any one sign is enough for Korean: the time
// zone is Korea's, the browser asks for Korean, or the machine's own locale
// is Korean. A visitor who picks a language with the toggle at the top
// right keeps it on that device, whatever the signs say.
//
// index.html is written in Korean. Each piece of it English replaces says
// which with data-i18n, its key in STATIC below, and an attribute English
// replaces, with data-en-<attribute>. The script picks each sentence it
// writes with L(korean, english).
//
// Nothing here imports ../common/, whose path differs in a browser and in
// Node.

export const LANGS = ['ko', 'en'];

// Where the device keeps the language picked with the toggle.
const KEY = 'fair-pick.lang';

const tried = (read) => {
  try {
    return read();
  } catch {
    return undefined;
  }
};

const korean = (tag) => typeof tag === 'string' && /^ko(?:-|_|$)/i.test(tag);

// The signs of Korean about a visitor: 'zone' when their time zone is
// Korea's, 'browser' when their browser asks for Korean in any of its
// languages, and 'system' when the locale the machine formats with is
// Korean. `env` stands in for the browser's navigator and Intl in tests.
export function koreanSigns({ nav = globalThis.navigator, intl = globalThis.Intl } = {}) {
  const signs = [];
  const zone = tried(() => intl.DateTimeFormat().resolvedOptions().timeZone);
  if (zone === 'Asia/Seoul') signs.push('zone');
  const asked = [...(tried(() => nav.languages) || []), nav?.language, nav?.userLanguage, nav?.browserLanguage];
  if (asked.some(korean)) signs.push('browser');
  const locales = ['DateTimeFormat', 'NumberFormat', 'Collator']
    .map((name) => tried(() => new intl[name]().resolvedOptions().locale));
  if (locales.some(korean) || korean(nav?.systemLanguage)) signs.push('system');
  return signs;
}

// The language a visitor gets before they pick one.
export function detectLang(env) {
  return koreanSigns(env).length > 0 ? 'ko' : 'en';
}

let current = null;

function picked() {
  const value = tried(() => localStorage.getItem(KEY));
  return LANGS.includes(value) ? value : null;
}

// The language the page speaks now.
export function lang() {
  if (!current) current = picked() || detectLang();
  return current;
}

// Speaks `next` from now on, on this device too.
export function setLang(next) {
  if (!LANGS.includes(next)) return;
  current = next;
  tried(() => localStorage.setItem(KEY, next));
}

// The Korean or the English of a sentence, as the page speaks.
export function L(ko, en) {
  return lang() === 'en' ? en : ko;
}

// English for a count: 1 voter, 2 voters.
export function plural(n, one, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

// The public holidays' names in English; a substitute holiday is named
// after the one it stands in for.
const HOLIDAYS_EN = {
  신정: "New Year's Day",
  '설 연휴': 'Seollal',
  삼일절: 'Independence Movement Day',
  노동절: 'Labour Day',
  어린이날: "Children's Day",
  부처님오신날: "Buddha's Birthday",
  현충일: 'Memorial Day',
  제헌절: 'Constitution Day',
  광복절: 'Liberation Day',
  '추석 연휴': 'Chuseok',
  개천절: 'National Foundation Day',
  한글날: 'Hangul Day',
  성탄절: 'Christmas',
};

// A holiday's name as the page speaks.
export function holidayName(name) {
  if (!name || lang() !== 'en') return name;
  const substitute = name.endsWith(' 대체공휴일');
  const base = substitute ? name.slice(0, -' 대체공휴일'.length) : name;
  const english = HOLIDAYS_EN[base] || base;
  return substitute ? `${english} (substitute)` : english;
}

// The short name a holiday goes by in a calendar cell: 설, 추석 대체, or
// Seollal, Chuseok (sub.).
const SHORT_EN = {
  신정: 'New Year',
  '설 연휴': 'Seollal',
  삼일절: 'Mar 1st',
  노동절: 'Labour',
  어린이날: 'Children',
  부처님오신날: 'Buddha',
  현충일: 'Memorial',
  제헌절: 'Constitution',
  광복절: 'Liberation',
  '추석 연휴': 'Chuseok',
  개천절: 'Foundation',
  한글날: 'Hangul',
  성탄절: 'Christmas',
};

export function holidayShort(name) {
  if (lang() !== 'en') return name.replace(' 대체공휴일', ' 대체').replace(' 연휴', '');
  const substitute = name.endsWith(' 대체공휴일');
  const base = substitute ? name.slice(0, -' 대체공휴일'.length) : name;
  return `${SHORT_EN[base] || base}${substitute ? ' (sub.)' : ''}`;
}

// What the API, the links and the API client say when something goes
// wrong, which is Korean, in English: whole messages, and those that
// carry a number.
const MESSAGES_EN = new Map([
  ['그룹 ID나 PIN이 맞지 않아요.', 'The group ID or PIN is wrong.'],
  ['투표가 지워졌거나 PIN이 바뀌었어요. 다시 들어와 주세요.', 'The poll was deleted or its PIN changed. Enter it again.'],
  ['투표를 만든 사람만 할 수 있어요. 관리 코드를 넣어 주세요.', "Only the poll's maker can do that. Enter the admin code."],
  ['마감된 투표예요.', 'This poll is closed.'],
  ['마감한 뒤에 룰렛을 돌릴 수 있어요.', 'The roulette spins once the poll is closed.'],
  ['없는 요청이에요.', 'No such request.'],
  ['이미 쓰고 있는 그룹 ID예요. 다른 ID를 정해 주세요.', 'That group ID is taken. Choose another.'],
  ['고치려던 투표가 지워졌어요. 새로 투표해 주세요.', 'The vote you were changing was taken out. Vote again.'],
  ['이 기기에서 한 투표가 아니라서 고칠 수 없어요.', 'That vote was cast from another device, so it cannot be changed here.'],
  ['같은 이름으로 한 투표가 이미 있어요. 내 투표라면 처음 투표한 기기에서 고치거나, 투표를 만든 사람에게 지워 달라고 하세요.',
    "Someone already voted under that name. If it was you, change it from the device you voted on, or ask the poll's maker to take it out."],
  ['이미 지워진 투표예요.', 'That vote was already taken out.'],
  ['내 투표나, 투표를 만든 사람만 지울 수 있어요.', "Only its voter or the poll's maker can take a vote out."],
  ['여기서 투표를 너무 많이 만들었어요. 한 시간쯤 뒤에 다시 해 주세요.', 'Too many polls were made from here. Try again in about an hour.'],
  ['여기서 연구용 기록을 너무 많이 보냈어요. 한 시간쯤 뒤에 다시 해 주세요.', 'Too many research records were sent from here. Try again in about an hour.'],
  ['보낸 내용이 너무 커요.', 'What was sent is too large.'],
  ['보낸 내용을 읽지 못했어요.', 'What was sent could not be read.'],
  ['읽을 권한이 없어요.', 'Not allowed to read this.'],
  ['서버에 문제가 생겼어요. 잠시 뒤에 다시 해 주세요.', 'Something went wrong on the server. Try again in a moment.'],
  ['서버가 알 수 없는 답을 했어요. 잠시 뒤에 다시 해 주세요.', 'The server answered in a way the page did not understand. Try again in a moment.'],
  ['서버에 닿지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.', 'Could not reach the server. Check the internet connection and try again.'],
  ['연구용 기록을 읽지 못했어요.', 'The research record could not be read.'],
  ['같은 이름의 연구용 기록이 이미 있어요.', 'A research record of that name is already kept.'],
  ['지운 연구용 기록이에요.', 'That research record was taken back.'],
  ['이미 지워진 연구용 기록이에요.', 'That research record was already taken back.'],
  ['이 기기에서 보낸 기록이 아니라서 지울 수 없어요.', 'That record was sent from another device, so it cannot be taken back here.'],
  ['관리 코드가 맞지 않아요.', 'The admin code is wrong.'],
  ['이 기기에 없는 투표예요. 단톡방에서 받은 투표 링크를 다시 열어 주세요.', "This device does not have this poll. Open the poll's link from the group chat again."],
  ['이 기기에는 이 투표가 없어요. 단톡방에서 받은 투표 링크를 열어 주세요.', "This device does not have this poll. Open the poll's link from the group chat."],
  ['이 기기에 같은 그룹 ID로 만든 투표가 있어요. 다른 ID를 정해 주세요.', 'This device has a poll made under that group ID. Choose another ID.'],
  ['이 기기에 같은 그룹 ID의 다른 투표가 있어요. 그 투표를 이 기기에서 잊은 뒤 다시 열어 주세요.',
    'This device has another poll under that group ID. Forget that one on this device, then open this one again.'],
  ['투표 링크가 아니에요. 받은 링크를 그대로 열어 주세요.', 'That is not a poll link. Open the link as you received it.'],
]);

const PATTERNS_EN = [
  [/^그룹 ID나 PIN이 맞지 않아요\. (\d+)번 더 틀리면 잠시 잠겨요\.$/,
    ([, n]) => `The group ID or PIN is wrong. ${n === '1' ? 'One more wrong try locks' : `${n} more wrong tries lock`} it for a while.`],
  [/^PIN을 여러 번 틀려서 잠겼어요\. (\d+)분 뒤에 다시 해 주세요\.$/,
    ([, n]) => `Too many wrong PINs. Try again in ${plural(Number(n), 'minute')}.`],
  [/^한 투표에는 (\d+)명까지 참여할 수 있어요\.$/, ([, n]) => `A poll takes at most ${n} voters.`],
];

// What went wrong, as the page speaks: a Korean message in English when it
// speaks English, a message already in English as it is.
export function messageOf(message) {
  if (lang() !== 'en' || !message || !/[가-힣]/.test(message)) return message;
  if (MESSAGES_EN.has(message)) return MESSAGES_EN.get(message);
  for (const [pattern, say] of PATTERNS_EN) {
    const found = pattern.exec(message);
    if (found) return say(found);
  }
  return 'Something went wrong. Check what you entered and try again.';
}

// The page's own text in English, by its data-i18n key.
export const STATIC = {
  'app-name': 'Group Vote',
  lede: 'Get in with a group ID and a PIN and vote <strong>under your own name</strong>, and the page picks the one option everyone can go with, by a rule from social choice theory in economics.',
  'enter-title': 'Enter a poll',
  'group-id': 'Group ID',
  enter: 'Enter',
  'new-title': 'Make a new poll',
  'new-text': 'Put in candidate dates, or places, menus or anything, choose a group ID and a PIN, and tell the people you are deciding with.',
  'recent-title': 'Polls entered on this device',
  'method-title': 'How is the one picked?',
  'method-lede': 'Dates and other options are asked differently. The rules are fixed before anyone votes, and who picked what, and the result, show <b>after the close</b>, so that nobody votes by working out the others’ votes.',
  'method-dates': 'Dates: ○ Yes · △ If need be · ✕ No',
  'method-date-1': '<strong>Only the dates the fewest cannot come to stay.</strong> A dinner is first for everyone who can be there, so here everyone counts as one. When the poll’s maker says it is OK if a few can’t come, dates with one more absent for every 7 voters stay too, so that in a big group no single ✕ knocks a date out.',
  'method-date-2': '<strong>Of those, the date with the highest preference score.</strong> A date’s preference score adds up the <b>mileage</b> of everyone who gave it ○. Everyone’s mileage starts at 100%; each ✕ takes 1/n off it (n being the number of options, every time on a date counted) and each △ half that, and what is left weighs each of their ○. The ○ of someone who leaves many dates open weighs more, and a date they give △ loses more. A ✕ counts in full in step 1, where everyone counts as one. Mileage weighs only what comes next, which of the remaining dates you would rather have, so someone who left few dates open has a smaller voice in that choice. The rule cannot tell being truly busy from simply not liking a date, so read the two steps together. Of dates level on score, the one fewer cannot come to.',
  'method-date-3': '<strong>Whoever gave ✕ to the date picked is named as absent.</strong>',
  'method-slots': 'Split the dates into times, such as 11:00 and 12:00, lunch and dinner, or morning and afternoon, and each date and time becomes an option of its own, picked by the same rule.',
  'method-choices': 'Places, menus and the like: ranked from best',
  'method-choice-1': '<strong>Everyone ranks every option.</strong> With n options, everyone hands out n−1 points down to 0, once each, so every ballot weighs the same and nobody can block an option alone. The principle differs from dates because a place has no “cannot come”: for dates that constraint is counted first, in step 1, with everyone as one, and only step 2 weighs by how much you left open.',
  'method-choice-2': '<strong>The option that wins every head-to-head (the Condorcet winner).</strong> Of two options, the one more voters put higher wins. An option that beats every other is what a majority wants over anything else.',
  'method-choice-3': '<strong>In the Condorcet paradox, the Borda score.</strong> As in rock-paper-scissors, when A beats B, B beats C and C beats A, nothing beats everything. Then, of the options caught in the circle, the one with the highest Borda score (a point from each voter for every option they put below it) is picked. The Borda score adds every head-to-head up at once, so what goes round in a circle cancels out. Taking the Condorcet winner, and else the Borda pick, is the method of the economist Duncan Black.',
  'method-tie': 'Either way, when first place stays level to the end, after the close <span data-only="server">anyone with the group ID and PIN</span><span data-only="links">the poll’s maker</span> spins a roulette of the options level at the top to draw one. A draw stays the same when the poll is closed again. Only first place is picked; the other options are not ranked.',
  'method-theory': 'How a group should pick one thing is the question of social choice theory in economics. As Arrow’s impossibility theorem shows, no voting rule is perfect in every way, so this page fixes its rule before the vote and also shows, under the result, what other well-known rules would pick.',
  'req-note': '<span class="req">*</span> marks what you must fill in.',
  'kind-legend': 'What is being decided?',
  'kind-date': 'Dates',
  'kind-choice': 'Places, menus, …',
  'title-legend': 'Title and note',
  'title-label': 'Title<span class="req" aria-hidden="true"> *</span>',
  'note-label': 'Note (optional)',
  'dates-legend': 'Candidate dates<span class="req" aria-hidden="true"> *</span><span class="sr-only"> (required)</span>',
  'dates-help': 'Tap a date to pick it, and again to take it out. Tap a weekday’s name to pick every such day of the month at once. Red days are Sundays and public holidays, blue days Saturdays.',
  'slots-legend': 'Times (optional)',
  'slots-help': 'Split the dates into times, and each time on each date becomes an option of its own. What you pick here goes on every date at once, and a time’s × or Remove all takes it off every date at once. Below, each date can leave a time out or add one of its own.',
  add: 'Add',
  'choices-legend': 'Options<span class="req" aria-hidden="true"> *</span><span class="sr-only"> (required)</span>',
  'add-choice': '+ Add an option',
  'slack-label': 'OK if a few can’t come (1 in 7)',
  'slack-help': 'Off, only the dates the fewest cannot come to stay. On, dates with one more absent for every 7 voters stay too, and the preference score picks among them (one more with 7 to 13 voters, two with 14 to 20).',
  'slack-on': '<b>Turn it on</b> for a big group of 7 voters or more, when one or two ✕ should not knock out a date many people like. It suits dates that differ in who can come, such as weekdays and weekends together.',
  'slack-off': '<b>Leave it off</b> for a small group that knows each other well, or when one more person there matters most. With it on, the date picked may have up to one more absent for every 7 voters than the best-attended date.',
  'deadline-legend': 'Deadline (optional)',
  'deadline-label': 'Take votes until (Korea time)',
  'deadline-help': 'Once the deadline passes, no more votes are taken and the result is settled. Leave it empty and <span data-only="server">anyone with the group ID and PIN can close the poll.</span><span data-only="links">its maker closes it.</span>',
  'research-legend': 'Used for research',
  'research-help': 'Once a date poll closes, its answers go to research on group voting rules without names: each option’s ○ △ ✕, the day’s weekday and whether it is a public holiday, and the “OK if a few can’t come” setting, and no name, title, note, date, time, group ID or PIN. The server also keeps the month a record arrived. Voters are told before they vote, and that they need not vote if they do not want this. You can take it back from this device after it goes.',
  'id-legend': 'Group ID and PIN',
  'id-label': 'Group ID<span class="req" aria-hidden="true"> *</span>',
  'id-help': '4 to 30 lowercase letters, digits, Hangul, - and _. <span data-only="server">An ID another poll uses cannot be taken.</span> <span data-only="links">Whoever opens the link needs this ID and the PIN to get in. The harder it is to guess, the safer.</span>',
  'pin-label': 'PIN (4 to 8 digits)<span class="req" aria-hidden="true"> *</span>',
  'random-pin': 'Random',
  'pin-help': 'Only people who know the ID and the PIN can get in. Six digits or more are best, and easy ones like 1234 or 0000 are turned down. <span data-only="server">A device that gets the PIN wrong five times waits 10 minutes.</span> <span data-only="links">With no server to count wrong PINs, eight digits are best.</span>',
  'create-submit': 'Make the poll',
  'gate-help': 'Only people who know the group ID and PIN can see this poll.',
  share: 'Share',
  'share-summary': 'Invite people',
  'share-server': 'Tell them this link, the group ID and the PIN. The link fills in the group ID.',
  'share-links': 'Post this link, the group ID and the PIN in the group chat. The link holds every vote this device has, locked with the group ID and PIN.',
  link: 'Link',
  'copy-invite': 'Copy the invitation',
  'copy-link': 'Copy the link only',
  'vote-title': 'My vote',
  'name-label': 'Name (votes are named, so everyone sees it)',
  'research-note': 'Once this poll closes, its answers (○ △ ✕) go to research on group voting rules, without names, title or dates. If you do not want that, you need not vote in it. If you voted already, take your vote back before the close and it does not go.',
  'vote-other': 'Vote again as someone else',
  'vote-remove': 'Take back my vote',
  'results-title': 'Results',
  refresh: 'Refresh',
  'close-help': 'Once everyone has voted, close the poll. Anyone with the group ID and PIN can close it; once it is closed, no more votes are taken and the result is settled. Only its maker can open it again.',
  'close-now': 'Close now',
  'merge-summary': 'Merge links you received',
  'merge-help': 'Opening a link someone posted in the group chat merges its votes into this device by itself. If you copied links, paste them here, several at once if you like.',
  merge: 'Merge',
  'others-summary': 'Picked by other rules',
  'others-help': 'What other well-known rules would pick from the same votes. To be fair, which rule counts must be fixed before the vote, so this poll goes by the one above.',
  'how-summary': 'How is it picked?',
  'voters-title': 'Voters',
  'admin-summary': 'Maker’s menu',
  leave: 'Forget this poll on this device',
  'foot-server-1': 'Polls are kept on this page’s server at Cloudflare and deleted by themselves 60 days after they last changed. Their maker can delete one at any time.',
  'foot-server-2': 'Votes are named: after the close, everyone with the group ID and PIN sees each name and what it picked, and before it only who voted. The server does not keep the PIN as it is; this device keeps the keys of the polls it entered, their PINs and what you picked, to get back in.',
  'foot-links-1': 'Polls are kept on no server. They are encrypted with the group ID and PIN into the link after #, which browsers never send to the site. This device keeps the polls it received, their keys and PINs.',
  'foot-links-2': 'Votes are named: after the close, everyone with the group ID and PIN sees each name and what it picked, and before it only who voted. But every vote is in the link, so someone with the group ID and PIN could unseal it before the close. With no server to count wrong PINs, keep links out of public places, and use a group ID hard to guess and an eight-digit PIN. Someone with the group ID and PIN could also rewrite the votes in a link, so use it in groups that trust each other.',
  'research-foot': 'Date polls say so when they are made and when people vote, and once one closes, <span data-only="server">this page’s server sends, from the poll it keeps,</span><span data-only="links">its maker’s device sends</span> only the answers (○ △ ✕) without names, title or dates, each day’s weekday and whether it is a public holiday, and the “OK if a few can’t come” setting, for research on group voting rules. Whoever does not want that need not vote in that poll, and its maker can take the record back from their device.',
  'foot-holidays': 'Public holidays follow the official calendar of the Korea AeroSpace Administration.',
};

// What index.html had in Korean, kept the first time English replaced it.
const koreanText = new Map();
const koreanAttributes = new Map();
const ATTRIBUTES = ['placeholder', 'aria-label'];

// Puts the page's own text in the language it speaks, in `root`.
export function translateStatic(root = document) {
  const en = lang() === 'en';
  document.documentElement.lang = lang();
  for (const node of root.querySelectorAll('[data-i18n]')) {
    if (!koreanText.has(node)) koreanText.set(node, node.innerHTML);
    const english = STATIC[node.dataset.i18n];
    node.innerHTML = en && english !== undefined ? english : koreanText.get(node);
    // What a copy button goes back to after saying it copied.
    delete node.dataset.label;
  }
  for (const attribute of ATTRIBUTES) {
    for (const node of root.querySelectorAll(`[data-en-${attribute}]`)) {
      const kept = koreanAttributes.get(node) || {};
      if (!(attribute in kept)) kept[attribute] = node.getAttribute(attribute) ?? '';
      koreanAttributes.set(node, kept);
      node.setAttribute(attribute, en ? node.getAttribute(`data-en-${attribute}`) : kept[attribute]);
    }
  }
}
