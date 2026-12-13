export interface CategoryNode {
  id: string;
  label: string;
  icon: string;
  noLevel?: true;
  searchKeywords?: readonly string[];
  children?: readonly CategoryNode[];
}

export interface FlattenedCategoryItem {
  id: string;
  label: string;
  icon: string;
  noLevel: boolean;
  isAnyBranch: boolean;
  branchId: string | null;
  parentId: string | null;
  branchPath: string[];
  pathIds: string[];
  hasChildren: boolean;
  searchText: string;
}

export interface ResolvedDisciplineDisplay {
  id: string;
  label: string;
  icon: string;
  noLevel: boolean;
  isAnyBranch: boolean;
  branchPath: string[];
}

export const ANY_BRANCH_PREFIX = 'any-' as const;

export function makeAnyBranchId(branchId: string): string {
  return `${ANY_BRANCH_PREFIX}${branchId}`;
}

export function isAnyBranchId(id: string): boolean {
  return id.startsWith(ANY_BRANCH_PREFIX) && id.length > ANY_BRANCH_PREFIX.length;
}

export function getBranchIdFromAnyId(id: string): string | null {
  return isAnyBranchId(id) ? id.slice(ANY_BRANCH_PREFIX.length) : null;
}

export function formatAnyBranchLabel(branchLabel: string): string {
  return `Cualquiera en ${branchLabel}`;
}

