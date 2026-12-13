import { CitySpain } from '../types/models';
import { supabase } from './supabase';

export interface SpainProvinceReference {
  name: string;
  latitude: number;
  longitude: number;
}

/**
 * Las 50 provincias de España más Ceuta y Melilla, con coordenadas de referencia
 * para validar y permitir el alta controlada de cualquier municipio español.
 */
export const SPAIN_PROVINCES: readonly SpainProvinceReference[] = [
  { name: 'A Coruña', latitude: 43.3623, longitude: -8.4115 },
  { name: 'Álava', latitude: 42.8467, longitude: -2.6716 },
  { name: 'Albacete', latitude: 38.9943, longitude: -1.8585 },
  { name: 'Alicante', latitude: 38.3452, longitude: -0.481 },
  { name: 'Almería', latitude: 36.834, longitude: -2.4637 },
  { name: 'Asturias', latitude: 43.3619, longitude: -5.8494 },
  { name: 'Ávila', latitude: 40.6567, longitude: -4.6812 },
  { name: 'Badajoz', latitude: 38.8794, longitude: -6.9707 },
  { name: 'Barcelona', latitude: 41.3874, longitude: 2.1686 },
  { name: 'Bizkaia', latitude: 43.263, longitude: -2.935 },
  { name: 'Burgos', latitude: 42.344, longitude: -3.6969 },
  { name: 'Cáceres', latitude: 39.4753, longitude: -6.3724 },
  { name: 'Cádiz', latitude: 36.5271, longitude: -6.2886 },
  { name: 'Cantabria', latitude: 43.4623, longitude: -3.8099 },
  { name: 'Castellón', latitude: 39.9864, longitude: -0.0513 },
  { name: 'Ceuta', latitude: 35.8894, longitude: -5.3213 },
  { name: 'Ciudad Real', latitude: 38.9848, longitude: -3.9274 },
  { name: 'Córdoba', latitude: 37.8882, longitude: -4.7794 },
  { name: 'Cuenca', latitude: 40.0704, longitude: -2.1374 },
  { name: 'Gipuzkoa', latitude: 43.3183, longitude: -1.9812 },
  { name: 'Girona', latitude: 41.9794, longitude: 2.8214 },
  { name: 'Granada', latitude: 37.1773, longitude: -3.5986 },
  { name: 'Guadalajara', latitude: 40.6325, longitude: -3.1601 },
  { name: 'Huelva', latitude: 37.2614, longitude: -6.9447 },
  { name: 'Huesca', latitude: 42.1401, longitude: -0.4089 },
  { name: 'Illes Balears', latitude: 39.5696, longitude: 2.6502 },
  { name: 'Jaén', latitude: 37.7796, longitude: -3.7849 },
  { name: 'La Rioja', latitude: 42.4627, longitude: -2.4449 },
  { name: 'Las Palmas', latitude: 28.1235, longitude: -15.4363 },
  { name: 'León', latitude: 42.5987, longitude: -5.5671 },
  { name: 'Lleida', latitude: 41.6176, longitude: 0.62 },
  { name: 'Lugo', latitude: 43.0097, longitude: -7.5568 },
  { name: 'Madrid', latitude: 40.4168, longitude: -3.7038 },
  { name: 'Málaga', latitude: 36.7213, longitude: -4.4214 },
  { name: 'Melilla', latitude: 35.2923, longitude: -2.9381 },
  { name: 'Murcia', latitude: 37.9922, longitude: -1.1307 },
  { name: 'Navarra', latitude: 42.8125, longitude: -1.6458 },
  { name: 'Ourense', latitude: 42.3358, longitude: -7.8639 },
  { name: 'Palencia', latitude: 42.0096, longitude: -4.5288 },
  { name: 'Pontevedra', latitude: 42.431, longitude: -8.6444 },
  { name: 'Salamanca', latitude: 40.9701, longitude: -5.6635 },
  { name: 'Santa Cruz de Tenerife', latitude: 28.4636, longitude: -16.2518 },
  { name: 'Segovia', latitude: 40.9429, longitude: -4.1088 },
  { name: 'Sevilla', latitude: 37.3891, longitude: -5.9845 },
  { name: 'Soria', latitude: 41.7665, longitude: -2.479 },
  { name: 'Tarragona', latitude: 41.1189, longitude: 1.2445 },
  { name: 'Teruel', latitude: 40.3456, longitude: -1.1065 },
  { name: 'Toledo', latitude: 39.8628, longitude: -4.0273 },
  { name: 'Valencia', latitude: 39.4699, longitude: -0.3763 },
  { name: 'Valladolid', latitude: 41.6523, longitude: -4.7245 },
  { name: 'Zamora', latitude: 41.5035, longitude: -5.7468 },
  { name: 'Zaragoza', latitude: 41.6488, longitude: -0.8891 },
];

