import test from 'node:test';
import assert from 'node:assert/strict';
import {buildICS, legacyUid, mergeSchedule} from '../dist/schedule-core.mjs';
import {fallbackEvents} from '../dist/schedule-static.mjs';

const one = '/api/events?promotion=one';
const gong = '/api/gonkaku';
const fp = '/api/fightpass';
const row = (promotion, title, date, extra = {}) => ({promotion, title, date, ...extra});
const feed = (path, ...events) => ({path, events});

test('CW 216 keeps its subscribed UID, confirmed broadcast time and event link', () => {
  const base = fallbackEvents.filter(event => event.n === 'CW 216: Newcastle');
  const live = 'https://app.ufcfightpass.com/live/320997';
  const [event, ...extra] = mergeSchedule(base, [feed(fp, row('CAGE WARRIORS',
    'Cage Warriors 216: Newcastle', '2026-12-06', {id:'320997', kstTime:'04:30', officialUrl:live}))]);
  assert.equal(extra.length, 0);
  assert.equal(event.uid, legacyUid(base[0]));
  assert.equal(event.n, 'Cage Warriors 216: Newcastle');
  assert.equal(event.startsAt, '2026-12-05T19:30:00.000Z');
  assert.equal(event.officialUrl, base[0].officialUrl);
  assert.equal(event.watchUrl, live);
});

test('ONE official double billing survives repeated GONG refresh and ICS export', () => {
  const base = fallbackEvents.filter(event => event.n === 'ONE Friday Fights 182');
  const date = '2026-12-11', name = 'ONE Friday Fights 182 & The Inner Circle 42';
  const official = feed(one, row('ONE', name, date, {id:'off182', startsAt:date+'T11:30:00Z', officialUrl:'https://www.onefc.com/events/one-friday-fights-182/'}));
  const reference = feed(gong, row('ONE Championship', 'ONE Lumpinee １８２', date, {id:'gong182', referenceUrl:'https://gonkaku.jp/events/example'}));
  const result = mergeSchedule(base, [official, reference, reference]);
  assert.equal(result.length, 1);
  assert.equal(result[0].n, name);
  assert.equal(result[0].uid, legacyUid(base[0]));
  assert.equal(result[0].referenceUrl, reference.events[0].referenceUrl);
  const ics = buildICS(result, 'https://calendar.mma.gallery').replace(/\r\n /g, '');
  assert.equal(ics.match(/BEGIN:VEVENT/g).length, 1);
  assert.ok(ics.includes('SUMMARY:ONE — '+name));
  assert.ok(ics.includes('DTSTART:20261211T113000Z'));
});

test('same-day ONE series and neighboring edition numbers remain separate', () => {
  const date = '2026-12-11';
  const titles = ['ONE Friday Fights 18', 'ONE Friday Fights 182', 'ONE Fight Night 18', 'ONE SAMURAI 18'];
  assert.equal(mergeSchedule([], [feed(one, ...titles.map(title => row('ONE', title, date)))]).length, titles.length);
});

test('GONG repeated brand or broader promotion matches official event without merging different rounds', () => {
  const date = '2026-12-26';
  const base = ['DEEP OSAKA IMPACT 2026 6th ROUND','DEEP OSAKA IMPACT 2026 7th ROUND','DAYS Presents DEEP JEWELS 55','K-1 REVENGE II']
    .map((n,i) => ({n, p:['DEEP','DEEP','DEEP JEWELS','K-1'][i], date}));
  const reference = feed(gong, row('K-1','K-1 K-1 REVENGE II',date), row('DEEP','DEEP JEWELS 55',date),
    ...base.slice(0,2).map(event => row('DEEP',event.n,date)));
  assert.equal(mergeSchedule(base,[reference,reference]).length, 4);
});

test('generic promotion titles with distinct listings at different venues survive refresh', () => {
  const reference = feed(gong, ...['arena','hall'].map(id =>
    row('KNOCK OUT','KNOCK OUT','2027-03-22',{id, venue:id, referenceUrl:'https://gonkaku.jp/events/'+id})));
  assert.equal(mergeSchedule([], [reference,reference]).length, 2);
});
