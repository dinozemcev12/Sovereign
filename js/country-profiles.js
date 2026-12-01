import { PARTIES } from './game.config.js';
import { PORTRAIT_POOLS } from './portrait-manifest.js';

const CULTURES = {
  american: 'USA CAN AUS NZL GBR IRL BHS BMU BLZ FLK JAM TTO PRI'.split(' '),
  ukrainian: ['UKR'],
  russian: ['RUS'],
  slavic: 'BLR POL CZE SVK BGR HRV BIH SRB MDA MKD SVN ALB CS-KM'.split(' '),
  baltic: 'EST LVA LTU'.split(' '),
  german: 'DEU AUT CHE LUX NLD'.split(' '),
  nordic: 'DNK SWE NOR ISL FIN GRL'.split(' '),
  hungarian: ['HUN'],
  romanian: ['ROU'],
  greek: 'GRC CYP'.split(' '),
  armenian: ['ARM'],
  georgian: ['GEO'],
  hebrew: ['ISR'],
  french: 'FRA BEL'.split(' '),
  italian: 'ITA MLT'.split(' '),
  iberian: 'ESP PRT'.split(' '),
  latin: 'ARG BOL BRA CHL COL CRI CUB DOM ECU SLV GTM GUF GUY HND HTI MEX NIC PAN PER PRY SUR URY VEN'.split(' '),
  arabic: 'DZA ARE EGY IRQ JOR KWT LBN LBY MAR MRT OMN PSE QAT SAU SDN SYR TUN YEM'.split(' '),
  persian: 'AFG IRN TJK'.split(' '),
  turkic: 'AZE KAZ KGZ TKM TUR UZB'.split(' '),
  chinese: 'CHN TWN'.split(' '),
  japanese: ['JPN'],
  korean: 'KOR PRK'.split(' '),
  southAsian: 'BGD BTN IND LKA MDV NPL PAK'.split(' '),
  southeastAsian: 'BRN IDN KHM LAO MMR MYS PHL SGP THA TLS VNM'.split(' '),
  mongolian: 'MNG'.split(' '),
  westAfrican: 'BEN BFA CIV GHA GIN GMB GNB LBR MLI NER NGA SEN SLE TGO'.split(' '),
  centralAfrican: 'AGO CMR CAF COD COG GAB GNQ TCD'.split(' '),
  eastAfrican: 'BDI DJI ERI ETH KEN RWA SOM TZA UGA'.split(' '),
  southernAfrican: 'BWA LSO MDG MWI MOZ NAM SWZ ZAF ZMB ZWE'.split(' '),
  pacific: 'FJI NCL PNG SLB VUT'.split(' '),
};

