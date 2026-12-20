// Generate civilian reference values from the web simulation. Build-time only.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFile(path.join(root, file), 'utf8');
const url = (source) => 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
const configUrl = url(await read('js/game.config.js'));
const portraitUrl = url(await read('js/portrait-manifest.js'));
const profilesUrl = url((await read('js/country-profiles.js'))
  .replace("'./game.config.js'", JSON.stringify(configUrl))
  .replace("'./portrait-manifest.js'", JSON.stringify(portraitUrl)));
const stateUrl = url((await read('js/state.js'))
  .replace("'./game.config.js'", JSON.stringify(configUrl))
  .replace("'./country-profiles.js'", JSON.stringify(profilesUrl)));
const web = await import(stateUrl);
const config = await import(configUrl);
web.setEconomyHooks({
  getCityOwner: () => currentCountry,
  getCityEconomyBonus: () => 12345,
  getDiplomacyIncomeMod: () => 10,
});
let currentCountry;
const rows = ['country\tseed\tstage\tpoints\ttreasury\tstability\tsupport\tbase\tmanpower\tincome\tpointRate\tindustry\toil\tsteel'];
const partyRows = ['country\tseed\tstage\tpoints\tstability\tsupport\tmanpower\truling\tloyalty\tpopularity\tparties'];
for (const [country, seed] of [['FRA', 0], ['RUS', 42], ['JPN', 123], ['BRA', 9876]]) {
  currentCountry = country;
  web.resetCountryStates(seed);
  const s = web.getCountryState(country);
  const record = (stage) => {
    const r = web.getCountryResources(country);
    rows.push([country, seed, stage, s.politicalPoints, s.treasury, s.stability, s.support,
      s.baseIncome, s.manpower, web.getDailyIncome(country), web.getPoliticalPointsPerHour(country),
      r.industry, r.oil, r.steel].join('\t'));
  };
  record('initial');
  s.treasury = 1_000_000_000;
  s.politicalPoints = 10000;
  for (const type of Object.keys(web.BUILDING_TYPES)) {
    if (!web.constructBuilding(country, type, 'test-city').ok) throw Error('build failed');
  }
  record('build');
  if (!web.enactLaw(country, 'economy', config.ECONOMY_LAWS[1].id).ok) throw Error('law failed');
  record('law');
  web.runHourlyCycle(country);
  record('hour');

  web.resetCountryStates(seed);
  const p = web.getCountryState(country);
  p.politicalPoints = 10000;
  const partyRecord = (stage) => {
    const ruler = web.getRuler(country);
    partyRows.push([country, seed, stage, p.politicalPoints, p.stability, p.support, p.manpower,
      p.rulingPartyId, ruler.loyalty, ruler.popularity,
      p.parties.map((party) => `${party.id}=${party.support}`).join('|')].join('\t'));
  };
  partyRecord('initial');
  for (let i = 0; i < 4; i++) {
    if (!web.boostPartyPopularity(country, p.parties[0].id).ok) throw Error('campaign failed');
  }
  partyRecord('boost');
  web.runDailyCycle(country);
  partyRecord('day');
  if (!web.conductRaids(country, p.parties[1].id).ok) throw Error('action failed');
  partyRecord('action');
  web.runDailyCycle(country);
  partyRecord('day2');
  p.parties.forEach((party, i) => { party.support = i === p.parties.length - 1 ? 60 : 40 / (p.parties.length - 1); });
  if (!web.conductReferendum(country).ok) throw Error('referendum failed');
  partyRecord('referendum');
}
await mkdir(path.join(root, 'native/fixtures'), { recursive: true });
await writeFile(path.join(root, 'native/fixtures/civilian.tsv'), rows.join('\n') + '\n');
await writeFile(path.join(root, 'native/fixtures/politics.tsv'), partyRows.join('\n') + '\n');
