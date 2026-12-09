/**
 * Lecture de la feuille de route — couche 1 : ouvrir et parser le fichier.
 */

import fs from 'node:fs';
import path from 'node:path';

export function readRoadmap(root) {
  const file = path.join(root, 'data', 'starnet', 'roadmap.json');
  return { file, roadmap: JSON.parse(fs.readFileSync(file, 'utf8')) };
}
