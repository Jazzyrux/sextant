// Small, dependency-free enhancements: the page is complete without it.
// 1. highlight the plan a visitor came for (?plan=business) or the one in view;
// 2. keep the footer year honest;
// 3. reveal cards as they enter the viewport when motion is welcome.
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
