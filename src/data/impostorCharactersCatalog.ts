import {
  buildWikimediaFilePageUrl,
  buildWikimediaThumbUrl,
} from './historicalPhotosCatalog';

/**
 * Repertorio de figuras ampliamente reconocibles (históricas, científicas,
 * artísticas, musicales y de ficción/literatura) para la Etapa 3 ("El impostor").
 *
 * Todas las imágenes proceden de Wikimedia Commons bajo Dominio Público o
 * licencias Creative Commons abiertas y se sirven como miniaturas ligeras (480 px).
 */

export type ImpostorFigureCategory =
  | 'Historia y liderazgo'
  | 'Ciencia e ingenio'
  | 'Arte, cine y literatura'
  | 'Música'
  | 'Ficción e iconos';

export interface ImpostorCharacterEntry {
  id: string;
  name: string;
  eraOrOrigin: string;
  roleTag: string;
  category: ImpostorFigureCategory;
  author: string;
  source: string;
  license: string;
  wikimediaFile: string;
  imageUrl: string;
  sourceUrl: string;
  alt: string;
}

interface RawImpostorCharacterSpec {
  name: string;
  eraOrOrigin: string;
  roleTag: string;
  category: ImpostorFigureCategory;
  author: string;
  source: string;
  license: string;
  wikimediaFile: string;
}

