/**
 * Catálogo común de 100 fotografías históricas reales y ampliamente reconocibles
 * para la Etapa 2 ("Asociación de imágenes y palabras") de StraikFailMusik.
 *
 * Todas las entradas apuntan a archivos verificados en Wikimedia Commons bajo
 * Dominio Público, CC0, CC BY o CC BY-SA, sirviendo miniaturas ligeras (640 px)
 * para garantizar carga rápida y bajo consumo de datos en móviles y navegadores antiguos.
 */

export type HistoricalPhotoCategory =
  | 'Espacio y astronomía'
  | 'Ciencia e invención'
  | 'Pioneros e ingeniería'
  | 'Historia y sociedad'
  | 'Música y cultura'
  | 'Arte, exploración y deporte';

export interface HistoricalPhotoEntry {
  id: string;
  title: string;
  year: string;
  category: HistoricalPhotoCategory;
  author: string;
  source: string;
  license: string;
  usageTerms: string;
  wikimediaFile: string;
  imageUrl: string;
  sourceUrl: string;
  alt: string;
}

interface RawHistoricalPhotoSpec {
  title: string;
  year: string;
  category: HistoricalPhotoCategory;
  author: string;
  source: string;
  license: string;
  wikimediaFile: string;
}

export function buildWikimediaThumbUrl(
  wikimediaFile: string,
  width = 640
): string {
  const normalized = wikimediaFile.replace(/ /g, '_');
  return `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(
    normalized
  )}?width=${width}`;
}

export function buildWikimediaFilePageUrl(wikimediaFile: string): string {
  const normalized = wikimediaFile.replace(/ /g, '_');
  return `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(
    normalized
  )}`;
}

function getUsageTermsForLicense(license: string): string {
  if (license.startsWith('Dominio público')) {
    return 'Libre uso, reproducción y adaptación sin restricciones de derechos de autor; se conserva crédito histórico.';
  }
  if (license === 'CC0 1.0') {
    return 'Dedicación al dominio público (CC0); libre reutilización sin restricciones.';
  }
  if (license.includes('BY-SA')) {
    return 'Reutilización permitida citando autoría, fuente y licencia, y compartiendo obras derivadas bajo licencia compatible.';
  }
  return 'Reutilización permitida citando autoría, fuente y licencia Creative Commons correspondiente.';
}