export const CATEGORIES_TREE: readonly CategoryNode[] = [
  {
    id: 'musica',
    label: 'Música',
    icon: '🎵',
    searchKeywords: ['banda', 'grupo', 'ensayo', 'concierto', 'instrumento', 'jam'],
    children: [
      {
        id: 'musica-guitarra',
        label: 'Guitarra',
        icon: '🎸',
        searchKeywords: ['acustica', 'electrica', 'española', 'clasica', 'riff'],
      },
      {
        id: 'musica-bajo',
        label: 'Bajo',
        icon: '🎸',
        searchKeywords: ['bajista', 'contrabajo', 'groove', 'slap'],
      },
      {
        id: 'musica-bateria',
        label: 'Batería y percusión',
        icon: '🥁',
        searchKeywords: ['baterista', 'cajon', 'ritmo', 'percusionista', 'congas'],
      },
      {
        id: 'musica-piano',
        label: 'Piano / Teclados',
        icon: '🎹',
        searchKeywords: ['teclista', 'pianista', 'organo', 'synth'],
      },
      {
        id: 'musica-viento',
        label: 'Viento (Saxo / Trompeta / Flauta)',
        icon: '🎷',
        searchKeywords: ['saxofon', 'trombon', 'clarinete', 'metales', 'viento'],
      },
      {
        id: 'musica-cuerda',
        label: 'Cuerda frotada (Violín / Chelo)',
        icon: '🎻',
        searchKeywords: ['violin', 'viola', 'violonchelo', 'orquesta', 'camara'],
      },
      {
        id: 'musica-canto-coro',
        label: 'Canto / Coro',
        icon: '🎤',
        searchKeywords: ['cantante', 'voz', 'vocalista', 'coros'],
        children: [
          {
            id: 'musica-canto-solista',
            label: 'Canto solista',
            icon: '🎤',
            searchKeywords: ['cantante', 'voz principal', 'vocalista', 'lirico', 'moderno'],
          },
          {
            id: 'musica-coro',
            label: 'Coro / Armonías vocales',
            icon: '🎶',
            searchKeywords: ['coral', 'a capella', 'polifonia', 'coros'],
          },
          {
            id: 'musica-rap-freestyle',
            label: 'Rap / Freestyle / Beatbox',
            icon: '🎙️',
            searchKeywords: ['mc', 'hip hop', 'rimas', 'trap', 'urbano'],
          },
        ],
      },
      {
        id: 'musica-produccion-mezcla',
        label: 'Producción / Mezcla',
        icon: '🎛️',
        searchKeywords: ['estudio', 'daw', 'ableton', 'fl studio', 'logic', 'audio'],
        children: [
          {
            id: 'musica-produccion-musical',
            label: 'Producción musical / Beatmaking',
            icon: '🎛️',
            searchKeywords: ['productor', 'beats', 'bases', 'home studio'],
          },
          {
            id: 'musica-mezcla-mastering',
            label: 'Mezcla y mastering',
            icon: '🎚️',
            searchKeywords: ['tecnico sonido', 'ingenieria', 'mesa de mezclas', 'audio'],
          },
          {
            id: 'musica-sintetizadores',
            label: 'Sintetizadores / Electrónica live',
            icon: '🎹',
            searchKeywords: ['modular', 'drum machine', 'live set', 'electronica'],
          },
          {
            id: 'musica-composicion',
            label: 'Composición / Arreglos',
            icon: '🎼',
            searchKeywords: ['letrista', 'songwriter', 'partitura', 'banda sonora'],
          },
        ],
      },
      {
        id: 'musica-dj',
        label: 'DJ',
        icon: '🎧',
        searchKeywords: ['pinchar', 'sesiones', 'platos', 'mesa de mezclas', 'club'],
        children: [
          {
            id: 'musica-dj-club',
            label: 'DJ Club / Electrónica',
            icon: '🎧',
            searchKeywords: ['techno', 'house', 'drum and bass', 'cdj', 'traktor', 'rekordbox'],
          },
          {
            id: 'musica-dj-vinilo',
            label: 'DJ Vinilo / Turntablism',
            icon: '💿',
            searchKeywords: ['scratch', 'platos', 'discos', 'digging'],
          },
          {
            id: 'musica-dj-eventos',
            label: 'DJ Eventos / Open format',
            icon: '🪩',
            searchKeywords: ['fiestas', 'reggaeton', 'pop', 'indie', 'sesiones'],
          },
        ],
      },
      {
        id: 'musica-folclore-acustica',
        label: 'Folclore / Acústica',
        icon: '🪕',
        searchKeywords: ['tradicional', 'raiz', 'acustico', 'folk', 'ronda'],
        children: [
          {
            id: 'musica-acustica-jam',
            label: 'Acústica / Jam sessions',
            icon: '🎸',
            searchKeywords: ['improvisacion', 'unplugged', 'cantautor', 'indie folk'],
          },
          {
            id: 'musica-folclore',
            label: 'Folclore / Música tradicional',
            icon: '🪕',
            searchKeywords: ['gaita', 'pandereta', 'dulzaina', 'celta', 'folk'],
          },
          {
            id: 'musica-flamenco',
            label: 'Flamenco',
            icon: '💃',
            searchKeywords: ['palmas', 'cajon flamenco', 'cante', 'toque'],
          },
          {
            id: 'musica-ukelele-bandurria',
            label: 'Ukelele / Mandolina / Bandurria',
            icon: '🪕',
            searchKeywords: ['cuerda pulsada', 'charango', 'banjo', 'laud'],
          },
        ],
      },
    ],
  },
  {
    id: 'deporte',
    label: 'Deporte',
    icon: '🏅',
    searchKeywords: ['entrenar', 'fitness', 'actividad fisica', 'partido'],
    children: [
      {
        id: 'deporte-running',
        label: 'Running / Atletismo',
        icon: '🏃',
        searchKeywords: ['correr', 'maraton', 'trail', 'pista'],
      },
      {
        id: 'deporte-gimnasio',
        label: 'Gimnasio / Calistenia / Crossfit',
        icon: '🏋️',
        searchKeywords: ['pesas', 'fuerza', 'barras', 'gym', 'entrenamiento'],
      },
      {
        id: 'deporte-futbol',
        label: 'Fútbol / Fútbol sala',
        icon: '⚽',
        searchKeywords: ['pachanga', 'futsal', 'equipo'],
      },
      {
        id: 'deporte-baloncesto',
        label: 'Baloncesto',
        icon: '🏀',
        searchKeywords: ['basket', '3x3', 'cancha'],
      },
      {
        id: 'deporte-padel-tenis',
        label: 'Pádel / Tenis',
        icon: '🎾',
        searchKeywords: ['raqueta', 'pista', 'fronton', 'badminton'],
      },
      {
        id: 'deporte-escalada',
        label: 'Escalada / Boulder',
        icon: '🧗',
        searchKeywords: ['rocodromo', 'roca', 'deportiva', 'bloque'],
      },
      {
        id: 'deporte-natacion',
        label: 'Natación',
        icon: '🏊',
        searchKeywords: ['piscina', 'aguas abiertas', 'nadar'],
      },
      {
        id: 'deporte-yoga-pilates',
        label: 'Yoga / Pilates',
        icon: '🧘',
        searchKeywords: ['movilidad', 'estiramientos', 'meditacion', 'flexibilidad'],
      },
      {
        id: 'deporte-voleibol',
        label: 'Voleibol / Vóley playa',
        icon: '🏐',
        searchKeywords: ['voley', 'red', 'playa'],
      },
      {
        id: 'deporte-artes-marciales',
        label: 'Artes marciales',
        icon: '🥋',
        searchKeywords: ['combate', 'contacto', 'dojo', 'tatami', 'sparring'],
        children: [
          {
            id: 'deporte-boxeo',
            label: 'Boxeo',
            icon: '🥊',
            searchKeywords: ['guantes', 'saco', 'ring', 'sparring'],
          },
          {
            id: 'deporte-kickboxing-muaythai',
            label: 'Kickboxing / Muay Thai',
            icon: '🦵',
            searchKeywords: ['k1', 'thai', 'striking', 'paos'],
          },
          {
            id: 'deporte-bjj-grappling',
            label: 'Jiu-Jitsu Brasileño / Grappling',
            icon: '🥋',
            searchKeywords: ['bjj', 'lucha', 'suelo', 'nogi'],
          },
          {
            id: 'deporte-judo-karate',
            label: 'Judo / Karate / Taekwondo',
            icon: '🥋',
            searchKeywords: ['kata', 'tatami', 'aikido', 'kung fu'],
          },
          {
            id: 'deporte-mma',
            label: 'MMA / Defensa personal',
            icon: '🥊',
            searchKeywords: ['artes marciales mixtas', 'krav maga', 'combate'],
          },
        ],
      },
      {
        id: 'deporte-bici',
        label: 'Bici',
        icon: '🚴',
        searchKeywords: ['bicicleta', 'ciclismo', 'ruta', 'pedales'],
        children: [
          {
            id: 'deporte-bici-carretera',
            label: 'Ciclismo de carretera',
            icon: '🚴',
            searchKeywords: ['flaca', 'peloton', 'puertos', 'asfalto'],
          },
          {
            id: 'deporte-bici-mtb',
            label: 'MTB / Montaña',
            icon: '🚵',
            searchKeywords: ['btt', 'enduro', 'descenso', 'senderos'],
          },
          {
            id: 'deporte-bici-gravel',
            label: 'Gravel / Cicloturismo',
            icon: '🚲',
            searchKeywords: ['bikepacking', 'alforjas', 'pistas', 'viaje'],
          },
          {
            id: 'deporte-bici-urbana-bmx',
            label: 'Bici urbana / Fixed / BMX',
            icon: '🚲',
            searchKeywords: ['fixie', 'ciudad', 'trucos', 'paseo'],
          },
        ],
      },
    ],
  },
  {
    id: 'arte',
    label: 'Arte',
    icon: '🎨',
    searchKeywords: ['creatividad', 'expresion', 'taller', 'artistico'],
    children: [
      {
        id: 'arte-pintura-dibujo',
        label: 'Pintura / Dibujo',
        icon: '🖌️',
        searchKeywords: ['acuarela', 'oleo', 'acrilico', 'carboncillo', 'boceto', 'sketch'],
      },
      {
        id: 'arte-teatro-improv',
        label: 'Teatro / Improvisación',
        icon: '🎭',
        searchKeywords: ['interpretacion', 'impro', 'escena', 'actuacion'],
      },
      {
        id: 'arte-escritura',
        label: 'Escritura creativa / Poesía',
        icon: '✍️',
        searchKeywords: ['relatos', 'novela', 'guion', 'micro abierto', 'poesia'],
      },
      {
        id: 'arte-video-cine',
        label: 'Cine / Vídeo / Edición',
        icon: '🎬',
        searchKeywords: ['cortometraje', 'rodaje', 'camara', 'montaje', 'audiovisual'],
      },
      {
        id: 'arte-circo',
        label: 'Circo',
        icon: '🎪',
        searchKeywords: ['escenicas', 'calle', 'equilibrio'],
        children: [
          {
            id: 'arte-circo-malabares',
            label: 'Malabares / Poi / Flow',
            icon: '🤹',
            searchKeywords: ['mazas', 'pelotas', 'diabolo', 'hula hoop', 'fuego'],
          },
          {
            id: 'arte-circo-acrobacia',
            label: 'Acrobacia / Acroyoga',
            icon: '🤸',
            searchKeywords: ['equilibrios', 'verticales', 'portes', 'slackline'],
          },
          {
            id: 'arte-circo-aereos',
            label: 'Telas / Trapecio / Aéreos',
            icon: '🎪',
            searchKeywords: ['aro aereo', 'telas aereas', 'cuerda'],
          },
          {
            id: 'arte-circo-clown',
            label: 'Clown / Teatro físico',
            icon: '🤡',
            searchKeywords: ['payaso', 'mimo', 'bufon', 'gestual'],
          },
        ],
      },
      {
        id: 'arte-baile',
        label: 'Baile',
        icon: '💃',
        searchKeywords: ['danza', 'coreografia', 'social', 'ritmo'],
        children: [
          {
            id: 'arte-baile-urbano',
            label: 'Hip-hop / Baile urbano',
            icon: '🕺',
            searchKeywords: ['breaking', 'breakdance', 'popping', 'house', 'afro', 'commercial'],
          },
          {
            id: 'arte-baile-latino',
            label: 'Salsa / Bachata / Ritmos latinos',
            icon: '💃',
            searchKeywords: ['kizomba', 'social', 'merengue', 'cumbia'],
          },
          {
            id: 'arte-baile-contemporaneo',
            label: 'Contemporáneo / Danza moderna',
            icon: '🩰',
            searchKeywords: ['ballet', 'contact', 'improvisacion', 'expresion corporal'],
          },
          {
            id: 'arte-baile-swing',
            label: 'Swing / Lindy Hop / Salón',
            icon: '🎶',
            searchKeywords: ['tango', 'rock and roll', 'vals', 'clandestino'],
          },
        ],
      },
      {
        id: 'arte-fotografia',
        label: 'Fotografía',
        icon: '📷',
        searchKeywords: ['foto', 'camara', 'lentes', 'sesion'],
        children: [
          {
            id: 'arte-foto-retrato',
            label: 'Retrato / Estudio',
            icon: '📸',
            searchKeywords: ['iluminacion', 'editorial', 'moda', 'modelo'],
          },
          {
            id: 'arte-foto-analogica',
            label: 'Fotografía analógica / Carrete',
            icon: '🎞️',
            searchKeywords: ['35mm', 'revelado', 'cuarto oscuro', 'film'],
          },
          {
            id: 'arte-foto-callejera',
            label: 'Street / Documental',
            icon: '📷',
            searchKeywords: ['calle', 'reportaje', 'urbana', 'fotopaseo'],
          },
          {
            id: 'arte-foto-naturaleza',
            label: 'Paisaje / Naturaleza',
            icon: '🌄',
            searchKeywords: ['fauna', 'astrofotografia', 'viajes', 'montaña'],
          },
        ],
      },
      {
        id: 'arte-ilustracion-comic',
        label: 'Ilustración / Cómic',
        icon: '✏️',
        searchKeywords: ['dibujar', 'viñetas', 'personajes', 'tinta'],
        children: [
          {
            id: 'arte-ilustracion-digital',
            label: 'Ilustración digital / Concept art',
            icon: '📱',
            searchKeywords: ['procreate', 'photoshop', 'tableta', 'animacion'],
          },
          {
            id: 'arte-comic-manga',
            label: 'Cómic / Manga / Fanzines',
            icon: '📖',
            searchKeywords: ['novela grafica', 'autoedicion', 'entintado'],
          },
          {
            id: 'arte-tatuaje-graffiti',
            label: 'Graffiti / Muralismo / Tatuaje',
            icon: '🎨',
            searchKeywords: ['spray', 'street art', 'tattoo', 'lettering'],
          },
        ],
      },
      {
        id: 'arte-ceramica-escultura',
        label: 'Cerámica / Escultura',
        icon: '🏺',
        searchKeywords: ['barro', 'arcilla', 'taller', 'manualidades'],
        children: [
          {
            id: 'arte-ceramica-torno',
            label: 'Cerámica / Torno',
            icon: '🏺',
            searchKeywords: ['alfareria', 'gres', 'esmaltes', 'horno'],
          },
          {
            id: 'arte-escultura-modelado',
            label: 'Escultura / Modelado',
            icon: '🗿',
            searchKeywords: ['talla', 'piedra', 'yeso', 'miniaturas'],
          },
          {
            id: 'arte-artesania',
            label: 'Artesanía / Madera / Joyería',
            icon: '🪵',
            searchKeywords: ['carpinteria', 'cuero', 'textil', 'bordado', 'crochet'],
          },
        ],
      },
    ],
  },
  {
    id: 'juegos-rol',
    label: 'Juegos y rol',
    icon: '🎲',
    searchKeywords: ['partidas', 'friki', 'estrategia', 'ludoteca'],
    children: [
      {
        id: 'juegos-mesa',
        label: 'Juegos de mesa',
        icon: '🎲',
        searchKeywords: ['eurogames', 'catan', 'carcassonne', 'cooperativos', 'party'],
      },
      {
        id: 'juegos-rol-ttrpg',
        label: 'Rol / TTRPG',
        icon: '🐉',
        searchKeywords: ['d&d', 'dnd', 'dungeons', 'master', 'campaña', 'pathfinder', 'cthulhu'],
      },
      {
        id: 'juegos-ajedrez',
        label: 'Ajedrez',
        icon: '♟️',
        searchKeywords: ['tablero', 'blitz', 'club', 'go', 'damas'],
      },
      {
        id: 'juegos-videojuegos',
        label: 'Videojuegos',
        icon: '🎮',
        searchKeywords: ['gaming', 'coop', 'indie', 'pc', 'consola', 'retro', 'esports'],
      },
      {
        id: 'juegos-cartas-tcg',
        label: 'Cartas / TCG',
        icon: '🃏',
        searchKeywords: ['magic', 'mtg', 'pokemon', 'yugioh', 'mus', 'poker'],
      },
    ],
  },
  {
    id: 'idiomas-cultura',
    label: 'Idiomas y cultura',
    icon: '🌍',
    searchKeywords: ['aprender', 'charlar', 'cultural', 'tandem'],
    children: [
      {
        id: 'idiomas-intercambio',
        label: 'Intercambio de idiomas',
        icon: '🗣️',
        searchKeywords: ['ingles', 'frances', 'aleman', 'italiano', 'japones', 'tandem'],
      },
      {
        id: 'idiomas-conversacion',
        label: 'Conversación',
        icon: '💬',
        searchKeywords: ['debate', 'filosofia', 'charla', 'tertulia', 'oratoria'],
      },
      {
        id: 'idiomas-cine-lectura',
        label: 'Cine / Club de lectura',
        icon: '📚',
        searchKeywords: ['libros', 'cineforum', 'peliculas', 'literatura', 'ensayo'],
      },
      {
        id: 'idiomas-museos-expos',
        label: 'Museos / Exposiciones',
        icon: '🏛️',
        searchKeywords: ['galerias', 'historia', 'arquitectura', 'patrimonio'],
      },
    ],
  },
  {
    id: 'aire-libre-aventura',
    label: 'Aire libre y aventura',
    icon: '⛰️',
    searchKeywords: ['naturaleza', 'exterior', 'outdoor', 'escapada'],
    children: [
      {
        id: 'aventura-senderismo-montana',
        label: 'Senderismo / Montaña',
        icon: '🥾',
        searchKeywords: ['trekking', 'rutas', 'alpinismo', 'cumbres', 'bosque'],
      },
      {
        id: 'aventura-camping-vivac',
        label: 'Camping / Vivac',
        icon: '⛺',
        searchKeywords: ['acampar', 'camper', 'furgo', 'estrellas', 'naturaleza'],
      },
      {
        id: 'aventura-patines-roller',
        label: 'Patines / Roller',
        icon: '🛼',
        searchKeywords: ['patinaje', 'skate', 'longboard', 'surfskate', 'ruedas'],
      },
      {
        id: 'aventura-surf-paddle',
        label: 'Surf / Paddle',
        icon: '🏄',
        searchKeywords: ['paddle surf', 'sup', 'kayak', 'bodyboard', 'mar', 'olas'],
      },
      {
        id: 'aventura-fotografia-urbana',
        label: 'Fotografía urbana',
        icon: '🏙️',
        searchKeywords: ['paseos', 'ciudad', 'exploracion', 'arquitectura', 'street'],
      },
    ],
  },
  {
    id: 'cocina-gastronomia',
    label: 'Cocina y gastronomía',
    icon: '🍳',
    searchKeywords: ['comida', 'recetas', 'gastro', 'foodie'],
    children: [
      {
        id: 'cocina-reposteria',
        label: 'Cocina / Repostería',
        icon: '🥐',
        searchKeywords: ['hornear', 'postres', 'recetas', 'chef', 'cocinar', 'pan'],
      },
      {
        id: 'cocina-cafe-cata-vino',
        label: 'Café / Cata / Vino',
        icon: '☕',
        searchKeywords: ['especialidad', 'barista', 'enologia', 'cerveza artesana', 'degustacion'],
      },
      {
        id: 'cocina-fermentacion-pan',
        label: 'Pan masa madre / Fermentación',
        icon: '🍞',
        searchKeywords: ['kombucha', 'kimchi', 'quesos', 'artesanal'],
      },
      {
        id: 'cocina-rutas-tapas',
        label: 'Rutas gastronómicas / Tapeo',
        icon: '🍷',
        searchKeywords: ['restaurantes', 'mercados', 'tapas', 'brunch'],
      },
    ],
  },
  {
    id: 'creacion-tecnica',
    label: 'Creación y técnica',
    icon: '🛠️',
    searchKeywords: ['maker', 'tecnologia', 'proyectos', 'diy', 'ingenieria'],
    children: [
      {
        id: 'tecnica-electronica-hardware',
        label: 'Electrónica / Hardware',
        icon: '🔌',
        searchKeywords: ['arduino', 'raspberry', 'soldadura', 'robotica', 'circuitos', 'iot'],
      },
      {
        id: 'tecnica-impresion-3d',
        label: 'Impresión 3D',
        icon: '🖨️',
        searchKeywords: ['cad', 'blender', 'filamento', 'resina', 'prototipado', 'maker'],
      },
      {
        id: 'tecnica-programacion-apps',
        label: 'Programación / Apps',
        icon: '💻',
        searchKeywords: ['codigo', 'software', 'web', 'juegos', 'ia', 'dev', 'hackathon'],
      },
      {
        id: 'tecnica-diseno-grafico',
        label: 'Diseño gráfico',
        icon: '📐',
        searchKeywords: ['ui', 'ux', 'branding', 'tipografia', 'carteleria', 'motion', 'figma'],
      },
    ],
  },
  {
    id: 'solo-quedar',
    label: 'Solo quedar',
    icon: '☕',
    noLevel: true,
    searchKeywords: [
      'social',
      'tomar algo',
      'charlar',
      'conocer gente',
      'plan tranquilo',
      'cafe',
      'pasear',
    ],
  },
];

