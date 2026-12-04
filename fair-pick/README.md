# Group Vote

**Open the page: <https://bojun-seo.github.io/webpages/fair-pick/>**

A page for a group that has to settle on one thing together, a date or a place for a team
dinner (회식), a menu, anything: its maker sets up a poll under a group ID and a PIN of their
choosing, the others get in with both and vote under their own names, each date ○, △ or ✕ and
every other option in order, and the page picks the option the group goes with by a rule from
social choice theory, the part of
economics that studies how a group should choose. Dates are picked on a Korean calendar, with
Sundays and public holidays in red and Saturdays in blue; the holidays are those in
[`common/site/holidays.json`](../common/README.md#update-the-holidays).

GitHub Pages serves the page, and a small API of its own, a Cloudflare Worker with a Durable Object
for each poll ([`api/`](api/)), keeps the polls, so the group ID and the PIN open a poll from any
phone. Without the API the page needs nothing else: each poll travels in its links, sealed with
the group ID and the PIN, and the votes add up as the links go round a group chat. The same Worker
also keeps what every date poll gives to research once it closes, its maker and voters told
before: the answers without names ([research donations](#research-donations)). It builds that
record itself from the ballots it keeps, so that only a poll that really closed gives one, and
while the polls stay in links it keeps what their makers' devices send. What the page and the API
both use, the voting rule, what a poll may hold, what it gives to research and the calendar, is in
[`common/`](../common/).

The page speaks Korean and English. It speaks Korean to a visitor with any one sign of Korean
about them: a time zone of Asia/Seoul, a browser asking for Korean in any of its languages, or a
machine that formats in a Korean locale; and English to everyone else. 한국어 or English at the
top right switches it, and the device keeps that choice whatever the signs say. Times stay in
Korea's time, marked KST in English, and the public holidays are named in English too. What the
API answers stays Korean; the page puts what it says into English
([`site/i18n.js`](site/i18n.js)), and the shared checks in
[`common/site/poll-rules.js`](../common/site/poll-rules.js) speak either. What a maker types, a
title, an option or a time, shows as it was typed.

## Contents

- [What it does](#what-it-does)
- [How the group's choice is made](#how-the-groups-choice-is-made)
- [Where the polls live](#where-the-polls-live)
- [Who can see and change what](#who-can-see-and-change-what)
- [Research donations](#research-donations)
- [Set up the API](#set-up-the-api)
- [Publish on GitHub Pages](#publish-on-github-pages)
- [Run and test locally](#run-and-test-locally)
- [Known limitations](#known-limitations)

## What it does

The page has three views, one address each: home (`fair-pick/`), a new poll (`?new`) and a poll
(`?g=<group ID>`). What follows holds wherever the polls live; [where they
live](#where-the-polls-live) changes how a poll gets from one phone to another.

1. **Making a poll.** The maker picks what is decided, dates or options they write down (장소·메뉴
   등), gives it a title and, if they like, a note and a deadline in Korean time. Dates are picked
   on a month calendar that starts on Sunday, from this month to twelve ahead, a tap for each
   date; tapping a weekday's name picks every date on it still ahead in that month, or takes them
   all out again. Public holidays are named in the calendar and under it. Two to 31 dates, or two
   to 20 options.

   The dates may be split into times, each date and time then an option of its own: 12월 5일
   11시, 12시 and 13시, or 아침, 점심 and 저녁, or 오전 and 오후. 시간대 gives every date the
   same times at once, from 오전·오후, 아침·점심·저녁, a grid of hours from 8시 to 22시, or names
   typed in (19:30, 브런치) of up to twelve characters. They come off every date at once as they
   went on: a time's × takes it off every date, 모두 빼기 takes all of them off, and 날짜만 takes
   off the times dates have of their own as well. Below it each
   date lists its times, each to leave out of that date alone or take back, and + 이날만 adds one
   that date alone has. A date whose times are all left out is a whole day. Times that all name an
   hour or a part of the day go in the order of the day; others keep the order they came in. A
   poll holds at most 62 options, a month of mornings and afternoons, and the form counts them.

   A date poll's maker may tick 몇 명 못 와도 괜찮아요 (7명에 1명까지), OK if a few can't come (1 in 7), which
   the form leaves unticked and says when to tick: for a group of seven voters or more, where one
   or two ✕ should not put out a date many like, and best where the dates differ in who can come,
   weekdays and weekends together; left alone for a small group that knows each other, or when one
   more there matters most. [How the group's choice is made](#how-the-groups-choice-is-made) says
   what it does.

   Then the maker chooses the group ID and a PIN of four to eight digits; 무작위
   makes one, and the guessable ones, one digit over and over or digits counting up or down
   (0000, 1234, 9876), are turned down.
2. **Getting in.** It takes the group ID and the PIN. The browser remembers a poll it has been in,
   so the page opens straight to it after that and lists it on the home page; 이 기기에서 이 투표 잊기
   forgets it.
3. **Voting, by name.** A voter gives their name and answers every date 좋아요 ○ (would like it),
   되긴 해요 △ (can come, would rather not) or 못 가요 ✕ (cannot come); 안 고른 날 모두 fills the
   rest with one answer, and the ballot shows the voter's mileage, below, as they go. Other options
   they put in order, tapping them best first; the one left goes last by itself, a tap on one in
   the order takes it out again, and 처음부터 다시 고르기 starts over. The browser keeps the key of
   each ballot cast from it and what it was cast with, so the voter can change or take back their
   ballot until the poll closes; a second ballot under a name already taken is turned down. One
   phone can vote for several people with 다른 사람으로 새로 투표.
4. **Results, once the poll closes.** Until then everyone sees who voted but not how, the maker
   too, so that nobody votes by what the others did. Then the option decided on shows first, with
   why the rule picked it, and the others after it in the poll's order, with no places: each with
   who answered what or put it where; for a date its score and each voter's mileage, and on a
   calendar; for an option its head-to-head record, its Borda points and the circle, when
   majorities go round in one. Beside them, what other well-known rules would pick from the same
   ballots.
5. **Closing.** The poll closes at its deadline, or when someone closes it: on the API anyone with
   the group ID and PIN may, with 지금 마감하기 below the results, so that a poll decides even when
   its maker has lost the admin code; in links only its maker. The decision shows at the top; for a
   date, with the names of those who said they cannot come that day. When options are level at the
   top, a roulette of them is spun there first, again by anyone on the API and by the maker in
   links. The maker's menu also closes the poll, reopens it, takes out any ballot, and deletes the
   poll. It opens on the device that made the poll; another needs the admin code it shows.
6. **Sharing.** 함께할 사람 부르기 copies the link, or an invitation with the link, the group ID and,
   where the device knows it, the PIN, or hands it to the phone's share sheet.
7. **Research.** Where the page has somewhere to send them, every date poll's answers go to
   research once it closes. The form tells the maker so, and every voter reads it above their
   answers, with that whoever does not want it need not vote; once the poll closes, the API keeps
   the answers without names, or in links the maker's device sends them, and the maker's device
   says what went, or why nothing did. The page's foot says it too,
   on home and on date polls; a place poll, which gives nothing, and the form while it makes one
   leave it out. [Research donations](#research-donations) says what goes and who sees it.

## How the group's choice is made

Picking one option everyone shares is a question of social choice (Arrow, Sen) rather than of
matching (Gale, Shapley and Roth), which pairs people with different things. Arrow's theorem
says no rule satisfies every fairness property at once, so the page fixes its rule before anyone
votes, says it on the page, and shows beside the result what other rules would have picked. A
date and a place are asked differently, since a date is first a question of who can come and a
place only of who likes what. `common/site/social-choice.js` picks one option, the first, and
ranks no others: a group that settles on one thing has no use for a second or third place.

### Dates: ○, △ or ✕, and mileage

1. **Fewest ✕, with slack in a big group when its maker asks.** Only the dates the fewest cannot
   come to stay in the running, every voter counting one: a dinner is first for everyone who can
   be there. A poll made with 몇 명 못 와도 괜찮아요 ticked keeps as well, for every seven voters,
   the dates one more cannot come to, one more with 7 to 13 and two with 14 to 20, so that in a
   big group no single ✕ puts a date out of the running; the date picked then leaves out at most
   a seventh of the group more than it had to.
2. **The highest preference score.** Of those, the date whose ○ weigh the most: the sum of the
   mileage of the voters who gave it ○. Every voter starts with a mileage of 100%; each ✕ they give
   takes 1/n off it and each △ half that, n being the number of dates, and what is left weighs
   each of their ○. A ✕ counts in full in step 1, where everyone counts as one; mileage weighs only
   what comes next, which of the remaining dates the group would rather have, so a voter who leaves
   many dates open says more with each ○, and a date they give △ loses more, than one who shuts
   many. The rule cannot tell a voter who really has few free days from one who only says so, so
   the two steps are to be read together. Giving △ to every date but a favourite, to push it,
   spends a third to a half of the mileage that would have pushed it: 37% with four dates, nearing
   a half as they grow.
3. **Fewer ✕ on a level score.** Of dates level on score, the one fewer cannot come to. Only the
   slack keeps dates more cannot come to, so without it, or below seven voters, this decides
   nothing. With it, a date one voter cannot come to and another they can, everyone else
   answering both alike, are level on score, and this keeps the one they can come to.
4. **Absent, by name.** When the date picked is one someone gave ✕, the decision names them under
   it. A ✕ cast only to steer the date away is a claim made in front of the group: if that day is
   picked anyway, its maker is listed as absent, and everyone sees if they come after all.

Each date gets one score, so the order never goes round in a circle.

Why one for every seven voters: a ✕ given to a date one could come to, to put it out, pays when
the slack is small, and keeping back a true ✕, to keep a date in, pays when it is large. One for
every seven voters lies between the two, worked out from a formula for any number of voters and
checked by simulation, once the dates differ in who can come; where they differ little, a little
less slack would do. It is not forced on every poll, since it costs who can come, and a group
whose members know each other can take every ✕ at its word.

A poll keeps the rule it was made with, which the API, the links and the page all count by. One
made with slack carries it as `slackEvery`, 7 voters; one made while every date poll had slack for
each ten voters, before its maker could choose, carries 10; one made without has none and keeps
the fewest ✕ alone, so that no poll comes out another way once the rule changes.

A poll whose dates are split into times asks and decides the same way, each date and time one
option: n counts them all, so 12월 5일 점심 and 12월 5일 저녁 are two, and the page speaks of times
(시간) where it would speak of days. The results calendar shows each date by its best time, the one
the fewest cannot come to, and names how many can come to each time in the date's title.

### Places and other options: an order

A voter puts every option in order. Each ballot hands out the same points, n - 1 for the first down
to 0 for the last, so no ballot weighs more than another and nobody can rule an option out alone.

1. **The Condorcet winner.** The option that beats every other head to head, more voters putting it
   above, is picked: what a majority prefers to anything else.
2. **The Condorcet paradox, settled by Borda.** Majorities can go round in a circle, as in
   rock-paper-scissors: A beats B, B beats C and C beats A, and no option beats every other. The
   rule then takes the options caught in the circle, the top cycle (Smith set), and of them the one
   with the most Borda points, a point from each voter for every other option of the poll they put
   below it. Borda adds every head-to-head contest up at once, so what goes round in the
   circle cancels out (Saari), and a Condorcet winner else Borda's is Black's method (1958). Options
   that draw head to head are settled the same way.

### Either way

When the rule leaves several options level, as in a perfectly even circle of three voters each
preferring a different option, the decision puts them on a roulette, which anyone with the group
ID and PIN spins on the API, and the maker in links. 시작 sets the wheel going; 멈춤 asks the API,
or in links the maker's phone, to draw one of them at random, and the wheel slows from the speed it
has as a wheel on its axle does: drag, which grows with the speed, takes most of it within the first
seconds, and the axle's steady friction then stops it, so that it creeps past the last pegs, the
slice under the pointer lit, and comes to rest no sooner than eight seconds after 멈춤. How far the
drag outweighs the friction is picked within a natural range, and both are then set so that the
wheel rests on the option drawn. The moment 멈춤 is pressed decides nothing, so nobody can aim. One
option is drawn for each set of options level at the top: spinning again, or reopening the poll
and closing it on the same tie, keeps it. Anyone can then watch the wheel land on it again with 다시
보기; with reduced motion asked for, the wheel turns straight to it.

Until the poll closes the page shows who voted but not how, the maker included: whoever could see
the others' ballots could work out the one false ✕ or the one option put last that tips the result.
The API sends no ballot's answers before the close. In links every ballot travels in the link all
along, so that any phone can close the poll, and a member set on it could unseal a link and look.

The tests check, on random ballots, that an option every voter puts below another is never
picked, that a Condorcet winner always is, and that a date answered worse than another by one voter
and better by none never is, with the slack or without. Beside the result the page shows, for
dates, the rule without mileage (every ○ one vote, the same dates in the running), the most ○
whoever cannot come, and the largest sum (utilitarian; ○ 2, △ 1); for options, the most first
places (plurality), Borda alone, the most head-to-head wins (Copeland) and the best lowest place
(Rawls's leximin).

## Where the polls live

### In links, with no server

Until the repository variable `FAIR_PICK_API` names an API, the page keeps its polls in links
(`site/link.js`).

1. **Sealing.** A link carries the poll and every ballot the phone has seen, as JSON, compressed and
   encrypted with AES-GCM under a key drawn from the group ID and the PIN by PBKDF2-SHA256, 600,000
   rounds salted with the poll's own random ID. All of it goes after the link's `#`, which a browser
   never sends to the site, so neither GitHub nor anyone else in between sees it, and without both
   the group ID and the PIN the link reads as noise.
2. **Going round.** The maker posts the invitation, the link with the group ID and PIN, in the group
   chat. Whoever opens it enters the group ID and the PIN, votes, and is handed a new link that
   carries their vote as well, to post in the chat in turn, the way a list is passed on in a
   KakaoTalk 이어쓰기. Every change brings up a box asking for its link to go to the chat.
3. **Adding up.** Opening any of the links, or pasting them into 받은 링크 합치기, adds what they carry
   to what the phone keeps. Ballots merge by their own ID, the later change winning, and a ballot
   taken out stays out, so neither the order the links are opened in nor opening one twice changes
   anything; two people who voted from the same older link both count once someone opens both
   their links. The results say they count the ballots this phone has.
4. **Closing.** The maker's phone draws the admin code when the poll is made and puts only its
   SHA-256 in the poll, which tells the maker's phones from the others. A deadline closes the poll
   on every phone by itself. When options are level at the top, the maker's phone spins the
   roulette and keeps what it drew in the poll, which the next link carries like a ballot; if two
   of the maker's phones draw before either sees the other's, the first draw stands on every
   phone.

A link for thirty voters on a whole month of dates stays under 4,000 characters, which the tests
check; a usual poll's is a few hundred. A link from before places were put in order, which graded
them from 안 돼요 to 최고, opens with each ballot's grades turned into an order, places graded alike
in an order drawn from the ballot's ID, the same on every phone; its dates keep their ○, △ and ✕.

### On the API

Once `FAIR_PICK_API` names the Worker in [`api/`](api/), [set up below](#set-up-the-api), the page
keeps its polls there instead, as it is published now. The link to a poll is then its address,
`?g=<group ID>`, and anyone with the group ID and PIN sees the same poll at once from any phone,
with no links to pass on.

A site that gets the API while polls are going round in links leaves those polls there, so they
carry on as before. A link from before opens in links, and so does a poll a phone keeps in links,
from 이 기기에서 들어간 투표 or its group ID and PIN on the home page; each of their pages loads on
its own, and home and every new poll go to the API. A phone does not make a poll on the API under
a group ID it keeps in links, whose pages would open the poll in links.

## Who can see and change what

In links:

- **Whoever has a link, the group ID and the PIN** sees the poll and who voted, how once it closes,
  and can vote. With no server, nothing limits how often a PIN is guessed: each guess takes a
  PBKDF2 derivation, under a second on a phone but far less on a graphics card, where an
  eight-digit PIN falls in hours to whoever has both the link and the group ID. So the links stay
  in the group chat, the group ID is best hard to guess, and the page recommends eight digits.
- **A voter** changes or takes back their own ballots from the phone that cast them, and **the
  maker** closes, reopens, spins the roulette and takes out any ballot with the admin code.
- **Nothing stops a member who has the group ID and the PIN** from writing a link of their own with
  the ballots or the roulette's draw changed, since no server checks a change. The ballots are named and a change shows
  under its voter's name, so the page suits people who trust each other; the API gives the stronger
  guarantee.
- **No server stores the polls.** Each phone keeps the polls it has opened in its local storage,
  under `fair-pick.links`, until 이 기기에서 이 투표 잊기 forgets one there. All that ever leaves the
  phones is what a closed date poll gives to research, its maker and voters told before, without
  names ([research donations](#research-donations)).

On the API:

- **Anyone** can open the page and make a poll; an address may try to make twenty an hour.
- **Whoever has the group ID and the PIN** sees the poll and every name on it, every ballot once
  it closes, and can vote. The group ID must be one no other poll has. The API keeps the PIN as a salted SHA-256
  hash, so it can check a PIN but not give it back. An address that gets a poll's PIN wrong five times waits ten minutes, and a poll that
  sees fifty wrong PINs within an hour, from anywhere, takes none until the hour is out; the right
  PIN then waits too, since otherwise the guessing would go on. A wrong PIN and a group ID that
  does not exist get the same answer. Four digits are guessed in days at that rate, six in about
  a year, so the page asks for six.
- **A voter** changes or takes back only their own ballots: the API gives a key with each
  ballot, which their browser keeps, and keeps only its hash.
- **Whoever has the group ID and the PIN** also closes the poll and spins its roulette, so that a
  poll decides even when its maker has lost the admin code. The roulette's draw is made on the
  API, once for each tie, whoever spins it.
- **The maker** reopens and deletes the poll and takes out any ballot, with the admin code the API
  gave when the poll was made, also kept as a hash.
- **Nobody** keeps a poll for long: it is deleted 60 days after it last changed, and at once when
  its maker deletes it.

The page talks to the API with `fetch`; the API answers browsers on the page's own site and on
this machine only (`ALLOWED_ORIGINS` in `api/wrangler.toml`).

Either way, the browser keeps for each poll it has been in the PIN, any admin code and the keys of
the ballots cast from it with what they were cast with, in its local storage under
`fair-pick.polls`.

## Research donations

The page is also a source of data for research on how groups pick a date, such as how often a
rule leaves a tie or picks a date with fewer ○ than another. Every date poll made from it gives a
record once it closes, its maker and every voter told before, and nothing that names anyone.

- **What goes.** A record of the closed poll ([`common/site/research.js`](../common/site/research.js)):
  each voter's ✕ △ ○ for each option, the rows sorted so that the order the voters came in is
  lost, and of each option only the weekday and whether the day is a public holiday. Read as a
  table, options a, b, c, … by voters A, B, C, …, `answers[v][o]` is voter v's answer to option o:
  0 for ✕, 1 for △, 2 for ○. The options are in the poll's order, the voters in none. Each time on
  a date is an option of its own, a column apart from the others that day as a whole day is, and
  its name does not go: a poll of 12월 25일 아침, 점심 and 저녁 and 12월 26일 has four columns,
  `weekdays` [5, 5, 5, 6]. `slackEvery` is the slack the poll was counted with, so that research
  tells the rules apart: 7 for a poll whose maker ticked 몇 명 못 와도 괜찮아요, which for every seven
  voters also keeps the dates one more cannot come to, 10 for one made while every date poll had
  slack for each ten voters, and 0 for one counted without. `v` is the record's version, 2
  since records say the slack; a record kept as version 1 came from a poll counted without it. The
  API takes version 2 only: a page from before that sends version 1 tells its maker it could not
  send it, and the page opened anew sends it with 다시 보내기. A closed poll on the API whose
  record was kept as version 1 has it kept again as version 2, under the same ID, the next time
  anyone opens the poll, and in links the maker's device sends it again the next time it opens the
  closed poll. The API adds the month it arrived,
  and where it came from: `server` for a record it built itself, `device` for one a maker's device
  sent. No name, title, note, date, time, group ID, PIN, link or address goes, and only date polls
  give records.
- **Who agrees.** Every date poll the page makes asks the question, and the form tells its maker
  so; a poll made from a page from before, whose maker left it unticked, gives nothing, and it
  cannot be added later. Each voter then reads, above their answers, that the poll's answers go to research and that
  whoever does not want that need not vote in it: voting is going along, and a voter who thinks
  better of it takes their ballot back before the close. The page used to let each voter keep the
  poll out instead, and a ballot that did still keeps it out. Nothing is sent then, when a ballot
  was cast from a page from before the question, or when fewer than two voted. Nobody is told who
  kept it out: each phone shows only whether the poll goes.
- **Who sends it, and when.** On the API, the API itself, so that every record marked `server`
  came from a poll it kept until it closed, ballot by ballot: the moment the poll closes, by hand
  or at its deadline, even when nobody opens it again, its Durable Object builds the record from
  the ballots it holds and keeps it under an ID and key it draws for the poll. Reopening the poll
  takes the record back, since its voters may again take their ballots back, and closing it again
  keeps it anew under the same ID. Nothing a phone sends can stand in for it. In links, which no
  server sees, the maker's device sends the record once the poll has closed, with a random ID and
  key of its own, and again, under the same ID, when a link brings a later ballot; nothing checks
  that such a record came from a poll that closed. A poll made on the API before the API built
  records has its maker's device send them as in links.
- **Taking it back.** The maker's device keeps the record's ID and key, sent with the poll on the
  API, and shows what went (보낸 내용 보기); 보낸 기록 지우기 takes it back for good, so that it is
  neither sent nor built again. Forgetting the poll on that device forgets the key too. Deleting
  the poll leaves its record.
- **Who reads it.** Only whoever holds the Worker's `RESEARCH_TOKEN` secret, with
  `GET /donations` (below); without the secret nobody can. Records are kept until taken back or
  deleted by whoever runs the Worker; they do not expire like polls. The record says nothing of
  the poll it came from, but a poll on the API keeps its record's ID until the poll is deleted,
  so whoever runs the Worker could tell the two belong together until then.
- **Limits.** A device may send at most as many records an hour from one address as it may make
  polls, twenty; the API's own records are not counted.

To read them, five hundred at a time:

```
curl -H "Authorization: Bearer $FAIR_PICK_RESEARCH_TOKEN" https://fair-pick.<subdomain>.workers.dev/donations
curl -H "Authorization: Bearer $FAIR_PICK_RESEARCH_TOKEN" "https://fair-pick.<subdomain>.workers.dev/donations?after=<next>"
```

Each answer is `{ donations: [{ id, month, source, record }], next }`, `next` the ID to go on
after, or null at the end. Research that has to know each record came from a poll that closed
takes only those whose `source` is `server`; a record kept before records said where they came
from reads as `device`.

## Set up the API

The API is optional: the page works without it, in links. The Worker runs on Cloudflare's free
plan, which takes Durable Objects that keep their data in
SQLite: a poll is one object, named by its group ID, so its changes happen one at a time in one
place. [`fair-pick-api.yml`](../.github/workflows/fair-pick-api.yml) deploys it. Once:

1. Make a Cloudflare account and choose its `workers.dev` subdomain (**Workers & Pages**, the
   first time it is opened).
2. Make an API token from the **Edit Cloudflare Workers** template (**My Profile → API Tokens**),
   and find the account ID (**Workers & Pages**, on the right).
3. In this repository, add the secrets **`CLOUDFLARE_API_TOKEN`** and **`CLOUDFLARE_ACCOUNT_ID`**
   (**Settings → Secrets and variables → Actions**).
4. Run **Actions → fair-pick api → Run workflow** on the default branch. Its summary gives the
   Worker's address, `https://fair-pick.<subdomain>.workers.dev`.
5. Add that address as a repository **variable** (the **Variables** tab), then run **Actions →
   pages → Run workflow**: as `FAIR_PICK_RESEARCH_API` to keep the polls in links and send only
   [research donations](#research-donations) there, or as `FAIR_PICK_API` to keep the polls there
   too, where they build their records themselves. Polls already in links keep going there
   ([on the API](#on-the-api)), and send theirs to `FAIR_PICK_RESEARCH_API`, else `FAIR_PICK_API`.
6. To read the records, add a long random repository **secret** `FAIR_PICK_RESEARCH_TOKEN`
   (`openssl rand -hex 32` makes one) and run **Actions → fair-pick api → Run workflow** again;
   each deploy hands it to the Worker as `RESEARCH_TOKEN`.

After that, a push to the default branch that changes `api/` or `common/site/` deploys the Worker
again; a push to another branch runs the tests and bundles it without
deploying. Until the secrets are set the workflow warns and deploys nothing, until
`FAIR_PICK_API` is set the page keeps its polls in links, and until it or
`FAIR_PICK_RESEARCH_API` is set the page offers to send nothing to research.

The Worker's name, `fair-pick`, and the sites allowed to call it are in `api/wrangler.toml`; a
fork serves its page from another site, so it changes `ALLOWED_ORIGINS`. The free plan allows
100,000 Worker requests and 100,000 Durable Object requests a day; each call the page makes is one
of each, and making a poll one more of the second.

## Publish on GitHub Pages

[`pages.yml`](../.github/workflows/pages.yml) runs the tests and opens the page in a browser on
every push that touches `fair-pick/` or `common/`: once as published without an API, two phones
passing a poll in links, once with the API answered by its Worker on memory, and once given the
API while a poll goes round in links. On the default
branch it publishes `site/` to <https://bojun-seo.github.io/webpages/fair-pick/>, writing
`FAIR_PICK_API` and `FAIR_PICK_RESEARCH_API`, else `FAIR_PICK_API`, into `config.js`. The [top-level README](../README.md#publishing) says how the
site is put together.

## Run and test locally

To try the page:

```
cd fair-pick
npm run serve:api          # http://localhost:8000/fair-pick/, polls on an API on memory, as published,
                           # which forgets them when it stops
npm run serve              # the page with no API, polls in links
LINKS=1 npm run serve:api  # polls in links, and records for research on memory
```

To run the Worker in workerd, Cloudflare's runtime, instead: `cd api && npm ci && npm run dev`
(port 8787), and point `site/config.js` at it.

Tests need Node 20 or later and nothing else. They pass polls between phones simulated in memory,
and run the Worker against Durable Objects kept in memory (`api/memory.js`):

```
npm test
```

## Known limitations

- In links, each phone counts the ballots it has received. Until everyone's links have been opened
  the results differ from phone to phone, so the maker opens every link in the chat before closing.
- In links, taking a poll away takes it off one phone only; the links in the chat still open it.
- A phone that keeps a poll in links from before the API opens that poll for its group ID, not one
  on the API under the same ID, until 이 기기에서 이 투표 잊기 forgets it there.

- Options cannot be changed once a poll is made, since ballots already cast answer the old ones;
  the maker makes the poll again.
- The PIN cannot be changed, and nobody can get it back from the API; the maker's device shows
  it. A lost admin code cannot be recovered either.
- Voting by name trusts the name: anyone with the PIN may vote under a name nobody has used yet,
  and the maker takes out a ballot that should not be there.
- Who can come counts everyone the same. A dinner that cannot go ahead without one person is
  better given only the dates that person can make.
- Mileage cannot tell a voter who has few free days from one who only says so; both say less with
  each ○. A false ✕ still counts against a date as a true one does, and is checked only by the
  name under the decision, by the results staying hidden until the close and, when its maker
  ticked it, by the slack: a date stays in the running against one more ✕ for every seven voters.
- Dates have no head-to-head. Places avoid counting first places alone by looking for a Condorcet
  winner, but a date ballot has only ○ △ ✕, so there are no pairwise contests to run, and the
  preference score is a scoring rule: it can pick a date fewer voters gave ○ than another, in 0.9%
  of 54,000 synthetic polls.
- The slack cuts both ways. With it on, a false ✕ pays about half as often, but the date picked may
  leave out one more voter for every seven than the best-attended date, and bullet voting and a
  hidden ✕ pay a little more often. That is why it is off unless its maker ticks it, and is offered
  only to groups of seven or more whose dates differ in who can come.
- A voter can put the strongest rival of their favourite place last to bury it; with the results
  hidden until the close they cannot tell which one that is.
- Borda points, which settle a circle or a draw between places, can shift when options much alike
  are added; a Condorcet winner, where there is one, does not.
- A poll in links that closed before places were put in order and dates weighed by mileage is
  counted again by the rule now when it is opened, and may come out differently; one left level at
  the top waits for its maker to spin the roulette, where it once followed an order drawn when it
  was made.
- A time on a date is only a name. The page puts in the order of the day the times it can read as
  hours or parts of the day (19:30, 7시 반, 오후 2시, 점심), taking an hour from 1 to 7 alone for
  the afternoon, and keeps the others in the order they came; it does not know that 점심 and 12시
  are one time, nor that two times overlap.
- Times cannot be changed once a poll is made, as options cannot.
- On the API, the results refresh when the page comes back into view and with 새로고침, not by
  themselves.
