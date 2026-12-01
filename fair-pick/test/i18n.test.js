import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STATIC, detectLang, koreanSigns, messageOf, setLang } from '../site/i18n.js';

// A browser as the page sees it: its languages, the time zone and the
// locale its machine formats with.
function browser({ languages = ['en-US'], zone = 'America/New_York', locale = 'en-US', systemLanguage } = {}) {
  const format = () => ({ resolvedOptions: () => ({ timeZone: zone, locale }) });
  function Format() {
    return format();
  }
  return {
    nav: { languages, language: languages[0], systemLanguage },
    intl: { DateTimeFormat: Format, NumberFormat: Format, Collator: Format },
  };
}

test('any one sign of Korean gives Korean, and none English', () => {
  assert.deepEqual(koreanSigns(browser()), []);
  assert.equal(detectLang(browser()), 'en');
  assert.deepEqual(koreanSigns(browser({ zone: 'Asia/Seoul' })), ['zone']);
  assert.deepEqual(koreanSigns(browser({ languages: ['en-GB', 'ko'] })), ['browser']);
  assert.deepEqual(koreanSigns(browser({ locale: 'ko-KR' })), ['system']);
  assert.deepEqual(koreanSigns(browser({ systemLanguage: 'ko' })), ['system']);
  for (const env of [browser({ zone: 'Asia/Seoul' }), browser({ languages: ['ko-KR'] }), browser({ locale: 'ko' })]) {
    assert.equal(detectLang(env), 'ko');
  }
  // Japan shares Korea's hours but is not Korea, and Kosraean is not Korean.
  assert.equal(detectLang(browser({ zone: 'Asia/Tokyo', languages: ['kos'] })), 'en');
  // A browser that tells nothing gets English.
  assert.equal(detectLang({ nav: undefined, intl: {} }), 'en');
});

test('what the API and the links say comes out in English, whole or with its number', () => {
  setLang('en');
  assert.equal(messageOf('마감된 투표예요.'), 'This poll is closed.');
  assert.match(messageOf('그룹 ID나 PIN이 맞지 않아요. 3번 더 틀리면 잠시 잠겨요.'), /3 more wrong tries/);
  assert.match(messageOf('그룹 ID나 PIN이 맞지 않아요. 1번 더 틀리면 잠시 잠겨요.'), /One more wrong try/);
  assert.match(messageOf('PIN을 여러 번 틀려서 잠겼어요. 10분 뒤에 다시 해 주세요.'), /in 10 minutes/);
  assert.equal(messageOf('Enter a title.'), 'Enter a title.');
  assert.match(messageOf('알 수 없는 문구'), /Something went wrong/);
  setLang('ko');
  assert.equal(messageOf('마감된 투표예요.'), '마감된 투표예요.');
});

test('the page’s own text has English with no Korean left in it', () => {
  for (const [key, text] of Object.entries(STATIC)) assert.doesNotMatch(text, /[가-힣]/, key);
});