const CULTURE_NAMES = {
  american: { m: ['Michael', 'James', 'William', 'Robert', 'David', 'John', 'Daniel', 'Joseph'], f: ['Emily', 'Olivia', 'Sarah', 'Jessica', 'Lauren', 'Ashley', 'Elizabeth', 'Grace'], last: ['Smith', 'Johnson', 'Brown', 'Miller', 'Davis', 'Wilson', 'Anderson', 'Taylor', 'Thomas', 'Moore'] },
  greek: { m: ['Nikos', 'Georgios', 'Dimitris', 'Yannis', 'Kostas', 'Alexandros', 'Andreas', 'Petros'], f: ['Maria', 'Eleni', 'Katerina', 'Sofia', 'Dimitra', 'Ioanna', 'Anna', 'Iris'], last: ['Papadopoulos', 'Pappas', 'Georgiou', 'Dimitriou', 'Nikolaou', 'Vasileiou', 'Kostas', 'Antoniou'] },
  armenian: { m: ['Aram', 'Tigran', 'Armen', 'Hayk', 'Levon', 'Narek', 'Gor', 'Vahan'], f: ['Ani', 'Mariam', 'Anahit', 'Narine', 'Lilit', 'Sona', 'Mane', 'Nune'], last: ['Sargsyan', 'Hovhannisyan', 'Grigoryan', 'Petrosyan', 'Hakobyan', 'Avetisyan', 'Mkrtchyan', 'Harutyunyan'] },
  georgian: { m: ['Giorgi', 'Davit', 'Irakli', 'Levan', 'Zurab', 'Nika', 'Sandro', 'Luka'], f: ['Nino', 'Tamar', 'Mariam', 'Ana', 'Salome', 'Nana', 'Ketevan', 'Maia'], last: ['Beridze', 'Kapanadze', 'Gelashvili', 'Maisuradze', 'Giorgadze', 'Lomidze', 'Tsiklauri', 'Japaridze'] },
  hebrew: { m: ['Noam', 'David', 'Ariel', 'Eitan', 'Yonatan', 'Daniel', 'Oren', 'Amir'], f: ['Noa', 'Yael', 'Maya', 'Tamar', 'Michal', 'Shira', 'Roni', 'Dana'], last: ['Cohen', 'Levi', 'Mizrahi', 'Peretz', 'Biton', 'Friedman', 'Azulai', 'Shapira'] },
  ukrainian: { m: ['Олександр', 'Андрій', 'Богдан', 'Дмитро', 'Максим', 'Михайло', 'Тарас', 'Володимир'], f: ['Олена', 'Ірина', 'Наталія', 'Оксана', 'Софія', 'Марія', 'Катерина', 'Ганна'], last: ['Шевченко', 'Коваленко', 'Бондаренко', 'Ткаченко', 'Кравченко', 'Бойко', 'Мельник', 'Ковальчук'] },
  russian: { m: ['Александр', 'Андрей', 'Борис', 'Дмитрий', 'Иван', 'Максим', 'Михаил', 'Сергей'], f: ['Анна', 'Екатерина', 'Ирина', 'Мария', 'Наталья', 'Ольга', 'Светлана', 'Татьяна'], last: ['Смирнов', 'Иванов', 'Кузнецов', 'Попов', 'Соколов', 'Лебедев', 'Козлов', 'Новиков'] },
  slavic: { m: ['Milan', 'Luka', 'Jan', 'Tomas', 'Adam', 'Marko', 'Pavel', 'Nikola'], f: ['Ana', 'Jana', 'Mila', 'Katarina', 'Eva', 'Zuzana', 'Nina', 'Ivana'], last: ['Novak', 'Horvat', 'Kovac', 'Dvorak', 'Petrovic', 'Kowalski', 'Nowak', 'Jovanovic'] },
  baltic: { m: ['Andris', 'Jānis', 'Marek', 'Tomas', 'Rihards', 'Karlis', 'Mārtiņš', 'Arnas'], f: ['Anna', 'Laima', 'Marta', 'Inese', 'Elina', 'Asta', 'Ieva', 'Ruta'], last: ['Bērziņš', 'Kalniņš', 'Ozols', 'Liepa', 'Tamm', 'Saar', 'Petraitis', 'Jankauskas'] },
  hungarian: { m: ['Bence', 'Dániel', 'Gábor', 'László', 'Márk', 'Péter', 'Zoltán', 'Ádám'], f: ['Anna', 'Eszter', 'Réka', 'Zsófia', 'Katalin', 'Júlia', 'Dóra', 'Lilla'], last: ['Nagy', 'Kovács', 'Tóth', 'Szabó', 'Horváth', 'Varga', 'Kiss', 'Molnár'] },
  romanian: { m: ['Andrei', 'Alexandru', 'Mihai', 'Ștefan', 'Vlad', 'Radu', 'Daniel', 'Ion'], f: ['Maria', 'Elena', 'Ioana', 'Andreea', 'Ana', 'Irina', 'Sofia', 'Gabriela'], last: ['Popa', 'Popescu', 'Ionescu', 'Stan', 'Dumitru', 'Stoica', 'Gheorghe', 'Radu'] },
  german: { m: ['Thomas', 'Michael', 'Peter', 'Andreas', 'Markus', 'Stefan', 'Lukas', 'Felix'], f: ['Anna', 'Julia', 'Laura', 'Maria', 'Sophie', 'Eva', 'Clara', 'Elisabeth'], last: ['Müller', 'Schmidt', 'Weber', 'Fischer', 'Meyer', 'Wagner', 'Huber', 'Schneider'] },
  nordic: { m: ['Erik', 'Lars', 'Anders', 'Johan', 'Magnus', 'Nils', 'Oskar', 'Elias'], f: ['Anna', 'Emma', 'Ingrid', 'Karin', 'Astrid', 'Sofia', 'Freja', 'Linnea'], last: ['Andersson', 'Johansson', 'Nielsen', 'Hansen', 'Lindberg', 'Karlsson', 'Olsen', 'Berg'] },
  french: { m: ['Jean', 'Louis', 'Pierre', 'Antoine', 'Julien', 'Thomas', 'Nicolas', 'Gabriel'], f: ['Marie', 'Camille', 'Claire', 'Julie', 'Nathalie', 'Sophie', 'Amélie', 'Élise'], last: ['Martin', 'Bernard', 'Dubois', 'Thomas', 'Robert', 'Richard', 'Petit', 'Durand'] },
  italian: { m: ['Luca', 'Marco', 'Giovanni', 'Matteo', 'Alessandro', 'Paolo', 'Andrea', 'Lorenzo'], f: ['Maria', 'Giulia', 'Sofia', 'Chiara', 'Francesca', 'Elena', 'Anna', 'Valentina'], last: ['Rossi', 'Russo', 'Ferrari', 'Esposito', 'Romano', 'Ricci', 'Marino', 'Greco'] },
  iberian: { m: ['Carlos', 'Javier', 'Miguel', 'José', 'Alejandro', 'Luis', 'Diego', 'Pablo'], f: ['María', 'Lucía', 'Carmen', 'Sofía', 'Elena', 'Isabel', 'Ana', 'Valeria'], last: ['García', 'Rodríguez', 'López', 'Martínez', 'Sánchez', 'Pérez', 'Fernández', 'Gómez'] },
  latin: { m: ['Carlos', 'Andrés', 'Diego', 'Gabriel', 'José', 'Juan', 'Mateo', 'Santiago'], f: ['María', 'Camila', 'Valentina', 'Lucía', 'Gabriela', 'Isabella', 'Sofía', 'Daniela'], last: ['García', 'Rodríguez', 'López', 'Martínez', 'Hernández', 'González', 'Pérez', 'Silva'] },
  arabic: { m: ['Omar', 'Ahmed', 'Khalid', 'Youssef', 'Hassan', 'Tariq', 'Samir', 'Karim'], f: ['Amina', 'Layla', 'Nadia', 'Mariam', 'Salma', 'Yasmin', 'Hana', 'Noor'], last: ['Hassan', 'Hussein', 'Khalil', 'Mansour', 'Nasser', 'Farouk', 'Rahman', 'Saleh'] },
  persian: { m: ['Arman', 'Dariush', 'Farid', 'Kian', 'Reza', 'Navid', 'Omid', 'Ramin'], f: ['Darya', 'Leila', 'Mina', 'Parisa', 'Roya', 'Shirin', 'Neda', 'Yasmin'], last: ['Ahmadi', 'Hosseini', 'Karimi', 'Rahimi', 'Moradi', 'Jafari', 'Azizi', 'Farhadi'] },
  turkic: { m: ['Ali', 'Emre', 'Mehmet', 'Serkan', 'Aziz', 'Timur', 'Rustam', 'Arman'], f: ['Aylin', 'Elif', 'Leyla', 'Zeynep', 'Aysel', 'Dilnoza', 'Madina', 'Nigar'], last: ['Yılmaz', 'Demir', 'Kaya', 'Şahin', 'Aliyev', 'Karimov', 'Yusupov', 'Özdemir'] },
  chinese: { m: ['Wei', 'Jun', 'Ming', 'Hao', 'Jian', 'Lei', 'Bo', 'Chen'], f: ['Mei', 'Yan', 'Xia', 'Li', 'Jing', 'Yun', 'Lina', 'Fang'], last: ['Wang', 'Li', 'Zhang', 'Liu', 'Chen', 'Yang', 'Huang', 'Zhao'] },
  japanese: { m: ['Haruto', 'Yuto', 'Sota', 'Ren', 'Daiki', 'Kaito', 'Hiroshi', 'Takumi'], f: ['Yui', 'Aoi', 'Sakura', 'Hina', 'Mei', 'Yuna', 'Akari', 'Emi'], last: ['Sato', 'Suzuki', 'Takahashi', 'Tanaka', 'Watanabe', 'Ito', 'Yamamoto', 'Nakamura'] },
  korean: { m: ['Min-jun', 'Ji-hoon', 'Seo-jun', 'Do-yun', 'Hyun-woo', 'Joon-ho', 'Ji-ho', 'Tae-yang'], f: ['Seo-yeon', 'Ji-woo', 'Ha-eun', 'Min-seo', 'Soo-jin', 'Yuna', 'Eun-ji', 'Hye-jin'], last: ['Kim', 'Lee', 'Park', 'Choi', 'Jung', 'Kang', 'Cho', 'Yoon'] },
  southAsian: { m: ['Arjun', 'Rahul', 'Aarav', 'Vikram', 'Rohan', 'Aditya', 'Kiran', 'Imran'], f: ['Ananya', 'Priya', 'Aisha', 'Sana', 'Kavya', 'Meera', 'Nadia', 'Diya'], last: ['Sharma', 'Patel', 'Singh', 'Khan', 'Das', 'Reddy', 'Perera', 'Gurung'] },
  southeastAsian: { m: ['Adi', 'Budi', 'Rizal', 'Dimas', 'Minh', 'Somchai', 'Arif', 'Dara'], f: ['Ayu', 'Siti', 'Dewi', 'Linh', 'Mai', 'Nicha', 'Sophea', 'Lan'], last: ['Nguyen', 'Tran', 'Le', 'Sari', 'Wijaya', 'Santos', 'Lim', 'Sok'] },
  mongolian: { m: ['Bat-Erdene', 'Temuulen', 'Bilguun', 'Munkh', 'Tengis', 'Anar', 'Batsaikhan', 'Erden'], f: ['Anu', 'Bolor', 'Nomin', 'Saran', 'Enkhjin', 'Oyun', 'Solongo', 'Tsetseg'], last: ['Batbayar', 'Ganbold', 'Enkhbaatar', 'Erdenebat', 'Munkhbayar', 'Tserendorj', 'Otgonbayar', 'Amar'] },
  westAfrican: { m: ['Kwame', 'Kofi', 'Adewale', 'Chidi', 'Moussa', 'Ibrahim', 'Amadou', 'Kande'], f: ['Ama', 'Abena', 'Amina', 'Ngozi', 'Fatou', 'Adjoa', 'Aissatou', 'Zainab'], last: ['Mensah', 'Okafor', 'Diallo', 'Traoré', 'Bello', 'Konaté', 'Kamara', 'Boateng'] },
  centralAfrican: { m: ['Jean', 'Emmanuel', 'Patrick', 'Joseph', 'Christian', 'Pascal', 'Alain', 'Félix'], f: ['Marie', 'Grace', 'Claudine', 'Esther', 'Aline', 'Chantal', 'Jeanne', 'Nadine'], last: ['Mbala', 'Nsimba', 'Mabiala', 'Ndiaye', 'Ngoma', 'Kabila', 'Bemba', 'Moussa'] },
  eastAfrican: { m: ['Abebe', 'Dawit', 'Tesfaye', 'Kiptoo', 'Musa', 'Juma', 'Samuel', 'Yusuf'], f: ['Asha', 'Hana', 'Wanjiku', 'Amina', 'Mariam', 'Zawadi', 'Nia', 'Selam'], last: ['Bekele', 'Mwangi', 'Kebede', 'Otieno', 'Kamau', 'Hassan', 'Mugisha', 'Abdalla'] },
  southernAfrican: { m: ['Thabo', 'Sipho', 'Lerato', 'Tendai', 'Emmanuel', 'Peter', 'David', 'Tawanda'], f: ['Naledi', 'Nomsa', 'Thandiwe', 'Chipo', 'Grace', 'Lindiwe', 'Zanele', 'Rudo'], last: ['Dlamini', 'Ndlovu', 'Mokoena', 'Moyo', 'Phiri', 'Nkomo', 'Zulu', 'Mthembu'] },
  pacific: { m: ['Jone', 'Luka', 'Sione', 'Tane', 'Manu', 'Pita', 'Tavita', 'Mika'], f: ['Mere', 'Ana', 'Litia', 'Moana', 'Sina', 'Tala', 'Leilani', 'Malia'], last: ['Ratu', 'Tupou', 'Tawake', 'Mataika', 'Sione', 'Vatu', 'Niumataiwalu', 'Tuilagi'] },
};