export function normalizeSpanishSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function isValidSpainCoordinates(
  latitude: number,
  longitude: number
): boolean {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return false;
  const inPeninsulaOrBalearics =
    latitude >= 35.0 &&
    latitude <= 44.0 &&
    longitude >= -10.0 &&
    longitude <= 5.0;
  const inCanaries =
    latitude >= 27.5 &&
    latitude <= 29.6 &&
    longitude >= -18.5 &&
    longitude <= -13.2;
  return inPeninsulaOrBalearics || inCanaries;
}

export function getProvinceReference(
  provinceName: string
): SpainProvinceReference | undefined {
  const target = normalizeSpanishSearchText(provinceName);
  return SPAIN_PROVINCES.find(
    (item) => normalizeSpanishSearchText(item.name) === target
  );
}

/**
 * Busca municipios españoles en servidor mediante la RPC `search_cities_spain`
 * (insensible a tildes y mayúsculas, sin descargar miles de filas al navegador).
 */
export async function searchSpainCities(
  query: string,
  limit = 40
): Promise<CitySpain[]> {
  const { data, error } = await supabase.rpc('search_cities_spain', {
    p_query: query.trim(),
    p_limit: limit,
  });

  if (error) {
    throw error;
  }

  return Array.isArray(data) ? (data as CitySpain[]) : [];
}

/**
 * Registra o reutiliza un municipio español en `public.cities_spain` mediante la RPC
 * validada `upsert_spain_municipality`. Si no se indican coordenadas explícitas, usa
 * las coordenadas de referencia de la provincia española seleccionada.
 */
export async function registerSpainMunicipality(params: {
  name: string;
  province: string;
  latitude?: number;
  longitude?: number;
}): Promise<CitySpain> {
  const cleanName = params.name.trim().replace(/\s+/g, ' ');
  const cleanProvince = params.province.trim().replace(/\s+/g, ' ');

  if (cleanName.length < 2 || cleanName.length > 100) {
    throw new Error('Introduce un nombre de municipio válido (2 a 100 caracteres).');
  }

  const provinceRef = getProvinceReference(cleanProvince);
  const latitude = params.latitude ?? provinceRef?.latitude;
  const longitude = params.longitude ?? provinceRef?.longitude;

  if (
    latitude === undefined ||
    longitude === undefined ||
    !isValidSpainCoordinates(latitude, longitude)
  ) {
    throw new Error(
      'Selecciona una provincia española válida para ubicar el municipio.'
    );
  }

  const { data, error } = await supabase.rpc('upsert_spain_municipality', {
    p_name: cleanName,
    p_province: provinceRef?.name ?? cleanProvince,
    p_latitude: latitude,
    p_longitude: longitude,
  });

  if (error) {
    throw error;
  }

  if (!data || typeof data !== 'object') {
    throw new Error('No se pudo registrar el municipio en el catálogo.');
  }

  return data as CitySpain;
}
