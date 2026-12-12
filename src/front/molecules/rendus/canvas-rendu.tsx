/**
 * Peindre les primitives d'un rendu sur une toile équirectangulaire.
 *
 * La toile fait 720 × 360 : un pixel par demi-degré. Elle ne calcule rien :
 * les points, cellules et segments viennent de `mechanics/rendus`, et la valeur
 * est bornée par l'échelle de la donnée.
 */
import * as React from 'react';

type Prim = {
  type: string;
  donnee: string;
  rendu: string;
  items: any[];
  niveaux?: number[];
};

const PALS = {
  vent: ['#133a67', '#2876a3', '#66c9d1', '#c8dfac', '#f1cf79', '#ee9761'],
  nuages: ['#0b1b2b', '#37546d', '#69869c', '#a9bcc9', '#e8eef3'],
} as Record<string, string[]>;

const COULEURS = {
  vent: [0.13, 0.4, 0.62, 0.8, 0.92],
  nuages: [0.12, 0.3, 0.5, 0.7, 0.9],
};

/** Le ton d'une valeur, entre 0 et 1 sur l'échelle de la donnée. */
function ton(donnee: string, echelle: number) {
  const stops = PALS[donnee] || PALS.vent;
  const p = Math.max(0, Math.min(1, echelle));
  const index = Math.min(stops.length - 1, Math.floor(p * stops.length));
  return stops[index];
}

export function CanvasRendu({
  prim,
  min,
  max,
  width = 720,
  height = 360,
  label,
}: {
  prim: Prim | null;
  min: number;
  max: number;
  width?: number;
  height?: number;
  label: string;
}) {
  const ref = React.useRef<HTMLCanvasElement>(null);

  React.useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    // La grille va de 0 à 359° : la carte se replie sur le méridien 180°.
    const x = (lon: number) => (((lon + 180) % 360) / 360) * width;
    const y = (lat: number) => ((90 - lat) / 180) * height;
    const echelle = (v: number) => (v - min) / (max - min || 1);
    ctx.fillStyle = PALS[prim?.donnee || 'vent'][0];
    ctx.fillRect(0, 0, width, height);
    if (!prim) return;
    const cell = width / 360;

    if (prim.type === 'cellules') {
      for (const item of prim.items) {
        const a = Math.max(0, Math.min(1, echelle(item.v)));
        ctx.fillStyle = ton(prim.donnee, a);
        ctx.globalAlpha = prim.rendu === 'nuages' ? 0.2 + a * 0.8 : 0.25 + a * 0.75;
        const r = prim.rendu === 'nuages' ? cell * 2.2 : cell * 1.6;
        ctx.beginPath();
        ctx.arc(x(item.lon), y(item.lat), r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      return;
    }

    if (prim.type === 'points') {
      for (const item of prim.items) {
        const a = echelle(item.v);
        ctx.fillStyle = ton(prim.donnee, a);
        ctx.beginPath();
        ctx.arc(x(item.lon), y(item.lat), 1.6 + a * 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
      return;
    }

    if (prim.type === 'vecteurs') {
      ctx.strokeStyle = '#e8eef3';
      ctx.lineWidth = 1;
      for (const item of prim.items) {
        const px = x(item.lon);
        const py = y(item.lat);
        const k = 3 + Math.min(10, item.force * 0.7);
        const dx = (item.u / (item.force || 1)) * k;
        const dy = (-item.v / (item.force || 1)) * k;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + dx, py + dy);
        ctx.stroke();
      }
      return;
    }

    if (prim.type === 'aires') {
      const levels = COULEURS[prim.donnee] || COULEURS.vent;
      for (const item of prim.items) {
        const a = 0.15 + (levels[Math.min(item.bande, levels.length - 1)] ?? 0.6) * 0.6;
        ctx.fillStyle = ton(prim.donnee, echelle(item.v));
        ctx.globalAlpha = a;
        ctx.fillRect(x(item.lon) - cell, y(item.lat) - cell, cell * 2, cell * 2);
      }
      ctx.globalAlpha = 1;
      return;
    }

    if (prim.type === 'isolignes') {
      ctx.lineWidth = 1;
      for (const seg of prim.items) {
        ctx.strokeStyle = ton(prim.donnee, seg.bande / ((prim.niveaux?.length || 1) + 1));
        ctx.beginPath();
        ctx.moveTo(x(seg.lon1), y(seg.lat1));
        ctx.lineTo(x(seg.lon2), y(seg.lat2));
        ctx.stroke();
      }
    }
  }, [prim, min, max, width, height]);

  return (
    <canvas
      ref={ref}
      width={width}
      height={height}
      className="block h-auto w-full rounded-md"
      role="img"
      aria-label={label}
    />
  );
}
