/**
 * Le lecteur de protobuf, réduit à ce que GTFS-RT utilise.
 *
 * Protobuf n'est pas un format texte : chaque champ s'écrit `clé` (numéro du
 * champ et type de câblage), puis sa valeur. Quatre types de câblage suffisent
 * ici : varint (0), 64 bits (1), longueur + octets (2) et 32 bits (5). Le
 * lecteur ne connaît aucun schéma : il rend les champs, dans l'ordre, avec leur
 * numéro et leur valeur brute. Chaque module qui lit un message nomme ensuite
 * les champs qu'il attend (`positions.mjs` pour GTFS-RT).
 *
 * Ce qu'il refuse : un champ tronqué, un varint de plus de dix octets, un type
 * de câblage inconnu. Une erreur est levée avec la position, jamais ignorée.
 */

/** Lit un varint et rend sa valeur et l'index suivant. */
export function readVarint(buffer, offset = 0) {
  let value = 0n;
  let shift = 0n;
  let index = offset;
  while (index < buffer.length) {
    const byte = buffer[index];
    value |= BigInt(byte & 0x7f) << shift;
    index += 1;
    if ((byte & 0x80) === 0) return { value, offset: index };
    shift += 7n;
    if (shift > 63n) throw new Error(`varint trop long à l'octet ${offset}`);
  }
  throw new Error(`varint tronqué à l'octet ${offset}`);
}

/** Un entier protobuf, ramené à un `number` quand il tient sans perte. */
function asNumber(value) {
  if (value <= BigInt(Number.MAX_SAFE_INTEGER)) return Number(value);
  return value;
}

/**
 * Rend les champs d'un message, un par un.
 *
 * - `wireType` 0 : `value` est un nombre (varint) ;
 * - `wireType` 1 : `value` est un BigInt (64 bits) ;
 * - `wireType` 2 : `value` est un Buffer (longueur + octets) ;
 * - `wireType` 5 : `value` est un nombre (32 bits).
 */
export function* fields(buffer) {
  let index = 0;
  while (index < buffer.length) {
    const key = readVarint(buffer, index);
    index = key.offset;
    const keyValue = Number(key.value);
    const number = keyValue >>> 3;
    const wireType = keyValue & 0x07;
    if (!number) throw new Error(`numéro de champ nul à l'octet ${index}`);
    if (wireType === 0) {
      const read = readVarint(buffer, index);
      index = read.offset;
      yield { number, wireType, value: asNumber(read.value) };
    } else if (wireType === 1) {
      if (index + 8 > buffer.length) throw new Error(`64 bits tronqué au champ ${number}`);
      yield { number, wireType, value: buffer.readBigUInt64LE(index) };
      index += 8;
    } else if (wireType === 2) {
      const length = readVarint(buffer, index);
      index = length.offset;
      const size = Number(length.value);
      if (!Number.isFinite(size) || index + size > buffer.length)
        throw new Error(`champ ${number} tronqué`);
      yield { number, wireType, value: buffer.subarray(index, index + size) };
      index += size;
    } else if (wireType === 5) {
      if (index + 4 > buffer.length) throw new Error(`32 bits tronqué au champ ${number}`);
      yield { number, wireType, value: buffer.readFloatLE(index) };
      index += 4;
    } else {
      throw new Error(`type de câblage ${wireType} inconnu au champ ${number}`);
    }
  }
}

/** Tous les champs d'un numéro donné, dans l'ordre du message. */
export function fieldValues(buffer, wanted) {
  const values = [];
  for (const field of fields(buffer)) {
    if (field.number === wanted) values.push(field.value);
  }
  return values;
}

/** Le premier champ d'un numéro donné, ou `null`. */
export function firstField(buffer, wanted) {
  for (const field of fields(buffer)) {
    if (field.number === wanted) return field.value;
  }
  return null;
}

/** Une chaîne UTF-8, ou `null` si le champ manque. */
export function firstString(buffer, wanted) {
  const value = firstField(buffer, wanted);
  return Buffer.isBuffer(value) ? value.toString('utf8') : null;
}
