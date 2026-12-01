// Small, dependency-free enhancements: the page is complete without it.
// 1. highlight the plan a visitor came for (?plan=business) or the one in view;
// 2. keep the footer year honest;
// 3. reveal cards as they enter the viewport when motion is welcome;
// 4. fill every figure of the page from the data hub (the site owns no number).
(() => {
  const params = new URLSearchParams(location.search);
  const requested = params.get('plan');
  if (requested) {
    const plan = document.getElementById(`plan-${requested}`);
    if (plan) {
      plan.classList.add('plan--featured');
      plan.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }

  const year = document.querySelector('[data-year]');
  if (year) year.textContent = String(new Date().getFullYear());

  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const cards = document.querySelectorAll('.card, .plan');
  if (!('IntersectionObserver' in window)) return;
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.style.transition =
          'opacity .45s ease, transform .45s ease';
        entry.target.style.opacity = '1';
        entry.target.style.transform = 'none';
        observer.unobserve(entry.target);
      }
    },
    { rootMargin: '0px 0px -8% 0px' },
  );
  cards.forEach((card) => {
    card.style.opacity = '0';
    card.style.transform = 'translateY(10px)';
    observer.observe(card);
  });
})();

// 4. The page shows the state of the data, never a number kept by hand: every
// [data-hub] slot is filled from the hub, and keeps its dash if the hub is out.
(() => {
  const slots = document.querySelectorAll('[data-hub]');
  if (!slots.length) return;
  const meta = document.querySelector('meta[name="sextant-hub"]');
  const override = new URLSearchParams(location.search).get('hub');
  const hub = (override || meta?.content || '').replace(/\/+$/, '');
  if (!hub) return;
  const number = new Intl.NumberFormat('fr-FR');

  fetch(`${hub}/api/v1/datasets`, { cache: 'no-store' })
    .then((response) => (response.ok || response.status === 202 ? response.json() : null))
    .then((data) => {
      if (!data) return;
      const registers = (data.sources || []).filter(
        (source) => source.kind === 'register' && source.present,
      );
      const values = {
        rows: (data.books || []).reduce((total, book) => total + (book.rows || 0), 0),
        registers: registers.length,
        countries: new Set(registers.map((source) => source.country).filter(Boolean)).size,
        connections: data.hub?.connections ?? null,
      };
      for (const slot of slots) {
        const value = values[slot.dataset.hub];
        if (!Number.isFinite(value)) continue;
        slot.textContent = number.format(value);
      }
    })
    .catch(() => {
      /* the dash stays: an unreachable hub is not a zero */
    });
})();
