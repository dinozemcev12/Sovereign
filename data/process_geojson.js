/**
 * Process Natural Earth GeoJSON for year 2000 boundaries
 * Removes countries that didn't exist in 2000
 */
const fs = require('fs');

const geojson = JSON.parse(fs.readFileSync('data/countries_natural_earth.geojson', 'utf8'));

// Countries that didn't exist in 2000 (ISO A3 codes)
const notIn2000 = new Set([
  'SSD', // South Sudan (2011)
  'KOS', // Kosovo (2008 declaration)
  'TLS', // Timor-Leste (2002) - existed as Indonesian province in 2000
  'MNE', // Montenegro (2006) - part of Serbia & Montenegro
  'SRB', // Serbia (2006) - part of Serbia & Montenegro
  'XKX', // Kosovo alternative code
  'ESH', // Western Sahara (disputed)
  'ATA', // Antarctica (not a country)
  'ATF', // French Southern Lands
  'BVT', // Bouvet Island
  'HMD', // Heard Island
  'IOT', // British Indian Ocean Territory
  'SGS', // South Georgia
  'UMI', // US Minor Outlying Islands
  '-99', // Northern Cyprus (not recognized)
]);

// Countries that existed but under different names/arrangements in 2000
// Serbia & Montenegro was one country (SCG) in 2000
// Czechoslovakia split in 1993 (CZE, SVK exist)
// Yugoslavia split in 1990s (BIH, HRV, MKD, SVN, SRB+MNE existed as Yugoslavia remnants)
// Soviet Union split in 1991 (all post-Soviet states exist as independent)

// For 2000: Serbia & Montenegro should be combined as "Yugoslavia" (SCG)
// But for simplicity, we'll keep modern boundaries but note the ownership

// Filter features
const filtered = geojson.features.filter(f => {
  const id = f.id;
  if (notIn2000.has(id)) return false;
  return true;
});

// Add owner property for war mechanics
const withOwner = filtered.map(f => ({
  ...f,
  properties: {
    ...f.properties,
    owner: f.id, // ISO code as owner
    name_ru: getRussianName(f.id, f.properties.name)
  }
}));