function normalizeSearchString(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function flattenCategoriesTree(
  nodes: readonly CategoryNode[] = CATEGORIES_TREE
): FlattenedCategoryItem[] {
  const result: FlattenedCategoryItem[] = [];

  const visit = (
    nodeList: readonly CategoryNode[],
    parentId: string | null,
    ancestorLabels: string[],
    ancestorIds: string[]
  ): void => {
    for (const node of nodeList) {
      const hasChildren = Boolean(node.children && node.children.length > 0);
      const currentPathIds = [...ancestorIds, node.id];
      const keywordsText = (node.searchKeywords ?? []).join(' ');

      if (hasChildren && node.children) {
        const anyId = makeAnyBranchId(node.id);
        const anyLabel = formatAnyBranchLabel(node.label);
        const anyBranchPath = [...ancestorLabels, node.label];

        result.push({
          id: anyId,
          label: anyLabel,
          icon: node.icon,
          noLevel: Boolean(node.noLevel),
          isAnyBranch: true,
          branchId: node.id,
          parentId: node.id,
          branchPath: anyBranchPath,
          pathIds: [...currentPathIds, anyId],
          hasChildren: false,
          searchText: normalizeSearchString(
            `${anyLabel} ${node.label} ${ancestorLabels.join(' ')} ${keywordsText} cualquiera todo`
          ),
        });

        visit(node.children, node.id, anyBranchPath, currentPathIds);
      } else {
        result.push({
          id: node.id,
          label: node.label,
          icon: node.icon,
          noLevel: Boolean(node.noLevel),
          isAnyBranch: false,
          branchId: parentId,
          parentId,
          branchPath: [...ancestorLabels],
          pathIds: currentPathIds,
          hasChildren: false,
          searchText: normalizeSearchString(
            `${node.label} ${ancestorLabels.join(' ')} ${keywordsText}`
          ),
        });
      }
    }
  };

  visit(nodes, null, [], []);
  return result;
}

export const FLATTENED_CATEGORIES: readonly FlattenedCategoryItem[] =
  flattenCategoriesTree(CATEGORIES_TREE);

interface NodeLookupEntry {
  node: CategoryNode;
  ancestorLabels: string[];
  ancestorIds: string[];
}

const NODE_LOOKUP_MAP = new Map<string, NodeLookupEntry>();
const DESCENDANT_SELECTABLE_IDS_MAP = new Map<string, Set<string>>();

function buildLookupIndexes(
  nodes: readonly CategoryNode[],
  ancestorLabels: string[],
  ancestorIds: string[]
): Set<string> {
  const collected = new Set<string>();

  for (const node of nodes) {
    NODE_LOOKUP_MAP.set(node.id, {
      node,
      ancestorLabels,
      ancestorIds,
    });

    if (node.children && node.children.length > 0) {
      const anyId = makeAnyBranchId(node.id);
      const childIds = buildLookupIndexes(
        node.children,
        [...ancestorLabels, node.label],
        [...ancestorIds, node.id]
      );
      childIds.add(anyId);
      DESCENDANT_SELECTABLE_IDS_MAP.set(node.id, childIds);
      for (const id of childIds) {
        collected.add(id);
      }
    } else {
      collected.add(node.id);
    }
  }

  return collected;
}

buildLookupIndexes(CATEGORIES_TREE, [], []);

const FLATTENED_BY_ID = new Map<string, FlattenedCategoryItem>(
  FLATTENED_CATEGORIES.map((item) => [item.id, item])
);

export function findCategoryNodeById(id: string): CategoryNode | null {
  return NODE_LOOKUP_MAP.get(id)?.node ?? null;
}

export function findCategoryPathNodes(pathIds: readonly string[]): CategoryNode[] {
  const trail: CategoryNode[] = [];
  let currentList: readonly CategoryNode[] = CATEGORIES_TREE;

  for (const id of pathIds) {
    const match = currentList.find((item) => item.id === id);
    if (!match) break;
    trail.push(match);
    currentList = match.children ?? [];
  }

  return trail;
}

export function getCategoryChildrenAtPath(
  pathIds: readonly string[]
): readonly CategoryNode[] {
  if (pathIds.length === 0) return CATEGORIES_TREE;
  const trail = findCategoryPathNodes(pathIds);
  if (trail.length === 0) return CATEGORIES_TREE;
  return trail[trail.length - 1].children ?? [];
}

export function findBranchPath(id: string): string[] {
  const flattened = FLATTENED_BY_ID.get(id);
  if (flattened) {
    return [...flattened.branchPath];
  }
  const nodeEntry = NODE_LOOKUP_MAP.get(id);
  if (nodeEntry) {
    return [...nodeEntry.ancestorLabels];
  }
  const branchId = getBranchIdFromAnyId(id);
  if (branchId) {
    const branchEntry = NODE_LOOKUP_MAP.get(branchId);
    if (branchEntry) {
      return [...branchEntry.ancestorLabels, branchEntry.node.label];
    }
  }
  return [];
}

export function resolveDisciplineDisplay(
  id: string
): ResolvedDisciplineDisplay | null {
  const flattened = FLATTENED_BY_ID.get(id);
  if (flattened) {
    return {
      id: flattened.id,
      label: flattened.label,
      icon: flattened.icon,
      noLevel: flattened.noLevel,
      isAnyBranch: flattened.isAnyBranch,
      branchPath: [...flattened.branchPath],
    };
  }

  const branchId = getBranchIdFromAnyId(id);
  if (branchId) {
    const branchEntry = NODE_LOOKUP_MAP.get(branchId);
    if (branchEntry) {
      return {
        id,
        label: formatAnyBranchLabel(branchEntry.node.label),
        icon: branchEntry.node.icon,
        noLevel: Boolean(branchEntry.node.noLevel),
        isAnyBranch: true,
        branchPath: [...branchEntry.ancestorLabels, branchEntry.node.label],
      };
    }
  }

  const nodeEntry = NODE_LOOKUP_MAP.get(id);
  if (nodeEntry) {
    return {
      id: nodeEntry.node.id,
      label: nodeEntry.node.label,
      icon: nodeEntry.node.icon,
      noLevel: Boolean(nodeEntry.node.noLevel),
      isAnyBranch: false,
      branchPath: [...nodeEntry.ancestorLabels],
    };
  }

  return null;
}

export function isDisciplineWithoutLevel(id: string): boolean {
  const resolved = resolveDisciplineDisplay(id);
  return Boolean(resolved?.noLevel);
}

export function countSelectionsInBranch(
  branchId: string,
  selectedIds: ReadonlySet<string>
): number {
  const descendants = DESCENDANT_SELECTABLE_IDS_MAP.get(branchId);
  if (!descendants) {
    return selectedIds.has(branchId) ? 1 : 0;
  }
  let count = 0;
  for (const id of selectedIds) {
    if (descendants.has(id)) {
      count += 1;
    }
  }
  return count;
}

export function searchCategories(
  rawQuery: string,
  limit = 40
): FlattenedCategoryItem[] {
  const normalizedQuery = normalizeSearchString(rawQuery);
  if (!normalizedQuery) return [];

  const tokens = normalizedQuery.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];

  const scored: Array<{ item: FlattenedCategoryItem; score: number }> = [];

  for (const item of FLATTENED_CATEGORIES) {
    const matchesAllTokens = tokens.every((token) =>
      item.searchText.includes(token)
    );
    if (!matchesAllTokens) continue;

    const normalizedLabel = normalizeSearchString(item.label);
    const normalizedPath = normalizeSearchString(item.branchPath.join(' '));

    let score = 10;
    if (normalizedLabel === normalizedQuery) {
      score += 100;
    } else if (normalizedLabel.startsWith(normalizedQuery)) {
      score += 65;
    } else if (normalizedLabel.includes(normalizedQuery)) {
      score += 45;
    } else if (normalizedPath.includes(normalizedQuery)) {
      score += 25;
    }

    if (item.isAnyBranch) {
      score -= 12;
    }

    scored.push({ item, score });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.item.label.localeCompare(b.item.label, 'es');
  });

  return scored.slice(0, limit).map((entry) => entry.item);
}
