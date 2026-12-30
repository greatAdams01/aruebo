/**
 * Which names may stand on the leaderboard, where everybody sees them. A list never catches everything: server/queries.sql has the
 * question that hides a name afterwards.
 *
 * Real names come first. Shittu, Kike, Dick, Titi and Nazir are names in Nigeria, and Niger and canal belong to this game, so a word
 * that is part of one of those is only in WHOLE or not here at all. test/leaderboard.test.js has the names that must pass.
 */

/** Refused anywhere inside a word. A doubled letter has to be doubled in the name as well, or "Niger" would be refused. */
const ANYWHERE = [
  'fuck', 'phuck', 'fvck', 'nigger', 'nigga', 'faggot', 'asshole', 'arsehole', 'bitch', 'bullshit', 'shithead', 'dickhead', 'bigdick', 'cocksucker', 'blowjob',
  'handjob', 'pussy', 'vagina', 'dildo', 'porn', 'pedophil', 'paedophil', 'hitler', 'bokoharam', 'ashawo', 'ashewo', 'akwunakwuna', 'uwarka', 'daniska',
];

/** Refused as a word of its own. */
const WHOLE = [
  'fuk', 'fck', 'fuc', 'ass', 'arse', 'shit', 'shits', 'shitty', 'cunt', 'cunts', 'cock', 'cocks', 'penis', 'prick', 'tits', 'boobs', 'anal', 'cum', 'jizz', 'sex', 'sexy',
  'slut', 'sluts', 'whore', 'whores', 'wank', 'wanker', 'twat', 'bastard', 'rape', 'raper', 'rapist', 'pedo', 'paedo', 'incest', 'nazi', 'nazis', 'kkk', 'fag', 'fags',
  'retard', 'tranny', 'negro', 'chink', 'coon', 'spic', 'gook', 'kaffir', 'asewo', 'olosho', 'oloshi', 'werey', 'oponu', 'nyash', 'yansh', 'blokos', 'kpekus', 'shege',
  'ubanka', 'uwaka', 'nyamiri', 'inyamiri', 'yamiri', 'ofemmanu', 'kys',
];

/** Letters of other alphabets that look like Latin ones, and signs that stand for letters. */
const LOOKS_LIKE = {
  а: 'a', в: 'b', е: 'e', к: 'k', м: 'm', н: 'h', о: 'o', р: 'p', с: 'c', т: 't', у: 'y', х: 'x', і: 'i', ѕ: 's', α: 'a', ε: 'e', ι: 'i', κ: 'k', ν: 'v', ο: 'o', ρ: 'p', υ: 'u',
  ı: 'i', ø: 'o', ł: 'l', '@': 'a', $: 's', '!': 'i', '|': 'i',
};
const DIGITS = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', 9: 'g' };

const fold = name => [...name.normalize('NFKD').toLowerCase()].filter(sign => !/\p{M}/u.test(sign)).map(sign => LOOKS_LIKE[sign] ?? sign).join('');

/** What two names have in common that differ only in capitals, accents, spaces and signs. */
export const nameKey = name => fold(name.normalize('NFKD').replace(/[^\p{L}\p{M}\p{N}]/gu, '')) || name;

/** "fuck" also matches "fuuuck" and "f*ck". */
const spell = word => word.replace(/(.)\1*/g, run => {
  const letter = /[aeiou]/.test(run[0]) ? `[${run[0]}*]` : run[0];
  return `${letter.repeat(run.length)}+`;
});
const anywhere = new RegExp(ANYWHERE.map(spell).join('|')), whole = new RegExp(`^(?:${[...ANYWHERE, ...WHOLE].map(spell).join('|')})$`);

export function isOffensive(name) {
  // Digits are letters only beside letters: "Boma 455" is a number.
  const words = fold(name.replace(/!+(?!\p{L})/gu, ' ')).split(/[^\p{L}\p{N}*]+/u).filter(Boolean).map(word => (/\p{L}/u.test(word) ? word.replace(/\d/g, digit => DIGITS[digit] ?? digit) : word));
  const spelled = words.join(' ').replace(/(?<=^| )(\S) (?=\S(?: |$))/g, '$1').split(' '); // "f u c k"
  return [...words, ...spelled].some(word => whole.test(word) || anywhere.test(word)) || anywhere.test(words.join('')) || whole.test(words.join(''));
}