// Russian names mapping
function getRussianName(iso, engName) {
  const names = {
    'AFG': 'Афганистан', 'AGO': 'Ангола', 'ALB': 'Албания', 'AND': 'Андорра',
    'ARE': 'ОАЭ', 'ARG': 'Аргентина', 'ARM': 'Армения', 'ATA': 'Антарктида',
    'ATF': 'Французские Южные территории', 'ATG': 'Антигуа и Барбуда', 'AUS': 'Австралия',
    'AUT': 'Австрия', 'AZE': 'Азербайджан', 'BDI': 'Бурунди', 'BEL': 'Бельгия',
    'BEN': 'Бенин', 'BFA': 'Буркина-Фасо', 'BGD': 'Бангладеш', 'BGR': 'Болгария',
    'BHR': 'Бахрейн', 'BHS': 'Багамы', 'BIH': 'Босния и Герцеговина', 'BLR': 'Беларусь',
    'BLZ': 'Белиз', 'BOL': 'Боливия', 'BRA': 'Бразилия', 'BRN': 'Бруней',
    'BTN': 'Бутан', 'BWA': 'Ботсвана', 'CAF': 'ЦАР', 'CAN': 'Канада',
    'CHE': 'Швейцария', 'CHL': 'Чили', 'CHN': 'Китай', 'CIV': 'Кот-д\'Ивуар',
    'CMR': 'Камерун', 'COD': 'ДР Конго', 'COG': 'Конго', 'COL': 'Колумбия',
    'COM': 'Коморы', 'CPV': 'Кабо-Верде', 'CRI': 'Коста-Рика', 'CUB': 'Куба',
    'CYP': 'Кипр', 'CZE': 'Чехия', 'DEU': 'Германия', 'DJI': 'Джибути',
    'DMA': 'Доминика', 'DNK': 'Дания', 'DOM': 'Доминикана', 'DZA': 'Алжир',
    'ECU': 'Эквадор', 'EGY': 'Египет', 'ERI': 'Эритрея', 'ESP': 'Испания',
    'EST': 'Эстония', 'ETH': 'Эфиопия', 'FIN': 'Финляндия', 'FJI': 'Фиджи',
    'FRA': 'Франция', 'FSM': 'Микронезия', 'GAB': 'Габон', 'GBR': 'Великобритания',
    'GEO': 'Грузия', 'GHA': 'Гана', 'GIN': 'Гвинея', 'GMB': 'Гамбия',
    'GNB': 'Гвинея-Бисау', 'GNQ': 'Экваториальная Гвинея', 'GRC': 'Греция',
    'GRD': 'Гренада', 'GRL': 'Гренландия', 'GTM': 'Гватемала', 'GUY': 'Гайана',
    'HND': 'Гондурас', 'HRV': 'Хорватия', 'HTI': 'Гаити', 'HUN': 'Венгрия',
    'IDN': 'Индонезия', 'IND': 'Индия', 'IRL': 'Ирландия', 'IRN': 'Иран',
    'IRQ': 'Ирак', 'ISL': 'Исландия', 'ISR': 'Израиль', 'ITA': 'Италия',
    'JAM': 'Ямайка', 'JOR': 'Иордания', 'JPN': 'Япония', 'KAZ': 'Казахстан',
    'KEN': 'Кения', 'KGZ': 'Кыргызстан', 'KHM': 'Камбоджа', 'KIR': 'Кирибати',
    'KNA': 'Сент-Китс и Невис', 'KOR': 'Южная Корея', 'KWT': 'Кувейт',
    'LAO': 'Лаос', 'LBN': 'Ливан', 'LBR': 'Либерия', 'LBY': 'Ливия',
    'LCA': 'Сент-Люсия', 'LIE': 'Лихтенштейн', 'LKA': 'Шри-Ланка', 'LSO': 'Лесото',
    'LTU': 'Литва', 'LUX': 'Люксембург', 'LVA': 'Латвия', 'MAR': 'Марокко',
    'MCO': 'Монако', 'MDA': 'Молдова', 'MDG': 'Мадагаскар', 'MDV': 'Мальдивы',
    'MEX': 'Мексика', 'MHL': 'Маршалловы Острова', 'MKD': 'Северная Македония',
    'MLI': 'Мали', 'MLT': 'Мальта', 'MMR': 'Мьянма', 'MNE': 'Черногория',
    'MNG': 'Монголия', 'MOZ': 'Мозамбик', 'MRT': 'Мавритания', 'MUS': 'Маврикий',
    'MWI': 'Малави', 'MYS': 'Малайзия', 'NAM': 'Намибия', 'NER': 'Нигер',
    'NGA': 'Нигерия', 'NIC': 'Никарагуа', 'NLD': 'Нидерланды', 'NOR': 'Норвегия',
    'NPL': 'Непал', 'NRU': 'Науру', 'NZL': 'Новая Зеландия', 'OMN': 'Оман',
    'PAK': 'Пакистан', 'PAN': 'Панама', 'PER': 'Перу', 'PHL': 'Филиппины',
    'PLW': 'Палау', 'PNG': 'Папуа — Новая Гвинея', 'POL': 'Польша', 'PRK': 'Северная Корея',
    'PRT': 'Португалия', 'PRY': 'Парагвай', 'PSE': 'Палестина', 'PYF': 'Французская Полинезия',
    'QAT': 'Катар', 'ROU': 'Румыния', 'RUS': 'Россия', 'RWA': 'Руанда',
    'SAU': 'Саудовская Аравия', 'SDN': 'Судан', 'SEN': 'Сенегал', 'SGP': 'Сингапур',
    'SLB': 'Соломоновы Острова', 'SLE': 'Сьерра-Леоне', 'SLV': 'Сальвадор',
    'SMR': 'Сан-Марино', 'SOM': 'Сомали', 'SRB': 'Сербия', 'SSD': 'Южный Судан',
    'STP': 'Сан-Томе и Принсипи', 'SUR': 'Суринам', 'SVK': 'Словакия', 'SVN': 'Словения',
    'SWE': 'Швеция', 'SWZ': 'Эсватини', 'SYC': 'Сейшелы', 'SYR': 'Сирия',
    'TCD': 'Чад', 'TGO': 'Того', 'THA': 'Таиланд', 'TJK': 'Таджикистан',
    'TKM': 'Туркменистан', 'TLS': 'Восточный Тимор', 'TON': 'Тонга',
    'TTO': 'Тринидад и Тобаго', 'TUN': 'Тунис', 'TUR': 'Турция', 'TUV': 'Тувалу',
    'TWN': 'Тайвань', 'TZA': 'Танзания', 'UGA': 'Уганда', 'UKR': 'Украина',
    'URY': 'Уругвай', 'USA': 'США', 'UZB': 'Узбекистан', 'VAT': 'Ватикан',
    'VCT': 'Сент-Винсент и Гренадины', 'VEN': 'Венесуэла', 'VNM': 'Вьетнам',
    'VUT': 'Вануату', 'WSM': 'Самоа', 'YEM': 'Йемен', 'ZAF': 'ЮАР',
    'ZMB': 'Замбия', 'ZWE': 'Зимбабве',
  };
  return names[iso] || engName;
}

const output = {
  type: 'FeatureCollection',
  features: withOwner
};

fs.writeFileSync('data/countries_2000_proper.geojson', JSON.stringify(output));
console.log(`Done! ${withOwner.length} countries written.`);