const PARTY_LABELS = {
  national_revival: ['Национальная партия', 'Партия национального развития', 'Союз возрождения'],
  social_democratic_union: ['Социал-демократическая партия', 'Лейбористская партия', 'Партия труда'],
  liberal_front: ['Либеральная партия', 'Демократический союз', 'Партия свободы'],
  people_labour: ['Народная партия', 'Союз трудящихся', 'Партия справедливости'],
  order_and_law: ['Консервативная партия', 'Партия порядка', 'Союз традиций'],
  green_alternative: ['Партия зелёных', 'Экологическая партия', 'Союз зелёного развития'],
};

const PORTRAIT_CATEGORY = {
  national_revival: 'National Revival',
  social_democratic_union: 'Social Democrats',
  liberal_front: 'Liberal Front',
  people_labour: "People's Labour",
  order_and_law: 'Order and Law',
  green_alternative: 'Greens',
};

function hash(value) {
  let result = 2166136261;
  for (const char of String(value)) result = Math.imul(result ^ char.charCodeAt(0), 16777619);
  return result >>> 0;
}

function getCulture(iso3) {
  for (const [culture, countries] of Object.entries(CULTURES)) {
    if (countries.includes(iso3)) return culture;
  }
  return 'american';
}

export function getNationalName(iso3, key, female = false, gameSeed = 0) {
  const cultureName = getCulture(iso3);
  const culture = CULTURE_NAMES[cultureName];
  const seed = hash(`${iso3}:${key}:${gameSeed}`);
  const firstNames = female ? culture.f : culture.m;
  const firstName = firstNames[seed % firstNames.length];
  const lastName = culture.last[Math.floor(seed / firstNames.length) % culture.last.length];
  if (cultureName === 'russian' || cultureName === 'ukrainian') {
    const fatherName = culture.m[Math.floor(seed / 101) % culture.m.length];
    const softName = /й$|ий$|ь$/.test(fatherName);
    const stem = cultureName === 'ukrainian'
      ? fatherName.replace(/й$/, 'й').replace(/ь$/, '')
      : fatherName.replace(/ий$/, 'и').replace(/й$/, 'е').replace(/ь$/, '');
    const suffix = cultureName === 'ukrainian'
      ? (fatherName.endsWith('й') ? (female ? 'ївна' : 'йович') : (female ? 'івна' : 'ович'))
      : (softName ? (female ? 'евна' : 'евич') : (female ? 'овна' : 'ович'));
    const patronymic = `${stem}${suffix}`;
    const genderedLast = female && cultureName === 'russian'
      ? lastName.replace(/ов$/, 'ова').replace(/ев$/, 'ева').replace(/ин$/, 'ина')
      : lastName;
    return `${firstName} ${patronymic} ${genderedLast}`;
  }
  const middleName = female ? '' : `${culture.m[Math.floor(seed / 101) % culture.m.length]} `;
  return `${firstName} ${middleName}${lastName}`;
}

export function createCountryPartyCatalog(iso3, gameSeed = 0) {
  const seed = hash(`${iso3}:${gameSeed}`);
  const count = 3 + (seed % 2);
  const selected = [...PARTIES]
    .sort((a, b) => hash(`${iso3}:${gameSeed}:${a.id}`) - hash(`${iso3}:${gameSeed}:${b.id}`))
    .slice(0, count);

  return selected.map((party) => {
    const portraitCategory = PORTRAIT_CATEGORY[party.id];
    const portraits = PORTRAIT_POOLS[portraitCategory] || [];
    const partySeed = hash(`${iso3}:${gameSeed}:${party.id}`);
    const displayName = PARTY_LABELS[party.id][partySeed % PARTY_LABELS[party.id].length];
    const femaleLeader = party.id === 'social_democratic_union' || party.id === 'people_labour' || party.id === 'green_alternative';
    const portrait = portraits.length ? portraits[partySeed % portraits.length] : '';
    const leaderName = getNationalName(iso3, `party:${party.id}`, femaleLeader, gameSeed);
    return {
      ...party,
      name: displayName,
      shortName: displayName,
      leader: { ...party.leader, name: leaderName, portrait },
    };
  });
}