const RAW_HISTORICAL_PHOTOS: readonly RawHistoricalPhotoSpec[] = [
  // 1–16: Espacio y astronomía
  {
    title: 'Buzz Aldrin sobre la superficie lunar (Apolo 11)',
    year: '1969',
    category: 'Espacio y astronomía',
    author: 'Neil Armstrong (NASA)',
    source: 'Wikimedia Commons / NASA',
    license: 'Dominio público (NASA / Gobierno de EE. UU.)',
    wikimediaFile: 'Aldrin Apollo 11 original.jpg',
  },
  {
    title: 'Salida de la Tierra desde la órbita lunar (Earthrise)',
    year: '1968',
    category: 'Espacio y astronomía',
    author: 'William Anders (NASA, Apolo 8)',
    source: 'Wikimedia Commons / NASA',
    license: 'Dominio público (NASA / Gobierno de EE. UU.)',
    wikimediaFile: 'NASA-Apollo8-Dec24-Earthrise.jpg',
  },
  {
    title: 'La Canica Azul: la Tierra vista desde el Apolo 17',
    year: '1972',
    category: 'Espacio y astronomía',
    author: 'Tripulación del Apolo 17 (NASA)',
    source: 'Wikimedia Commons / NASA',
    license: 'Dominio público (NASA / Gobierno de EE. UU.)',
    wikimediaFile: 'The Blue Marble (remastered).jpg',
  },
  {
    title: 'Saludo junto a la bandera en el Mar de la Tranquilidad',
    year: '1969',
    category: 'Espacio y astronomía',
    author: 'Neil Armstrong (NASA)',
    source: 'Wikimedia Commons / NASA',
    license: 'Dominio público (NASA / Gobierno de EE. UU.)',
    wikimediaFile: 'Buzz salutes the U.S. Flag.jpg',
  },
  {
    title: 'Huella de bota lunar del Apolo 11',
    year: '1969',
    category: 'Espacio y astronomía',
    author: 'Buzz Aldrin (NASA)',
    source: 'Wikimedia Commons / NASA',
    license: 'Dominio público (NASA / Gobierno de EE. UU.)',
    wikimediaFile: 'Apollo 11 bootprint.jpg',
  },
  {
    title: 'Bruce McCandless flotando en el espacio sin amarre',
    year: '1984',
    category: 'Espacio y astronomía',
    author: 'Robert Gibson (NASA, STS-41-B)',
    source: 'Wikimedia Commons / NASA',
    license: 'Dominio público (NASA / Gobierno de EE. UU.)',
    wikimediaFile: 'Bruce McCandless II during EVA in 1984.jpg',
  },
  {
    title: 'Un punto azul pálido (Voyager 1)',
    year: '1990',
    category: 'Espacio y astronomía',
    author: 'NASA / JPL-Caltech (Voyager 1)',
    source: 'Wikimedia Commons / NASA',
    license: 'Dominio público (NASA / Gobierno de EE. UU.)',
    wikimediaFile: 'Pale Blue Dot.png',
  },
  {
    title: 'Pilares de la Creación en la Nebulosa del Águila',
    year: '2014',
    category: 'Espacio y astronomía',
    author: 'NASA / ESA / Hubble Heritage Team',
    source: 'Wikimedia Commons / NASA-ESA',
    license: 'Dominio público (NASA / STScI)',
    wikimediaFile:
      'Pillars of creation 2014 HST WFC3-UVIS full-res denoised.jpg',
  },
  {
    title: 'Campo Ultra Profundo del telescopio Hubble',
    year: '2004',
    category: 'Espacio y astronomía',
    author: 'NASA / ESA / S. Beckwith (STScI)',
    source: 'Wikimedia Commons / NASA-ESA',
    license: 'Dominio público (NASA / STScI)',
    wikimediaFile: 'Hubble ultra deep field.jpg',
  },
  {
    title: 'Despegue del cohete Saturno V en la misión Apolo 11',
    year: '1969',
    category: 'Espacio y astronomía',
    author: 'NASA (Kennedy Space Center)',
    source: 'Wikimedia Commons / NASA',
    license: 'Dominio público (NASA / Gobierno de EE. UU.)',
    wikimediaFile: 'Apollo 11 Launch - GPN-2000-000630.jpg',
  },
  {
    title: 'Módulo Lunar Eagle sobre la Luna',
    year: '1969',
    category: 'Espacio y astronomía',
    author: 'Michael Collins (NASA)',
    source: 'Wikimedia Commons / NASA',
    license: 'Dominio público (NASA / Gobierno de EE. UU.)',
    wikimediaFile: 'Apollo 11 Lunar Lander - 5927 NASA.jpg',
  },
  {
    title: 'Eugene Cernan conduciendo el rover lunar (Apolo 17)',
    year: '1972',
    category: 'Espacio y astronomía',
    author: 'Harrison Schmitt (NASA)',
    source: 'Wikimedia Commons / NASA',
    license: 'Dominio público (NASA / Gobierno de EE. UU.)',
    wikimediaFile: 'Apollo 17 Cernan on moon.jpg',
  },
  {
    title: 'Primer lanzamiento del transbordador espacial Columbia',
    year: '1981',
    category: 'Espacio y astronomía',
    author: 'NASA (STS-1)',
    source: 'Wikimedia Commons / NASA',
    license: 'Dominio público (NASA / Gobierno de EE. UU.)',
    wikimediaFile: 'Space Shuttle Columbia launching.jpg',
  },
  {
    title: 'Saturno y sus anillos durante el equinoccio (Cassini)',
    year: '2009',
    category: 'Espacio y astronomía',
    author: 'NASA / JPL / Space Science Institute',
    source: 'Wikimedia Commons / NASA',
    license: 'Dominio público (NASA / JPL)',
    wikimediaFile: 'Saturn during Equinox.jpg',
  },
  {
    title: 'Galaxia del Remolino (M51) captada por el Hubble',
    year: '2005',
    category: 'Espacio y astronomía',
    author: 'NASA / ESA / S. Beckwith y Hubble Heritage Team',
    source: 'Wikimedia Commons / ESA-Hubble',
    license: 'CC BY-SA 4.0',
    wikimediaFile: 'Whirlpool Galaxy.jpg',
  },
  {
    title: 'Satélite Sputnik 1 durante su ensamblaje',
    year: '1957',
    category: 'Espacio y astronomía',
    author: 'Archivo espacial soviético / NASA',
    source: 'Wikimedia Commons / NASA',
    license: 'Dominio público',
    wikimediaFile: 'Sputnik asm.jpg',
  },

  // 17–31: Ciencia e invención
  {
    title: 'Sonda interestelar Voyager en cámara de pruebas',
    year: '1977',
    category: 'Ciencia e invención',
    author: 'NASA / JPL',
    source: 'Wikimedia Commons / NASA',
    license: 'Dominio público (NASA / JPL)',
    wikimediaFile: 'Voyager spacecraft.jpg',
  },
  {
    title: 'Retrato de Albert Einstein en Viena',
    year: '1921',
    category: 'Ciencia e invención',
    author: 'Ferdinand Schmutzer',
    source: 'Wikimedia Commons',
    license: 'Dominio público (Pre-1929)',
    wikimediaFile: 'Einstein 1921 by F Schmutzer - restoration.jpg',
  },
  {
    title: 'V Conferencia Solvay de Física en Bruselas',
    year: '1927',
    category: 'Ciencia e invención',
    author: 'Benjamin Couprie',
    source: 'Wikimedia Commons / Institut International de Physique Solvay',
    license: 'Dominio público',
    wikimediaFile: 'Solvay conference 1927.jpg',
  },
  {
    title: 'Marie Curie en su laboratorio de París',
    year: 'c. 1920',
    category: 'Ciencia e invención',
    author: 'Henri Manuel / Archivo histórico',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: 'Marie Curie c. 1920s.jpg',
  },
  {
    title: 'Nikola Tesla leyendo entre descargas en Colorado Springs',
    year: '1899',
    category: 'Ciencia e invención',
    author: 'Dickenson V. Alley (Wellcome Collection)',
    source: 'Wikimedia Commons / Wellcome Collection',
    license: 'Dominio público (Pre-1929)',
    wikimediaFile: 'Nikola Tesla, with his equipment Wellcome M0014782.jpg',
  },
  {
    title: 'Retrato fotográfico de Charles Darwin',
    year: '1874',
    category: 'Ciencia e invención',
    author: 'Elliott & Fry',
    source: 'Wikimedia Commons',
    license: 'Dominio público (Pre-1929)',
    wikimediaFile: 'Charles Darwin seated crop.jpg',
  },
  {
    title: 'Retrato juvenil de Alan Turing',
    year: '1928',
    category: 'Ciencia e invención',
    author: 'Fotógrafo anónimo (Sherborne School)',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: 'Alan Turing Aged 16.jpg',
  },
  {
    title: 'Thomas Alva Edison en su estudio',
    year: 'c. 1922',
    category: 'Ciencia e invención',
    author: 'Louis Bachrach (Library of Congress)',
    source: 'Wikimedia Commons / Library of Congress',
    license: 'Dominio público (Pre-1929)',
    wikimediaFile: 'Thomas Edison2.jpg',
  },
  {
    title: 'Margaret Hamilton junto al código impreso del programa Apolo',
    year: '1969',
    category: 'Ciencia e invención',
    author: 'Daphne Weld Nichols / MIT Instrumentation Lab (NASA)',
    source: 'Wikimedia Commons / NASA',
    license: 'Dominio público (NASA)',
    wikimediaFile: 'Margaret Hamilton - restoration.jpg',
  },
  {
    title: 'Katherine Johnson en el Centro de Investigación Langley',
    year: '1983',
    category: 'Ciencia e invención',
    author: 'NASA Langley Research Center',
    source: 'Wikimedia Commons / NASA',
    license: 'Dominio público (NASA / Gobierno de EE. UU.)',
    wikimediaFile: 'Katherine Johnson 1983.jpg',
  },
  {
    title: 'Grace Hopper frente a la consola del computador UNIVAC',
    year: '1960',
    category: 'Ciencia e invención',
    author: 'Archivo histórico Smithsonian / Lynn Gilbert',
    source: 'Wikimedia Commons',
    license: 'CC BY 2.0',
    wikimediaFile: 'Grace Hopper and UNIVAC.jpg',
  },
  {
    title: 'Retrato de Rosalind Franklin',
    year: 'c. 1955',
    category: 'Ciencia e invención',
    author: 'MRC Laboratory of Molecular Biology / Archivo Wikimedia',
    source: 'Wikimedia Commons',
    license: 'CC BY-SA 4.0',
    wikimediaFile: 'Rosalind Franklin.jpg',
  },
  {
    title: 'Daguerrotipo de Ada Lovelace',
    year: '1843',
    category: 'Ciencia e invención',
    author: 'Antoine Claudet',
    source: 'Wikimedia Commons',
    license: 'Dominio público (Siglo XIX)',
    wikimediaFile: 'Ada Lovelace daguerreotype by Antoine Claudet 1843.jpg',
  },
  {
    title: 'Programadoras operando el computador ENIAC',
    year: '1946',
    category: 'Ciencia e invención',
    author: 'Ejército de los Estados Unidos (U.S. Army Photo)',
    source: 'Wikimedia Commons / U.S. Army',
    license: 'CC BY-SA 3.0',
    wikimediaFile: 'ENIAC Penn1.jpg',
  },
  {
    title: 'El primer «bug» informático anotado en cuaderno',
    year: '1947',
    category: 'Ciencia e invención',
    author: 'Equipo Mark II / Naval Surface Warfare Center',
    source: 'Wikimedia Commons / U.S. Navy',
    license: 'Dominio público (Gobierno de EE. UU.)',
    wikimediaFile: 'First Computer Bug, 1947.jpg',
  },

  // 32–48: Pioneros de la fotografía, aviación e ingeniería
  {
    title: 'Vista desde la ventana en Le Gras (primera fotografía permanente)',
    year: '1826',
    category: 'Pioneros e ingeniería',
    author: 'Joseph Nicéphore Niépce',
    source: 'Wikimedia Commons / Harry Ransom Center',
    license: 'Dominio público (Siglo XIX)',
    wikimediaFile:
      'View from the Window at Le Gras, Joseph Nicéphore Niépce.jpg',
  },
  {
    title: 'Boulevard du Temple en París (primer humano fotografiado)',
    year: '1838',
    category: 'Pioneros e ingeniería',
    author: 'Louis Daguerre',
    source: 'Wikimedia Commons',
    license: 'Dominio público (Siglo XIX)',
    wikimediaFile: 'Boulevard du Temple by Daguerre.jpg',
  },
  {
    title: 'El caballo en movimiento (cronofotografía)',
    year: '1878',
    category: 'Pioneros e ingeniería',
    author: 'Eadweard Muybridge',
    source: 'Wikimedia Commons / Library of Congress',
    license: 'Dominio público (Siglo XIX)',
    wikimediaFile: 'The Horse in Motion.jpg',
  },
  {
    title: 'Primer vuelo motorizado de los hermanos Wright',
    year: '1903',
    category: 'Pioneros e ingeniería',
    author: 'John T. Daniels',
    source: 'Wikimedia Commons / Library of Congress',
    license: 'Dominio público (Pre-1929)',
    wikimediaFile: 'Wright First Flight 1903Dec17 (full restore 115).jpg',
  },
  {
    title: 'El avión Spirit of St. Louis de Charles Lindbergh',
    year: '1927',
    category: 'Pioneros e ingeniería',
    author: 'Fotógrafo de prensa (Archivo EE. UU.)',
    source: 'Wikimedia Commons',
    license: 'Dominio público (Pre-1929)',
    wikimediaFile: 'Spirit of St. Louis.jpg',
  },
  {
    title: 'Amelia Earhart bajo el morro de su Lockheed Electra',
    year: '1937',
    category: 'Pioneros e ingeniería',
    author: 'Archivo histórico de aviación',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile:
      'Amelia Earhart standing under nose of her Lockheed Model 10-E Electra, small.jpg',
  },
  {
    title: 'Desastre del dirigible Hindenburg en Lakehurst',
    year: '1937',
    category: 'Pioneros e ingeniería',
    author: 'Gus Pasquarella / Archivo U.S. Navy',
    source: 'Wikimedia Commons / NARA',
    license: 'Dominio público',
    wikimediaFile: 'Hindenburg disaster.jpg',
  },
  {
    title: 'Descarrilamiento del tren en la estación de Montparnasse',
    year: '1895',
    category: 'Pioneros e ingeniería',
    author: 'Studio Lévy & Fils',
    source: 'Wikimedia Commons',
    license: 'Dominio público (Siglo XIX)',
    wikimediaFile: 'Train wreck at Montparnasse 1895.jpg',
  },
  {
    title: 'El RMS Titanic zarpando de Southampton',
    year: '1912',
    category: 'Pioneros e ingeniería',
    author: 'Francis Godolphin Osbourne Stuart',
    source: 'Wikimedia Commons',
    license: 'Dominio público (Pre-1929)',
    wikimediaFile: 'RMS Titanic 3.jpg',
  },
  {
    title: 'Iceberg fotografiado en la ruta del Titanic',
    year: '1912',
    category: 'Pioneros e ingeniería',
    author: 'Stephan Rehorek (SS Prinz Adalbert)',
    source: 'Wikimedia Commons',
    license: 'Dominio público (Pre-1929)',
    wikimediaFile: 'Titanic iceberg.jpg',
  },
  {
    title: 'Construcción de la Torre Eiffel: primeros pilares',
    year: '1888',
    category: 'Pioneros e ingeniería',
    author: 'Louis-Émile Durandelle',
    source: 'Wikimedia Commons',
    license: 'Dominio público (Siglo XIX)',
    wikimediaFile: 'Construction tour eiffel4.JPG',
  },
  {
    title: 'Construcción de la Torre Eiffel: tramo superior',
    year: '1888',
    category: 'Pioneros e ingeniería',
    author: 'Louis-Émile Durandelle',
    source: 'Wikimedia Commons',
    license: 'Dominio público (Siglo XIX)',
    wikimediaFile: 'Construction tour eiffel7.JPG',
  },
  {
    title: 'Obras de excavación del Canal de Panamá',
    year: '1907',
    category: 'Pioneros e ingeniería',
    author: 'Ernest Hallen (Isthmian Canal Commission)',
    source: 'Wikimedia Commons / Library of Congress',
    license: 'Dominio público (Pre-1929)',
    wikimediaFile: 'Panama Canal under construction, 1907.jpg',
  },
  {
    title: 'Mecánico ajustando una bomba de vapor',
    year: '1920',
    category: 'Pioneros e ingeniería',
    author: 'Lewis Hine',
    source: 'Wikimedia Commons / U.S. National Archives',
    license: 'Dominio público (Pre-1929)',
    wikimediaFile: 'Lewis Hine Power house mechanic working on steam pump.jpg',
  },
  {
    title: 'El edificio Flatiron de Nueva York al crepúsculo',
    year: '1904',
    category: 'Pioneros e ingeniería',
    author: 'Edward Steichen',
    source: 'Wikimedia Commons / Metropolitan Museum of Art',
    license: 'Dominio público (Pre-1929)',
    wikimediaFile: 'Steichen flatiron.jpg',
  },
  {
    title: 'Encuentro del ferrocarril transcontinental (Clavo de Oro)',
    year: '1869',
    category: 'Pioneros e ingeniería',
    author: 'Andrew J. Russell',
    source: 'Wikimedia Commons / Library of Congress',
    license: 'Dominio público (Siglo XIX)',
    wikimediaFile:
      'East and West Shaking hands at the laying of last rail Union Pacific Railroad - Restoration.jpg',
  },
  {
    title: 'San Francisco en ruinas tras el terremoto e incendio',
    year: '1906',
    category: 'Pioneros e ingeniería',
    author: 'George R. Lawrence',
    source: 'Wikimedia Commons / Library of Congress',
    license: 'Dominio público (Pre-1929)',
    wikimediaFile: 'San Francisco in ruin edit2.jpg',
  },

  // 49–67: Historia y sociedad
  {
    title: 'Madre migrante durante la Gran Depresión',
    year: '1936',
    category: 'Historia y sociedad',
    author: 'Dorothea Lange (Farm Security Administration)',
    source: 'Wikimedia Commons / Library of Congress',
    license: 'Dominio público (FSA / Gobierno de EE. UU.)',
    wikimediaFile: 'Lange-MigrantMother02.jpg',
  },
  {
    title: 'American Gothic en Washington D. C. (Ella Watson)',
    year: '1942',
    category: 'Historia y sociedad',
    author: 'Gordon Parks (Farm Security Administration)',
    source: 'Wikimedia Commons / Library of Congress',
    license: 'Dominio público (FSA / Gobierno de EE. UU.)',
    wikimediaFile: 'Gordon Parks - American Gothic.jpg',
  },
  {
    title: 'Familia huyendo de una tormenta de polvo en Oklahoma',
    year: '1936',
    category: 'Historia y sociedad',
    author: 'Arthur Rothstein (Farm Security Administration)',
    source: 'Wikimedia Commons / Library of Congress',
    license: 'Dominio público (FSA / Gobierno de EE. UU.)',
    wikimediaFile:
      'Farmer walking in dust storm Cimarron County Oklahoma2.jpg',
  },
  {
    title: 'Alzando la bandera en el monte Suribachi, Iwo Jima',
    year: '1945',
    category: 'Historia y sociedad',
    author: 'Joe Rosenthal (Associated Press / U.S. National Archives)',
    source: 'Wikimedia Commons / NARA',
    license: 'Dominio público',
    wikimediaFile: 'Raising the Flag on Iwo Jima, larger - edit1.jpg',
  },
  {
    title: 'Desembarco de Normandía en la playa de Omaha',
    year: '1944',
    category: 'Historia y sociedad',
    author: 'Robert F. Sargent (U.S. Coast Guard)',
    source: 'Wikimedia Commons / U.S. Coast Guard',
    license: 'Dominio público (Gobierno de EE. UU.)',
    wikimediaFile: 'Into the Jaws of Death 23-0455M edit.jpg',
  },
  {
    title: 'Celebración del final de la guerra en Times Square',
    year: '1945',
    category: 'Historia y sociedad',
    author: 'Victor Jorgensen (U.S. Navy)',
    source: 'Wikimedia Commons / U.S. National Archives',
    license: 'Dominio público (Gobierno de EE. UU.)',
    wikimediaFile: 'Kissing the War Goodbye.jpg',
  },
  {
    title: 'Bandera sobre el edificio del Reichstag en Berlín',
    year: '1945',
    category: 'Historia y sociedad',
    author: 'Yevgeny Khaldei (TASS)',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: 'Raising a flag over the Reichstag - Restoration.jpg',
  },
  {
    title: 'La catedral de San Pablo en pie entre el humo del Blitz',
    year: '1940',
    category: 'Historia y sociedad',
    author: 'Herbert Mason (Daily Mail)',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: "St Paul's Survives.jpg",
  },
  {
    title: 'Churchill, Roosevelt y Stalin en la Conferencia de Yalta',
    year: '1945',
    category: 'Historia y sociedad',
    author: 'U.S. Army Signal Corps',
    source: 'Wikimedia Commons / NARA',
    license: 'Dominio público (Gobierno de EE. UU.)',
    wikimediaFile: 'Yalta Conference (Churchill, Roosevelt, Stalin) (B&W).jpg',
  },
  {
    title: 'Primera detonación nuclear de prueba (Trinity)',
    year: '1945',
    category: 'Historia y sociedad',
    author: 'Berlyn Brixner (Proyecto Manhattan / Gobierno de EE. UU.)',
    source: 'Wikimedia Commons / Los Alamos National Laboratory',
    license: 'Dominio público (Gobierno de EE. UU.)',
    wikimediaFile: 'Trinity Detonation T&B.jpg',
  },
  {
    title: 'Columna de agua en la prueba submarina Baker (atolón Bikini)',
    year: '1946',
    category: 'Historia y sociedad',
    author: 'Departamento de Defensa de los Estados Unidos',
    source: 'Wikimedia Commons / U.S. DoD',
    license: 'Dominio público (Gobierno de EE. UU.)',
    wikimediaFile: 'Operation Crossroads Baker Edit.jpg',
  },
  {
    title: 'Nube sobre Nagasaki vista desde el aire',
    year: '1945',
    category: 'Historia y sociedad',
    author: 'Charles Levy (U.S. Army Air Forces)',
    source: 'Wikimedia Commons / NARA',
    license: 'Dominio público (Gobierno de EE. UU.)',
    wikimediaFile: 'Nagasakibomb.jpg',
  },
  {
    title: 'Martin Luther King Jr. en la Marcha sobre Washington',
    year: '1963',
    category: 'Historia y sociedad',
    author: 'Rowland Scherman (U.S. Information Agency)',
    source: 'Wikimedia Commons / NARA',
    license: 'Dominio público (Gobierno de EE. UU.)',
    wikimediaFile: 'Martin Luther King - March on Washington.jpg',
  },
  {
    title: 'Mahatma Gandhi hilando junto a su rueca',
    year: '1946',
    category: 'Historia y sociedad',
    author: 'Archivo histórico de la India / Wikimedia Commons',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: 'Gandhi spinning.jpg',
  },
  {
    title: 'Desfile sufragista por la Quinta Avenida de Nueva York',
    year: '1917',
    category: 'Historia y sociedad',
    author: 'Fotógrafo de prensa (Library of Congress)',
    source: 'Wikimedia Commons / Library of Congress',
    license: 'Dominio público (Pre-1929)',
    wikimediaFile: 'Suffragists Parade Down Fifth Avenue, 1917.JPG',
  },
  {
    title: 'Ciudadanos sobre el Muro de Berlín en la Puerta de Brandeburgo',
    year: '1989',
    category: 'Historia y sociedad',
    author: 'Lear 21 (Archivo Wikimedia Commons)',
    source: 'Wikimedia Commons',
    license: 'CC BY-SA 3.0',
    wikimediaFile:
      'West and East Germans at the Brandenburg Gate in 1989.jpg',
  },
  {
    title: 'Retrato al colodión de Abraham Lincoln',
    year: '1863',
    category: 'Historia y sociedad',
    author: 'Alexander Gardner',
    source: 'Wikimedia Commons / Library of Congress',
    license: 'Dominio público (Siglo XIX)',
    wikimediaFile: 'Abraham Lincoln O-77 matte collodion print.jpg',
  },
  {
    title: 'Retrato de Frederick Douglass',
    year: 'c. 1879',
    category: 'Historia y sociedad',
    author: 'George Kendall Warren',
    source: 'Wikimedia Commons / National Portrait Gallery',
    license: 'Dominio público (Siglo XIX)',
    wikimediaFile: 'Frederick Douglass (circa 1879).jpg',
  },
  {
    title: 'Retrato de Harriet Tubman',
    year: 'c. 1885',
    category: 'Historia y sociedad',
    author: 'Horatio Seymour Squyer',
    source: 'Wikimedia Commons / National Portrait Gallery',
    license: 'Dominio público (Siglo XIX)',
    wikimediaFile: 'Harriet Tubman by Squyer, NPG, c1885.jpg',
  },

  // 68–85: Música y cultura
  {
    title: 'Louis Armstrong con su trompeta',
    year: '1953',
    category: 'Música y cultura',
    author: 'World Telegram & Sun (Library of Congress)',
    source: 'Wikimedia Commons / Library of Congress',
    license: 'Dominio público',
    wikimediaFile: 'Louis Armstrong restored.jpg',
  },
  {
    title: 'Billie Holiday cantando en el club Downbeat de Nueva York',
    year: '1947',
    category: 'Música y cultura',
    author: 'William P. Gottlieb',
    source: 'Wikimedia Commons / Library of Congress (Colección Gottlieb)',
    license: 'Dominio público (Colección Gottlieb)',
    wikimediaFile: 'Billie Holiday 0001 original.jpg',
  },
  {
    title: 'Miles Davis en sesión de estudio',
    year: 'c. 1955',
    category: 'Música y cultura',
    author: 'Tom Palumbo',
    source: 'Wikimedia Commons',
    license: 'CC BY-SA 2.0',
    wikimediaFile: 'Miles Davis by Palumbo cropped.jpg',
  },
  {
    title: 'Duke Ellington dirigiendo desde el piano',
    year: '1965',
    category: 'Música y cultura',
    author: 'Fotografía promocional sin registro de copyright',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: 'Duke Ellington - publicity.JPG',
  },
  {
    title: 'Ella Fitzgerald frente al micrófono',
    year: '1940',
    category: 'Música y cultura',
    author: 'Carl Van Vechten',
    source: 'Wikimedia Commons / Library of Congress',
    license: 'Dominio público',
    wikimediaFile: 'Ella Fitzgerald 1940.jpg',
  },
  {
    title: 'John Coltrane tocando el saxofón en Ámsterdam',
    year: '1963',
    category: 'Música y cultura',
    author: 'Hugo van Gelderen (Anefo / Nationaal Archief)',
    source: 'Wikimedia Commons / Nationaal Archief',
    license: 'CC0 1.0',
    wikimediaFile: 'John Coltrane in 1963.jpg',
  },
  {
    title: 'Woody Guthrie con su guitarra en Nueva York',
    year: '1943',
    category: 'Música y cultura',
    author: 'Al Aumuller (New York World-Telegram)',
    source: 'Wikimedia Commons / Library of Congress',
    license: 'Dominio público',
    wikimediaFile: 'Woody Guthrie 2.jpg',
  },
  {
    title: 'Elvis Presley promocionando «Jailhouse Rock»',
    year: '1957',
    category: 'Música y cultura',
    author: 'Metro-Goldwyn-Mayer (foto promocional)',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: 'Elvis Presley promoting Jailhouse Rock.jpg',
  },
  {
    title: 'Llegada de The Beatles al aeropuerto JFK de Nueva York',
    year: '1964',
    category: 'Música y cultura',
    author: 'United Press International (Library of Congress)',
    source: 'Wikimedia Commons / Library of Congress',
    license: 'Dominio público',
    wikimediaFile: 'The Beatles arrive at JFK Airport.jpg',
  },
  {
    title: 'Multitud y escenario principal del Festival de Woodstock',
    year: '1969',
    category: 'Música y cultura',
    author: 'Derek Redmond y Paul Campbell',
    source: 'Wikimedia Commons',
    license: 'CC BY-SA 3.0',
    wikimediaFile: 'Woodstock redmond stage.JPG',
  },
  {
    title: 'Jimi Hendrix actuando en televisión holandesa',
    year: '1967',
    category: 'Música y cultura',
    author: 'VPRO / Archivo Beeld en Geluid',
    source: 'Wikimedia Commons / Open Beelden',
    license: 'CC BY-SA 3.0 nl',
    wikimediaFile: 'Jimi Hendrix 1967.png',
  },
  {
    title: 'Janis Joplin cantando en directo',
    year: '1970',
    category: 'Música y cultura',
    author: 'Fotografía promocional sin registro de copyright',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: 'Janis Joplin 1970.JPG',
  },
  {
    title: 'Bob Dylan con guitarra y armónica en Washington',
    year: '1963',
    category: 'Música y cultura',
    author: 'Rowland Scherman (U.S. Information Agency)',
    source: 'Wikimedia Commons / NARA',
    license: 'Dominio público (Gobierno de EE. UU.)',
    wikimediaFile: 'Bob Dylan 1963.jpg',
  },
  {
    title: 'Retrato de Aretha Franklin en 1968',
    year: '1968',
    category: 'Música y cultura',
    author: 'Atlantic Records (fotografía promocional)',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: 'Aretha Franklin 1968.jpg',
  },
  {
    title: 'Nina Simone en actuación de 1965',
    year: '1965',
    category: 'Música y cultura',
    author: 'Ron Kroon (Anefo / Nationaal Archief)',
    source: 'Wikimedia Commons / Nationaal Archief',
    license: 'CC0 1.0',
    wikimediaFile: 'Nina Simone 1965 - restoration1.jpg',
  },
  {
    title: 'Ray Charles al piano de cola',
    year: '1969',
    category: 'Música y cultura',
    author: 'Fotografía promocional de estudio',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: 'Ray Charles classic piano pose.jpg',
  },
  {
    title: 'Chuck Berry tocando su guitarra eléctrica',
    year: '1957',
    category: 'Música y cultura',
    author: 'Chess Records (foto promocional)',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: 'Chuck Berry 1957.jpg',
  },
  {
    title: 'Freddie Mercury en directo con Queen en New Haven',
    year: '1977',
    category: 'Música y cultura',
    author: 'Carl Lender',
    source: 'Wikimedia Commons',
    license: 'CC BY-SA 3.0',
    wikimediaFile:
      'Freddie Mercury performing in New Haven, CT, November 1977.jpg',
  },

  // 86–100: Arte, cine, literatura, exploración, naturaleza y deporte
  {
    title: 'Retrato clásico de Charlie Chaplin',
    year: 'c. 1920',
    category: 'Arte, exploración y deporte',
    author: 'P. D. Strauss / Estudio fotográfico',
    source: 'Wikimedia Commons',
    license: 'Dominio público (Pre-1929)',
    wikimediaFile: 'Charlie Chaplin portrait.jpg',
  },
  {
    title: 'Retrato fotográfico de Audrey Hepburn',
    year: '1956',
    category: 'Arte, exploración y deporte',
    author: 'Paramount Pictures (foto promocional)',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: 'Audrey Hepburn 1956.jpg',
  },
  {
    title: 'Retrato de Frida Kahlo por su padre Guillermo Kahlo',
    year: '1932',
    category: 'Arte, exploración y deporte',
    author: 'Guillermo Kahlo',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: 'Frida Kahlo, by Guillermo Kahlo.jpg',
  },
  {
    title: 'Retrato de Salvador Dalí en Nueva York',
    year: '1965',
    category: 'Arte, exploración y deporte',
    author: 'Roger Higgins (New York World-Telegram)',
    source: 'Wikimedia Commons / Library of Congress',
    license: 'Dominio público',
    wikimediaFile: 'Salvador Dali NYWTS.jpg',
  },
  {
    title: 'Pablo Picasso en su estudio de Montmartre',
    year: '1908',
    category: 'Arte, exploración y deporte',
    author: 'Fotógrafo anónimo (París)',
    source: 'Wikimedia Commons',
    license: 'Dominio público (Pre-1929)',
    wikimediaFile: 'Pablo picasso 1.jpg',
  },
  {
    title: 'Retrato de Claude Monet en el estudio de Nadar',
    year: '1899',
    category: 'Arte, exploración y deporte',
    author: 'Nadar (Gaspard-Félix Tournachon)',
    source: 'Wikimedia Commons',
    license: 'Dominio público (Siglo XIX)',
    wikimediaFile: 'Claude Monet 1899 Nadar crop.jpg',
  },
  {
    title: 'Retrato de Mark Twain en estudio',
    year: '1907',
    category: 'Arte, exploración y deporte',
    author: 'A. F. Bradley',
    source: 'Wikimedia Commons / Library of Congress',
    license: 'Dominio público (Pre-1929)',
    wikimediaFile: 'Mark Twain by AF Bradley.jpg',
  },
  {
    title: 'Retrato de Virginia Woolf a los veinte años',
    year: '1902',
    category: 'Arte, exploración y deporte',
    author: 'George Charles Beresford',
    source: 'Wikimedia Commons / National Portrait Gallery',
    license: 'Dominio público (Pre-1929)',
    wikimediaFile:
      'George Charles Beresford - Virginia Woolf in 1902 - Restoration.jpg',
  },
  {
    title: 'Retrato de Ernest Hemingway',
    year: '1939',
    category: 'Arte, exploración y deporte',
    author: 'Lloyd Arnold (Foto promocional Scribner)',
    source: 'Wikimedia Commons',
    license: 'Dominio público',
    wikimediaFile: 'ErnestHemingway.jpg',
  },
  {
    title: 'Daguerrotipo de Edgar Allan Poe',
    year: '1848',
    category: 'Arte, exploración y deporte',
    author: 'W. S. Hartshorn',
    source: 'Wikimedia Commons',
    license: 'Dominio público (Siglo XIX)',
    wikimediaFile: 'Edgar Allan Poe daguerreotype crop.png',
  },
  {
    title: 'El velero Endurance atrapado en el hielo de la Antártida',
    year: '1915',
    category: 'Arte, exploración y deporte',
    author: 'Frank Hurley (Expedición Shackleton)',
    source: 'Wikimedia Commons / State Library of New South Wales',
    license: 'Dominio público (Pre-1929)',
    wikimediaFile: 'Endurance trapped in pack ice.jpg',
  },
  {
    title: 'Machu Picchu antes de la limpieza arqueológica de 1912',
    year: '1912',
    category: 'Arte, exploración y deporte',
    author: 'Hiram Bingham III',
    source: 'Wikimedia Commons / National Geographic Archive',
    license: 'CC BY 2.0',
    wikimediaFile: 'Before Machu Picchu.jpg',
  },
  {
    title: 'La cordillera Teton y el río Snake en Wyoming',
    year: '1942',
    category: 'Arte, exploración y deporte',
    author: 'Ansel Adams (National Park Service)',
    source: 'Wikimedia Commons / U.S. National Archives',
    license: 'Dominio público (Gobierno de EE. UU.)',
    wikimediaFile: 'Adams The Tetons and the Snake River.jpg',
  },
  {
    title: 'Erupción volcánica del monte Santa Helena',
    year: '1980',
    category: 'Arte, exploración y deporte',
    author: 'Austin Post (U.S. Geological Survey)',
    source: 'Wikimedia Commons / USGS',
    license: 'Dominio público (Gobierno de EE. UU.)',
    wikimediaFile: 'MSH80 eruption mount st helens 05-18-80.jpg',
  },
  {
    title: 'Retrato de Muhammad Ali en Nueva York',
    year: '1967',
    category: 'Arte, exploración y deporte',
    author: 'Ira Rosenberg (New York World-Telegram)',
    source: 'Wikimedia Commons / Library of Congress',
    license: 'Dominio público',
    wikimediaFile: 'Muhammad Ali NYWTS.jpg',
  },
];

export const HISTORICAL_PHOTOS_CATALOG: readonly HistoricalPhotoEntry[] =
  RAW_HISTORICAL_PHOTOS.map((item, idx) => {
    const id = `hist-${String(idx + 1).padStart(3, '0')}`;
    return {
      id,
      title: item.title,
      year: item.year,
      category: item.category,
      author: item.author,
      source: item.source,
      license: item.license,
      usageTerms: getUsageTermsForLicense(item.license),
      wikimediaFile: item.wikimediaFile,
      imageUrl: buildWikimediaThumbUrl(item.wikimediaFile, 640),
      sourceUrl: buildWikimediaFilePageUrl(item.wikimediaFile),
      alt: `${item.title} (${item.year}) — ${item.author}`,
    };
  });

const PHOTO_BY_ID_MAP = new Map<string, HistoricalPhotoEntry>(
  HISTORICAL_PHOTOS_CATALOG.map((photo) => [photo.id, photo])
);

export function getHistoricalPhotoById(
  id: string
): HistoricalPhotoEntry | undefined {
  return PHOTO_BY_ID_MAP.get(id);
}