const RAW_IMPOSTOR_CHARACTERS: readonly RawImpostorCharacterSpec[] = [
  // Historia y liderazgo
  {
    name: 'Winston Churchill',
    eraOrOrigin: '1874–1965 · Reino Unido',
    roleTag: 'Primer ministro británico y Premio Nobel de Literatura',
    category: 'Historia y liderazgo',
    author: 'Yousuf Karsh / Archivo histórico',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: 'Sir Winston Churchill - 19086236948.jpg',
  },
  {
    name: 'Napoleón Bonaparte',
    eraOrOrigin: '1769–1821 · Francia',
    roleTag: 'Emperador y estratega militar francés',
    category: 'Historia y liderazgo',
    author: 'Jacques-Louis David (1812)',
    source: 'Wikimedia Commons / National Gallery of Art',
    license: 'Dominio público',
    wikimediaFile:
      'Jacques-Louis David - The Emperor Napoleon in His Study at the Tuileries - Google Art Project.jpg',
  },
  {
    name: 'Abraham Lincoln',
    eraOrOrigin: '1809–1865 · Estados Unidos',
    roleTag: '16.º presidente de Estados Unidos',
    category: 'Historia y liderazgo',
    author: 'Alexander Gardner (1863)',
    source: 'Wikimedia Commons / Library of Congress',
    license: 'Dominio público',
    wikimediaFile: 'Abraham Lincoln O-77 matte collodion print.jpg',
  },
  {
    name: 'Mahatma Gandhi',
    eraOrOrigin: '1869–1948 · India',
    roleTag: 'Líder de la resistencia pacífica e independencia',
    category: 'Historia y liderazgo',
    author: 'Archivo histórico (1946)',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: 'Gandhi spinning.jpg',
  },
  {
    name: 'Juana de Arco',
    eraOrOrigin: '1412–1431 · Francia',
    roleTag: 'Heroína militar de la Guerra de los Cien Años',
    category: 'Historia y liderazgo',
    author: 'Jules Eugène Lenepveu (c. 1886)',
    source: 'Wikimedia Commons / Panteón de París',
    license: 'Dominio público',
    wikimediaFile: "Lenepveu, Jeanne d'Arc au siège d'Orléans.jpg",
  },
  {
    name: 'Alejandro Magno',
    eraOrOrigin: '356–323 a. C. · Macedonia',
    roleTag: 'Rey de Macedonia y conquistador del mundo antiguo',
    category: 'Historia y liderazgo',
    author: 'Mosaico de Issos (Pompeya, Museo Arqueológico de Nápoles)',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: 'Alexander the Great mosaic.jpg',
  },
  {
    name: 'Tutankamón',
    eraOrOrigin: 'c. 1341–1323 a. C. · Antiguo Egipto',
    roleTag: 'Faraón de la dinastía XVIII y su máscara funeraria',
    category: 'Historia y liderazgo',
    author: 'Roland Unger (Museo Egipcio de El Cairo)',
    source: 'Wikimedia Commons',
    license: 'CC BY-SA 3.0',
    wikimediaFile: 'Tutanchamun Maske.jpg',
  },
  {
    name: 'Isabel I de Inglaterra',
    eraOrOrigin: '1533–1603 · Inglaterra',
    roleTag: 'Monarca de la era isabelina',
    category: 'Historia y liderazgo',
    author: 'Escuela inglesa (c. 1600, National Portrait Gallery)',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: 'Elizabeth I in coronation robes.jpg',
  },
  {
    name: 'Reina Victoria',
    eraOrOrigin: '1819–1901 · Reino Unido',
    roleTag: 'Monarca de la época victoriana',
    category: 'Historia y liderazgo',
    author: 'Alexander Bassano (1882)',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: 'Queen Victoria by Bassano.jpg',
  },
  {
    name: 'Martin Luther King Jr.',
    eraOrOrigin: '1929–1968 · Estados Unidos',
    roleTag: 'Referente de los derechos civiles',
    category: 'Historia y liderazgo',
    author: 'Rowland Scherman (1963)',
    source: 'Wikimedia Commons / NARA',
    license: 'Dominio público',
    wikimediaFile: 'Martin Luther King - March on Washington.jpg',
  },
  {
    name: 'Ernesto «Che» Guevara',
    eraOrOrigin: '1928–1967 · Argentina / Cuba',
    roleTag: 'Figura histórica y revolucionaria del siglo XX',
    category: 'Historia y liderazgo',
    author: 'Alberto Korda (1960)',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: 'CheHigh.jpg',
  },

  // Ciencia e ingenio
  {
    name: 'Albert Einstein',
    eraOrOrigin: '1879–1955 · Física teórica',
    roleTag: 'Padre de la teoría de la relatividad',
    category: 'Ciencia e ingenio',
    author: 'Ferdinand Schmutzer (1921)',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: 'Einstein 1921 by F Schmutzer - restoration.jpg',
  },
  {
    name: 'Marie Curie',
    eraOrOrigin: '1867–1934 · Física y química',
    roleTag: 'Doble Premio Nobel y pionera de la radiactividad',
    category: 'Ciencia e ingenio',
    author: 'Archivo histórico (c. 1920)',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: 'Marie Curie c. 1920s.jpg',
  },
  {
    name: 'Nikola Tesla',
    eraOrOrigin: '1856–1943 · Ingeniería eléctrica',
    roleTag: 'Inventor de la corriente alterna y la bobina de Tesla',
    category: 'Ciencia e ingenio',
    author: 'Dickenson V. Alley (1899)',
    source: 'Wikimedia Commons / Wellcome Collection',
    license: 'Dominio público',
    wikimediaFile: 'Nikola Tesla, with his equipment Wellcome M0014782.jpg',
  },
  {
    name: 'Charles Darwin',
    eraOrOrigin: '1809–1882 · Biología',
    roleTag: 'Naturalista autor de El origen de las especies',
    category: 'Ciencia e ingenio',
    author: 'Elliott & Fry (1874)',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: 'Charles Darwin seated crop.jpg',
  },
  {
    name: 'Isaac Newton',
    eraOrOrigin: '1643–1727 · Física y matemáticas',
    roleTag: 'Formulador de la gravitación universal',
    category: 'Ciencia e ingenio',
    author: 'Godfrey Kneller (1689)',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: 'GodfreyKneller-IsaacNewton-1689.jpg',
  },
  {
    name: 'Galileo Galilei',
    eraOrOrigin: '1564–1642 · Astronomía',
    roleTag: 'Pionero del telescopio y la ciencia moderna',
    category: 'Ciencia e ingenio',
    author: 'Justus Sustermans (1636)',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: 'Justus Sustermans - Portrait of Galileo Galilei, 1636.jpg',
  },
  {
    name: 'Alan Turing',
    eraOrOrigin: '1912–1954 · Computación',
    roleTag: 'Matemático, criptoanalista y padre de la informática',
    category: 'Ciencia e ingenio',
    author: 'Archivo Sherborne School (1928)',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: 'Alan Turing Aged 16.jpg',
  },
  {
    name: 'Ada Lovelace',
    eraOrOrigin: '1815–1852 · Matemáticas',
    roleTag: 'Primera programadora de la historia',
    category: 'Ciencia e ingenio',
    author: 'Antoine Claudet (1843)',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: 'Ada Lovelace daguerreotype by Antoine Claudet 1843.jpg',
  },
  {
    name: 'Sócrates',
    eraOrOrigin: '470–399 a. C. · Antigua Grecia',
    roleTag: 'Filósofo clásico ateniense',
    category: 'Ciencia e ingenio',
    author: 'Busto romano (Museo del Louvre)',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: 'Socrates Louvre.jpg',
  },

  // Arte, cine y literatura
  {
    name: 'Leonardo da Vinci',
    eraOrOrigin: '1452–1519 · Renacimiento',
    roleTag: 'Polímata, pintor, anatomista e inventor',
    category: 'Arte, cine y literatura',
    author: 'Autorretrato en sanguina (c. 1512)',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: 'Leonardo self.jpg',
  },
  {
    name: 'William Shakespeare',
    eraOrOrigin: '1564–1616 · Literatura',
    roleTag: 'Dramaturgo de Hamlet, Macbeth y Romeo y Julieta',
    category: 'Arte, cine y literatura',
    author: 'Retrato Chandos (National Portrait Gallery)',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: 'Shakespeare.jpg',
  },
  {
    name: 'Vincent van Gogh',
    eraOrOrigin: '1853–1890 · Pintura',
    roleTag: 'Pintor postimpresionista de La noche estrellada',
    category: 'Arte, cine y literatura',
    author: 'Vincent van Gogh (autorretrato, 1889)',
    source: 'Wikimedia Commons / Musée d’Orsay',
    license: 'Dominio público',
    wikimediaFile:
      'Vincent van Gogh - Self-Portrait - Google Art Project (454045).jpg',
  },
  {
    name: 'Frida Kahlo',
    eraOrOrigin: '1907–1954 · México',
    roleTag: 'Pintora icónica de autorretratos y surrealismo',
    category: 'Arte, cine y literatura',
    author: 'Guillermo Kahlo (1932)',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: 'Frida Kahlo, by Guillermo Kahlo.jpg',
  },
  {
    name: 'Salvador Dalí',
    eraOrOrigin: '1904–1989 · España',
    roleTag: 'Maestro del surrealismo y los relojes blandos',
    category: 'Arte, cine y literatura',
    author: 'Roger Higgins (1965)',
    source: 'Wikimedia Commons / Library of Congress',
    license: 'Dominio público',
    wikimediaFile: 'Salvador Dali NYWTS.jpg',
  },
  {
    name: 'Pablo Picasso',
    eraOrOrigin: '1881–1973 · España',
    roleTag: 'Cofundador del cubismo y autor del Guernica',
    category: 'Arte, cine y literatura',
    author: 'Archivo París (1908)',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: 'Pablo picasso 1.jpg',
  },
  {
    name: 'Charlie Chaplin',
    eraOrOrigin: '1889–1977 · Cine mudo',
    roleTag: 'Actor, director y creador de Charlot',
    category: 'Arte, cine y literatura',
    author: 'P. D. Strauss (c. 1920)',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: 'Charlie Chaplin portrait.jpg',
  },
  {
    name: 'Audrey Hepburn',
    eraOrOrigin: '1929–1993 · Cine clásico',
    roleTag: 'Actriz de Desayuno con diamantes y Vacaciones en Roma',
    category: 'Arte, cine y literatura',
    author: 'Paramount Pictures (1956)',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: 'Audrey Hepburn 1956.jpg',
  },
  {
    name: 'Edgar Allan Poe',
    eraOrOrigin: '1809–1849 · Literatura gótica',
    roleTag: 'Maestro del relato de terror y misterio',
    category: 'Arte, cine y literatura',
    author: 'W. S. Hartshorn (1848)',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: 'Edgar Allan Poe daguerreotype crop.png',
  },
  {
    name: 'Virginia Woolf',
    eraOrOrigin: '1882–1941 · Literatura',
    roleTag: 'Novelista clave del modernismo literario',
    category: 'Arte, cine y literatura',
    author: 'George Charles Beresford (1902)',
    source: 'Wikimedia Commons / National Portrait Gallery',
    license: 'Dominio público',
    wikimediaFile:
      'George Charles Beresford - Virginia Woolf in 1902 - Restoration.jpg',
  },
  {
    name: 'Julio Verne',
    eraOrOrigin: '1828–1905 · Ciencia ficción',
    roleTag: 'Autor de Viaje al centro de la Tierra y 20.000 leguas',
    category: 'Arte, cine y literatura',
    author: 'Félix Nadar (c. 1878)',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: 'Félix Nadar 1820-1910 portraits Jules Verne.jpg',
  },

  // Música
  {
    name: 'Wolfgang Amadeus Mozart',
    eraOrOrigin: '1756–1791 · Clasicismo',
    roleTag: 'Compositor prodigio de Viena y Salzburgo',
    category: 'Música',
    author: 'Barbara Krafft (1819)',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: 'Wolfgang-amadeus-mozart 1.jpg',
  },
  {
    name: 'Ludwig van Beethoven',
    eraOrOrigin: '1770–1827 · Romanticismo',
    roleTag: 'Compositor de la Novena Sinfonía',
    category: 'Música',
    author: 'Joseph Karl Stieler (1820)',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: 'Beethoven.jpg',
  },
  {
    name: 'Freddie Mercury',
    eraOrOrigin: '1946–1991 · Rock',
    roleTag: 'Vocalista y frontman de Queen',
    category: 'Música',
    author: 'Carl Lender (1977)',
    source: 'Wikimedia Commons',
    license: 'CC BY-SA 3.0',
    wikimediaFile:
      'Freddie Mercury performing in New Haven, CT, November 1977.jpg',
  },
  {
    name: 'Elvis Presley',
    eraOrOrigin: '1935–1977 · Rock and roll',
    roleTag: 'El Rey del Rock and Roll',
    category: 'Música',
    author: 'Archivo promocional (1970)',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: 'Elvis Presley 1970.jpg',
  },
  {
    name: 'Jimi Hendrix',
    eraOrOrigin: '1942–1970 · Rock psicodélico',
    roleTag: 'Guitarrista revolucionario de la escena eléctrica',
    category: 'Música',
    author: 'VPRO / Archivo Beeld en Geluid (1967)',
    source: 'Wikimedia Commons',
    license: 'CC BY-SA 3.0 nl',
    wikimediaFile: 'Jimi Hendrix 1967.png',
  },
  {
    name: 'Billie Holiday',
    eraOrOrigin: '1915–1959 · Jazz',
    roleTag: 'Voz legendaria del jazz y el blues',
    category: 'Música',
    author: 'William P. Gottlieb (1947)',
    source: 'Wikimedia Commons / Library of Congress',
    license: 'Dominio público',
    wikimediaFile: 'Billie Holiday 0001 original.jpg',
  },
  {
    name: 'Louis Armstrong',
    eraOrOrigin: '1901–1971 · Jazz',
    roleTag: 'Trompetista y pionero del jazz de Nueva Orleans',
    category: 'Música',
    author: 'World Telegram & Sun (1953)',
    source: 'Wikimedia Commons / Library of Congress',
    license: 'Dominio público',
    wikimediaFile: 'Louis Armstrong restored.jpg',
  },

  // Ficción e iconos culturales
  {
    name: 'Sherlock Holmes',
    eraOrOrigin: 'Ficción · Arthur Conan Doyle',
    roleTag: 'Detective de Baker Street con lupa y pipa',
    category: 'Ficción e iconos',
    author: 'Sidney Paget (1904)',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: 'Paget holmes.png',
  },
  {
    name: 'Don Quijote de la Mancha',
    eraOrOrigin: 'Ficción · Miguel de Cervantes',
    roleTag: 'El caballero andante de los molinos de viento',
    category: 'Ficción e iconos',
    author: 'Gustave Doré (1863)',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile:
      'Gustave Doré - Miguel de Cervantes - Don Quixote - Part 1 - Chapter 1 - Plate 1 "A world of disorderly notions, picked out of his books, crowded into his imagination".jpg',
  },
  {
    name: 'El Monstruo de Frankenstein',
    eraOrOrigin: 'Ficción · Mary Shelley / Cine 1931',
    roleTag: 'Criatura inmortalizada por Boris Karloff',
    category: 'Ficción e iconos',
    author: 'Universal Pictures (1931, dominio público)',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: "Frankenstein's monster (Boris Karloff).jpg",
  },
  {
    name: 'La Gioconda (Mona Lisa)',
    eraOrOrigin: 'c. 1503 · Arte universal',
    roleTag: 'La sonrisa más enigmática del Louvre',
    category: 'Ficción e iconos',
    author: 'Leonardo da Vinci',
    source: 'Wikimedia Commons / Museo del Louvre',
    license: 'Dominio público',
    wikimediaFile:
      'Mona Lisa, by Leonardo da Vinci, from C2RMF retouched.jpg',
  },
  {
    name: 'La joven de la perla',
    eraOrOrigin: '1665 · Arte universal',
    roleTag: 'Retrato célebre de Johannes Vermeer',
    category: 'Ficción e iconos',
    author: 'Johannes Vermeer',
    source: 'Wikimedia Commons / Mauritshuis',
    license: 'Dominio público',
    wikimediaFile:
      'Johannes Vermeer (1632-1675) - The Girl With The Pearl Earring (1665).jpg',
  },
  {
    name: 'Amelia Earhart',
    eraOrOrigin: '1897–1937 · Aviación',
    roleTag: 'Pionera de los vuelos transatlánticos',
    category: 'Ficción e iconos',
    author: 'Archivo histórico de aviación (1937)',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile:
      'Amelia Earhart standing under nose of her Lockheed Model 10-E Electra, small.jpg',
  },
  {
    name: 'Muhammad Ali',
    eraOrOrigin: '1942–2016 · Boxeo',
    roleTag: 'Campeón mundial de los pesos pesados',
    category: 'Ficción e iconos',
    author: 'Ira Rosenberg (1967)',
    source: 'Wikimedia Commons / Library of Congress',
    license: 'Dominio público',
    wikimediaFile: 'Muhammad Ali NYWTS.jpg',
  },
];

export const IMPOSTOR_CHARACTERS_CATALOG: readonly ImpostorCharacterEntry[] =
  RAW_IMPOSTOR_CHARACTERS.map((item, idx) => {
    const id = `fig-${String(idx + 1).padStart(2, '0')}`;
    return {
      id,
      name: item.name,
      eraOrOrigin: item.eraOrOrigin,
      roleTag: item.roleTag,
      category: item.category,
      author: item.author,
      source: item.source,
      license: item.license,
      wikimediaFile: item.wikimediaFile,
      imageUrl: buildWikimediaThumbUrl(item.wikimediaFile, 480),
      sourceUrl: buildWikimediaFilePageUrl(item.wikimediaFile),
      alt: `${item.name} — ${item.roleTag}`,
    };
  });

const CHARACTER_BY_ID_MAP = new Map<string, ImpostorCharacterEntry>(
  IMPOSTOR_CHARACTERS_CATALOG.map((item) => [item.id, item])
);

export function getImpostorCharacterById(
  id: string
): ImpostorCharacterEntry | undefined {
  return CHARACTER_BY_ID_MAP.get(id);
}
