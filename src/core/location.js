const { states, regions, cities, foreign } = require('../../data/us-geo.json');

const stateNames = new Map(Object.entries(states).map(([code, name]) => [name.toLowerCase(), code]));
const stateCodes = new Set(Object.keys(states));

function wholeWords(names, flags) {
  const alternatives = [...names].sort((a, b) => b.length - a.length)
    .map(name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`(?<![\\p{L}\\p{N}_])(?:${alternatives.join('|')})(?![\\p{L}\\p{N}_])`, flags);
}

const usLocations = wholeWords([...stateNames.keys(), ...stateCodes, ...Object.keys(cities)], 'giu');
const foreignLocations = wholeWords(foreign, 'iu');
const remoteWord = /\bremote\b/i;
// Ways people say "anywhere in the US". A friend typed "everything" and got almost nothing (2026-11-27).
const US = '(?:the )?(?:us|usa|united states(?: of america)?|america|country)';
const ANYWHERE = new RegExp(`^(?:anywhere|everywhere|everything|all|any|nationwide|national|no preference|doesn'?t matter|open|flexible|all states|all of ${US}|${US}|(?:anywhere|everywhere|everything) in ${US})$`);
// "U.S." -> "us", "U.S.A." -> "usa", spaces collapsed, so the phrases above match however they're typed.
const plain = text => text.toLowerCase().replace(/\b([a-z])\.(?=[a-z]\.?|\s|$)/g, '$1').replace(/\s+/g, ' ').trim();
// No states, no cities, not remote-only: an empty filter means "anywhere", not "nowhere".
const noPlaces = f => !f.remote && !f.include.states.length && !(f.include.cities || []).length;
// ISO 3166 alpha-3 codes of countries Workday tenants list. USA and US territories (PRI, GUM) are not here.
const FOREIGN_ISO = new Set(('CAN MEX GBR IRL DEU FRA NLD BEL LUX CHE AUT ITA ESP PRT POL CZE SVK HUN ROU BGR GRC SWE NOR DNK FIN ISL EST LVA ' +
  'LTU UKR TUR ISR ARE SAU QAT EGY ZAF NGA KEN MAR IND PAK BGD LKA CHN HKG TWN JPN KOR SGP MYS THA VNM PHL IDN AUS NZL BRA ARG CHL COL ' +
  'PER CRI URY DOM PAN GTM SRB HRV SVN').split(' '));

function parseLocation(text = '') {
  const include = { states: [], cities: [] };
  const exclude = { states: [] };
  const filter = { anywhere: !text.trim(), remote: false, include, exclude };
  const unknown = [];

  for (const part of text.trim().split(/[,;/]|\s+(?:and|or)\s+/i)) {
    const original = part.trim();
    if (!original) continue;
    const phrase = plain(original);
    if (ANYWHERE.test(phrase)) { filter.anywhere = true; continue; } // before exclusions: "no preference" is not "not preference"
    const exclusion = /^((?:anywhere|everywhere|everything) but|but not|not|no|except|avoid)(?:\s+|$)/.exec(phrase);
    const place = exclusion ? phrase.slice(exclusion[0].length) : phrase;
    const isRemote = remoteWord.test(phrase);
    if (isRemote) filter.remote = true;
    if (/ but$/.test(exclusion?.[1] || '')) filter.anywhere = true;

    const code = stateNames.get(place) || (stateCodes.has(place.toUpperCase()) && place.toUpperCase());
    const region = Object.hasOwn(regions, place) ? regions[place] : undefined;
    const city = place.replace(/^near\s+/, '');
    if (code || region) {
      (exclusion ? exclude : include).states.push(...(region || [code]));
    } else if (!exclusion && ANYWHERE.test(place)) {
      filter.anywhere = true;
    } else if (!exclusion && Object.hasOwn(cities, city)) {
      include.cities.push({ city: city.replace(/\b\p{L}/gu, letter => letter.toUpperCase()), state: cities[city] });
      include.states.push(cities[city]);
    } else if (exclusion || !isRemote) {
      unknown.push(original);
    }
  }

  include.states = [...new Set(include.states)];
  exclude.states = [...new Set(exclude.states)];
  if (noPlaces(filter)) filter.anywhere = true; // nothing readable: show every US job (with the warning), not almost none
  return { filter, unknown };
}

function jobStates(locationString = '') {
  // Workday prefixes a 3-letter country code: "SGP - Woodlands", "IND - Salem". A known foreign code wins over a
  // US-looking city after it ("Salem" is also in Oregon). Unknown 3-letter prefixes ("NYC - ...") are ignored.
  const iso = locationString.match(/^\s*([A-Z]{3})\s+-\s/);
  if (iso && FOREIGN_ISO.has(iso[1])) return { states: [], remote: remoteWord.test(locationString), foreign: true };
  const found = new Set();
  for (const [match] of locationString.matchAll(usLocations)) {
    const name = match.toLowerCase();
    const code = stateCodes.has(match) ? match : stateNames.get(name) || cities[name];
    if (code) found.add(code);
  }
  const result = { states: [...found], remote: remoteWord.test(locationString) };
  if (!found.size && foreignLocations.test(locationString)) result.foreign = true;
  return result;
}

function locationOk(filter, { states, remote, foreign }) {
  if (foreign) return false;
  if (remote && !states.length) return filter.remote;
  if (!states.length) return true; // unclear location ("Multiple Locations"): show it
  const allowed = states.filter(state => !filter.exclude.states.includes(state)); // excluded states can't count toward a match
  if (!allowed.length) return false;
  return filter.anywhere || noPlaces(filter) || (filter.remote && remote) || allowed.some(state => filter.include.states.includes(state));
}

module.exports = { parseLocation, jobStates, locationOk };
