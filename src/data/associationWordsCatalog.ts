/**
 * Catálogo amplio y variado de 1.000+ palabras en español para la Etapa 2
 * ("Asociación de imágenes y palabras") de StraikFailMusik.
 *
 * Incluye sustantivos concretos, conceptos abstractos, música, naturaleza,
 * emociones, objetos cotidianos, verbos evocadores, texturas, lugares,
 * fenómenos físicos y figuras poéticas para fomentar asociaciones literales,
 * metafóricas, absurdas, indirectas o personales.
 */

const RAW_ASSOCIATION_WORDS: readonly string[] = [
  // 1. Música, sonido y ritmo (100)
  'acorde', 'acústica', 'afinación', 'agudo', 'altavoz', 'amplificador', 'antena', 'armonía', 'arpegio', 'atril',
  'baqueta', 'barítono', 'batería', 'bemol', 'blues', 'bolero', 'bombo', 'bucle', 'cadencia', 'campana',
  'canción', 'cántico', 'carillón', 'casete', 'chelo', 'chirrido', 'clarinete', 'clave', 'compás', 'concierto',
  'contrapunto', 'coro', 'crescendo', 'cuerda', 'decibelio', 'disonancia', 'distorsión', 'dueto', 'eco', 'ensayo',
  'escenario', 'estribillo', 'estruendo', 'fagot', 'fanfarria', 'flauta', 'frecuencia', 'fuga', 'gaita', 'góspel',
  'grave', 'guitarra', 'himno', 'jazz', 'latido', 'lira', 'llanto', 'mambo', 'marimba', 'melodía',
  'metrónomo', 'micrófono', 'murmullo', 'nocturno', 'nota', 'oboe', 'octava', 'onda', 'ópera', 'órgano',
  'orquesta', 'pandereta', 'partitura', 'pausa', 'pedal', 'percusión', 'piano', 'platillo', 'polifonía', 'preludio',
  'pulso', 'redoble', 'requinto', 'resonancia', 'reverberación', 'ritmo', 'rumba', 'saxofón', 'serenata', 'silbido',
  'silencio', 'sinfonía', 'solo', 'sonata', 'soprano', 'sostenido', 'susurro', 'tango', 'teclado', 'timbre',

  // 2. Naturaleza, clima y paisaje (100)
  'abismo', 'acantilado', 'agua', 'aire', 'alborada', 'alud', 'amanecer', 'anochecer', 'árbol', 'arcoíris',
  'arena', 'arrecife', 'arroyo', 'atardecer', 'aurora', 'avalancha', 'bahía', 'bosque', 'brisa', 'bruma',
  'calma', 'cañón', 'cascada', 'caverna', 'ceniza', 'charco', 'ciclón', 'cielo', 'cima', 'claro',
  'colina', 'cordillera', 'corriente', 'costa', 'cráter', 'creciente', 'crepúsculo', 'cristal', 'cueva', 'cumbre',
  'desierto', 'deshielo', 'diluvio', 'duna', 'eclipse', 'escarcha', 'estepa', 'estuario', 'fiordo', 'follaje',
  'fuego', 'géiser', 'glaciar', 'gota', 'granizo', 'gruta', 'helada', 'hielo', 'hierba', 'horizonte',
  'humedad', 'huracán', 'incendio', 'invierno', 'isla', 'jungla', 'ladera', 'lago', 'laguna', 'lava',
  'llanura', 'llovizna', 'lluvia', 'lodo', 'manantial', 'mar', 'marea', 'meseta', 'montaña', 'musgo',
  'neblina', 'nevada', 'niebla', 'nieve', 'nube', 'oasis', 'océano', 'ola', 'orilla', 'otoño',
  'pantano', 'páramo', 'peñasco', 'piedra', 'playa', 'polvo', 'pradera', 'primavera', 'raíz', 'relámpago',

  // 3. Cosmos, ciencia y tecnología (100)
  'acelerador', 'algoritmo', 'alquimia', 'anillo', 'antimateria', 'asteroide', 'astro', 'astronomía', 'átomo', 'batería',
  'binario', 'bobina', 'brújula', 'cable', 'cálculo', 'calibrador', 'cámara', 'cápsula', 'célula', 'centrífuga',
  'chip', 'ciencia', 'circuito', 'código', 'cohete', 'colisionador', 'cometa', 'compás', 'condensador', 'constelación',
  'coordenada', 'cosmos', 'cuántico', 'cuásar', 'datos', 'diodo', 'ecuación', 'electricidad', 'electrón', 'elemento',
  'elipse', 'energía', 'engranaje', 'enigma', 'entropía', 'equinoccio', 'espectro', 'estrella', 'éter', 'experimento',
  'filamento', 'física', 'fisión', 'fórmula', 'fotón', 'fusión', 'galaxia', 'geometría', 'gravedad', 'hélice',
  'imán', 'impulso', 'inercia', 'infinito', 'ingenio', 'interferencia', 'isótopo', 'laboratorio', 'láser', 'lente',
  'logaritmo', 'luna', 'luz', 'magnetismo', 'máquina', 'materia', 'matriz', 'mecánica', 'mercurio', 'meteoro',
  'microscopio', 'molécula', 'motor', 'nebulosa', 'neutrón', 'núcleo', 'óptica', 'órbita', 'oxígeno', 'paradoja',
  'partícula', 'péndulo', 'planeta', 'plasma', 'prisma', 'protón', 'púlsar', 'radar', 'radiación', 'radio',

  // 4. Emociones, mente y conceptos abstractos (100)
  'abandono', 'abrazo', 'absurdo', 'afecto', 'agonía', 'alegría', 'alivio', 'alma', 'ambición', 'amistad',
  'amor', 'angustia', 'anhelo', 'ansiedad', 'apego', 'ardor', 'arrojo', 'asombro', 'astucia', 'audacia',
  'ausencia', 'azar', 'belleza', 'bondad', 'calidez', 'caos', 'carisma', 'catarsis', 'certeza', 'ciego',
  'compasión', 'complicidad', 'confianza', 'consuelo', 'coraje', 'culpa', 'curiosidad', 'decisión', 'delirio', 'desafío',
  'deseo', 'desgaste', 'desorden', 'despertar', 'destino', 'devoción', 'dicha', 'dignidad', 'dilema', 'dolor',
  'duda', 'duelo', 'ego', 'empatía', 'encanto', 'energía', 'enfado', 'ensueño', 'entusiasmo', 'envidia',
  'equilibrio', 'espera', 'esperanza', 'espíritu', 'euforia', 'éxtasis', 'fantasía', 'fascinación', 'fe', 'felicidad',
  'fervor', 'fidelidad', 'fortaleza', 'fragilidad', 'frenesí', 'frustración', 'furia', 'ganas', 'gloria', 'gracia',
  'gratitud', 'hambre', 'heroísmo', 'honor', 'humildad', 'idea', 'identidad', 'ilusión', 'imaginación', 'impaciencia',
  'ímpetu', 'incertidumbre', 'indignación', 'infancia', 'inocencia', 'inquietud', 'inspiración', 'instinto', 'intención', 'intuición',

  // 5. Más conceptos abstractos y tiempo (100)
  'ira', 'ironía', 'juicio', 'justicia', 'lealtad', 'legado', 'leyenda', 'libertad', 'límite', 'locura',
  'lucha', 'luto', 'magia', 'malicia', 'mañana', 'maravilla', 'melancolía', 'memoria', 'mentira', 'mérito',
  'miedo', 'milagro', 'misterio', 'mito', 'momento', 'moral', 'muerte', 'necesidad', 'neurosis', 'nieve',
  'nobleza', 'noche', 'nostalgia', 'novedad', 'obsesión', 'ocasión', 'odio', 'olvido', 'oportunidad', 'orden',
  'orgullo', 'origen', 'osadía', 'paciencia', 'pacto', 'pánico', 'paraíso', 'pasado', 'pasión', 'paz',
  'pecado', 'peligro', 'pena', 'pensamiento', 'perdón', 'perfección', 'persistencia', 'pesadilla', 'peso', 'piedad',
  'placer', 'plenitud', 'poder', 'poesía', 'porvenir', 'presente', 'presión', 'prisa', 'privilegio', 'promesa',
  'propósito', 'protesta', 'prueba', 'pudor', 'pureza', 'rabia', 'razón', 'rebeldía', 'recuerdo', 'redención',
  'refugio', 'remordimiento', 'renacimiento', 'rencor', 'renuncia', 'resignación', 'resistencia', 'respeto', 'respiro', 'reto',
  'revelación', 'revuelta', 'riesgo', 'rigor', 'riqueza', 'ritual', 'ruptura', 'rutina', 'sabiduría', 'sacrificio',

  // 6. Objetos cotidianos, herramientas y artefactos (100)
  'abanico', 'aguja', 'alfiler', 'alfombra', 'almohada', 'ancla', 'anillo', 'anteojos', 'antorcha', 'arado',
  'armadura', 'arpón', 'ataúd', 'azulejo', 'balanza', 'balde', 'bandeja', 'bandera', 'baúl', 'bastón',
  'biberón', 'bicicleta', 'billete', 'bisturí', 'boina', 'bolígrafo', 'bolsa', 'bombilla', 'botella', 'botón',
  'brocha', 'bujía', 'buzón', 'cadena', 'cafetera', 'caja', 'caldera', 'calendario', 'cáliz', 'cama',
  'camafeo', 'candado', 'candelabro', 'canica', 'cántaro', 'capa', 'capucha', 'caracol', 'carreta', 'carta',
  'cartel', 'casco', 'cazuela', 'cepillo', 'cerradura', 'cesta', 'chaleco', 'chapa', 'chimenea', 'cigarro',
  'cinta', 'cinturón', 'clavo', 'coche', 'cofre', 'colador', 'collar', 'columpio', 'cometa', 'copa',
  'corbata', 'corcho', 'corona', 'correa', 'cortina', 'cuchara', 'cuchillo', 'cuenco', 'cuerda', 'cuna',
  'dado', 'dedal', 'diadema', 'diario', 'diana', 'disco', 'embudo', 'enclave', 'escalera', 'escoba',
  'escudo', 'eslabón', 'espada', 'espejo', 'esponja', 'estampa', 'estatuilla', 'estufa', 'farol', 'fósforo',

  // 7. Más objetos, vestimenta y arte (100)
  'frasco', 'fuelle', 'gafas', 'gancho', 'garrafa', 'globo', 'gorra', 'gramófono', 'grillete', 'guante',
  'hacha', 'hamaca', 'hebilla', 'herradura', 'hilo', 'hoja', 'horca', 'horno', 'huso', 'imán',
  'imperdible', 'incienso', 'interruptor', 'jabón', 'jarra', 'jarrón', 'jaula', 'joya', 'juguete', 'ladrillo',
  'lámpara', 'lanza', 'lápiz', 'lata', 'lazo', 'letrero', 'libro', 'lienzo', 'lima', 'linterna',
  'llave', 'lona', 'lupa', 'maleta', 'manecilla', 'maniquí', 'manta', 'mapa', 'máquina', 'marco',
  'martillo', 'máscara', 'mástil', 'mechero', 'medalla', 'megáfono', 'mesa', 'micrófono', 'mochila', 'molde',
  'molino', 'moneda', 'monóculo', 'mortero', 'muleta', 'muñeca', 'navaja', 'nudo', 'óleo', 'olla',
  'ovillo', 'pala', 'palanca', 'paleta', 'pañuelo', 'papel', 'paracaídas', 'paraguas', 'parche', 'peine',
  'peluca', 'pergamino', 'periscopio', 'perla', 'persiana', 'pincel', 'pinza', 'pipa', 'pizarra', 'plato',
  'pluma', 'polea', 'pólvora', 'pomada', 'porcelana', 'postal', 'pozo', 'prenda', 'proyector', 'puñal',

  // 8. Arquitectura, ciudad, lugares y transporte (100)
  'abadía', 'academia', 'acueducto', 'aduana', 'aeropuerto', 'aldea', 'almacén', 'altar', 'andén', 'anfiteatro',
  'arcada', 'arco', 'arena', 'astillero', 'atalaya', 'ático', 'aula', 'autopista', 'avenida', 'azotea',
  'balcón', 'balneario', 'banco', 'bar', 'barco', 'barracón', 'barrio', 'basílica', 'biblioteca', 'bodega',
  'bóveda', 'bulevar', 'búnker', 'cabaña', 'cabina', 'cafetería', 'calabozo', 'calle', 'callejón', 'camino',
  'campamento', 'campanario', 'canal', 'cárcel', 'carretera', 'casa', 'castillo', 'catedral', 'cementerio', 'central',
  'choza', 'cine', 'circo', 'ciudad', 'ciudadela', 'claustro', 'clínica', 'coliseo', 'columna', 'comisaría',
  'convento', 'corredor', 'cripta', 'cruce', 'cuartel', 'cúpula', 'dársena', 'depósito', 'despacho', 'desván',
  'dique', 'edificio', 'embajada', 'ermita', 'escalinata', 'escuela', 'estación', 'estadio', 'estanco', 'estudio',
  'fábrica', 'fachada', 'faro', 'feria', 'ferrocarril', 'fortaleza', 'fosa', 'frontera', 'fuente', 'galería',
  'garaje', 'glorieta', 'granja', 'hangar', 'hacienda', 'hospital', 'hotel', 'iglesia', 'imprenta', 'invernadero',

  // 9. Fauna, flora y comida (100)
  'abeja', 'águila', 'alacrán', 'álamo', 'albahaca', 'albatros', 'alce', 'alcachofa', 'almendra', 'amapola',
  'anémona', 'araña', 'ardilla', 'armadillo', 'arroz', 'avellana', 'avispa', 'azafrán', 'azúcar', 'azucena',
  'ballena', 'bambú', 'berenjena', 'bisonte', 'búfalo', 'búho', 'buitre', 'caballo', 'cabra', 'cacao',
  'cactus', 'café', 'calabaza', 'calamar', 'camaleón', 'camello', 'canario', 'canela', 'cangrejo', 'canguro',
  'caracol', 'cardo', 'castaña', 'castor', 'cebra', 'cebolla', 'cedro', 'centeno', 'cereza', 'ciervo',
  'cigarra', 'cigüeña', 'ciprés', 'ciruela', 'cisne', 'clavel', 'cobra', 'cocodrilo', 'colibrí', 'colmena',
  'cóndor', 'conejo', 'coral', 'cordero', 'cuervo', 'dalia', 'delfín', 'dragón', 'elefante', 'encina',
  'enredadera', 'erizo', 'escarabajo', 'escorpión', 'espiga', 'eucalipto', 'faisán', 'flamenco', 'flor', 'frambuesa',
  'fresa', 'gacela', 'galgo', 'gallo', 'gamba', 'garza', 'gato', 'gaviota', 'girasol', 'golondrina',
  'gorila', 'gorrión', 'granada', 'grillo', 'grulla', 'guepardo', 'guinda', 'halcón', 'helecho', 'hiena',

  // 10. Más fauna, flora, comida y materiales (100)
  'higo', 'higuera', 'hipopótamo', 'hongo', 'hormiga', 'hueso', 'huevo', 'iguana', 'jabalí', 'jacinto',
  'jaguar', 'jazmín', 'jengibre', 'jirafa', 'kiwi', 'koala', 'lagarto', 'langosta', 'laurel', 'lavanda',
  'leche', 'lechuga', 'lechuza', 'león', 'leopardo', 'libélula', 'liebre', 'lila', 'limón', 'lince',
  'lirio', 'llama', 'lobo', 'lombriz', 'loro', 'loto', 'luciérnaga', 'madera', 'magnolia', 'maíz',
  'mandarina', 'mango', 'mantequilla', 'manzana', 'mapache', 'margarita', 'mariposa', 'mármol', 'medusa', 'melocotón',
  'melón', 'menta', 'miel', 'mirlo', 'mora', 'morsa', 'mosca', 'mosquito', 'mula', 'murciélago',
  'naranja', 'narciso', 'narval', 'nuez', 'oliva', 'olivo', 'olmo', 'orca', 'orquídea', 'ortiga',
  'oruga', 'oso', 'ostra', 'oveja', 'palmera', 'paloma', 'pan', 'panda', 'pantera', 'papa',
  'papaya', 'pato', 'pavo', 'pelícano', 'pepino', 'pera', 'perdiz', 'perro', 'pez', 'pimienta',
  'pingüino', 'pino', 'piña', 'pistacho', 'plátano', 'polilla', 'pomelo', 'potro', 'pulpo', 'puma',

  // 11. Personas, oficios, roles y cuerpo humano (100)
  'abogado', 'acróbata', 'actor', 'adivino', 'agente', 'alcalde', 'almirante', 'alpinista', 'alumno', 'amante',
  'amigo', 'anciano', 'anfitrión', 'ángel', 'aprendiz', 'árbitro', 'arquero', 'arquitecto', 'artesano', 'artista',
  'asesino', 'astronauta', 'astrónomo', 'atleta', 'autor', 'aviador', 'bailarín', 'bandido', 'banquero', 'barbero',
  'barquero', 'bibliotecario', 'biólogo', 'bombero', 'boxeador', 'bruja', 'buceador', 'bufón', 'caballero', 'cazador',
  'cadete', 'camarero', 'caminante', 'campesino', 'campeón', 'cantante', 'capitán', 'carcelero', 'carpintero', 'cartero',
  'centinela', 'ceramista', 'chef', 'científico', 'cineasta', 'cirujano', 'ciudadano', 'clown', 'cocinero', 'coleccionista',
  'comandante', 'comediante', 'comerciante', 'compositor', 'conductor', 'conquistador', 'constructor', 'cónsul', 'contador', 'contrabandista',
  'corazón', 'coronel', 'corredor', 'corresponsal', 'corsario', 'costurera', 'crítico', 'cronista', 'curandero', 'dama',
  'danzante', 'dedo', 'defensor', 'delegado', 'demonio', 'dentista', 'deportista', 'desertor', 'detective', 'dictador',
  'diplomático', 'director', 'discípulo', 'diseñador', 'disidente', 'doctor', 'domador', 'doncella', 'duque', 'ecologista',

  // 12. Adjetivos, colores, texturas y sensaciones (100)
  'abierto', 'abrupto', 'ácido', 'afilado', 'ágil', 'agrio', 'ahogado', 'aislado', 'alado', 'alegre',
  'altivo', 'amargo', 'amarillo', 'ámbar', 'amplio', 'ancestral', 'angosto', 'anónimo', 'antiguo', 'apagado',
  'ardiente', 'arisco', 'armónico', 'arrugado', 'áspero', 'astuto', 'atemporal', 'atónito', 'atrevido', 'atroz',
  'austero', 'auténtico', 'azul', 'bajo', 'barroco', 'bello', 'blanco', 'blando', 'blindado', 'borroso',
  'bravo', 'breve', 'brillante', 'bronce', 'brusco', 'brutal', 'burdo', 'calado', 'cálido', 'callado',
  'calmado', 'cándido', 'cansado', 'caótico', 'carmesí', 'cautivo', 'celeste', 'ceniciento', 'cercano', 'cerrado',
  'ciego', 'cierto', 'cínico', 'circular', 'claro', 'clásico', 'cobaltado', 'colosal', 'cómodo', 'compacto',
  'complejo', 'cóncavo', 'confuso', 'constante', 'cósmico', 'cotidiano', 'cremoso', 'crispado', 'cristalino', 'crítico',
  'crudo', 'cruel', 'cúbico', 'curioso', 'curvo', 'débil', 'delgado', 'delicado', 'denso', 'descalzo',
  'desierto', 'desnudo', 'despierto', 'diáfano', 'difuso', 'diminuto', 'directo', 'discreto', 'distante', 'divino',

  // 13. Verbos evocadores y acciones clave (100)
  'abrazar', 'abrir', 'acelerar', 'acercar', 'acompañar', 'acordar', 'actuar', 'adivinar', 'admirar', 'aferrar',
  'afinar', 'agitar', 'aguantar', 'ahogar', 'alcanzar', 'alejar', 'alentar', 'aliviar', 'alumbrar', 'alzar',
  'amar', 'amenazar', 'amparar', 'anclar', 'andar', 'anhelar', 'apagar', 'aparecer', 'aplaudir', 'apostar',
  'aprender', 'apretar', 'arder', 'arrancar', 'arrastrar', 'arriesgar', 'arrojar', 'ascender', 'asomar', 'aspirar',
  'asustar', 'atacar', 'atar', 'atrapar', 'atravesar', 'aullar', 'avanzar', 'averiguar', 'avisar', 'ayudar',
  'bailar', 'bajar', 'balancear', 'bañar', 'barrer', 'batir', 'beber', 'besar', 'bordar', 'borrar',
  'bostezar', 'brillar', 'brincar', 'brindar', 'brotar', 'bucear', 'burlar', 'buscar', 'cabalgar', 'caer',
  'callar', 'calmar', 'cambiar', 'caminar', 'cantar', 'capturar', 'cargar', 'cavar', 'cazar', 'ceder',
  'celebrar', 'cerrar', 'chillar', 'chocar', 'cicatrizar', 'cifrar', 'clavar', 'cobijar', 'colgar', 'colisionar',
  'combatir', 'comenzar', 'compartir', 'competir', 'componer', 'comprender', 'conceder', 'conectar', 'confesar', 'confiar',
];

function deduplicateWords(words: readonly string[]): readonly string[] {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const raw of words) {
    const cleaned = raw.trim().toLowerCase();
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    unique.push(cleaned);
  }
  return unique;
}

/**
 * Repertorio verificado de palabras únicas en español (> 1.000 términos distintos).
 */
export const ASSOCIATION_WORDS_CATALOG: readonly string[] = deduplicateWords(
  RAW_ASSOCIATION_WORDS
);

export function formatAssociationWord(word: string): string {
  const trimmed = word.trim();
  if (!trimmed) return '';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}
