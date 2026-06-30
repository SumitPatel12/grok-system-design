/* =============================================================================
 * build-presentation — deck runtime
 *
 * Responsibilities:
 *   - Build sidebar chapter list from [data-chapter] markers on slides
 *   - Track current slide index
 *   - Keyboard nav: ← ↑ prev / → ↓ Space next / Home End / F fullscreen
 *   - Sidebar chapter click-to-jump
 *   - Prev/Next/Fullscreen control buttons
 *   - Progress bar fill + slide counter update
 *   - Touch swipe left/right
 *   - Hash deep link (#3 loads slide 3)
 *   - Replay entry animations when (re-)entering a slide
 *
 * Assumptions:
 *   - Slides are DOM-ordered <section class="slide"> elements
 *   - First slide of each chapter has data-chapter="Chapter Name"
 *   - All entry animations live under `.slide.active .anim-*` CSS rules
 *     so toggling the .active class restarts them automatically
 * ============================================================================= */

(() => {
  const slides = Array.from(document.querySelectorAll('.slide'));
  const deck = document.querySelector('.deck');
  const chaptersNav = document.querySelector('.chapters');
  const progressFill = document.querySelector('.progress-fill');
  const counter = document.querySelector('.slide-counter');
  const prevBtn = document.querySelector('[data-action="prev"]');
  const nextBtn = document.querySelector('[data-action="next"]');
  const fsBtn = document.querySelector('[data-action="fullscreen"]');

  if (!slides.length) {
    console.warn('[deck] no slides found');
    return;
  }

  // ---------------------------------------------------------------------------
  // Build chapter map from data-chapter markers
  // ---------------------------------------------------------------------------
  const chapters = [];
  slides.forEach((slide, i) => {
    const name = slide.dataset.chapter;
    if (name) chapters.push({ name, startIndex: i });
  });

  // If the deck has zero chapters, synthesize one from the first slide
  if (chapters.length === 0) {
    chapters.push({ name: 'Slides', startIndex: 0 });
  }

  chaptersNav.innerHTML = chapters.map((ch, i) => `
    <button class="chapter-btn" data-jump="${ch.startIndex}" type="button">
      <span class="chapter-num">${String(i + 1).padStart(2, '0')}</span>
      <span class="chapter-name">${escapeHtml(ch.name)}</span>
    </button>
  `).join('');

  const chapterBtns = Array.from(chaptersNav.querySelectorAll('.chapter-btn'));

  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------
  let current = 0;

  const getCurrentChapter = (idx) => {
    let last = 0;
    for (let i = 0; i < chapters.length; i++) {
      if (chapters[i].startIndex <= idx) last = i;
    }
    return last;
  };

  // ---------------------------------------------------------------------------
  // Show a slide by index (clamped). Handles animation replay.
  // ---------------------------------------------------------------------------
  const show = (idx) => {
    if (idx < 0) idx = 0;
    if (idx >= slides.length) idx = slides.length - 1;
    if (idx === current && slides[idx].classList.contains('active')) {
      // already shown, but user may want to replay animations — do it
      replayAnimations(slides[idx]);
      return;
    }
    current = idx;

    slides.forEach((s, i) => {
      if (i === idx) {
        s.classList.remove('active');
        // Force reflow so removing + re-adding .active restarts child animations
        // eslint-disable-next-line no-unused-expressions
        void s.offsetWidth;
        s.classList.add('active');
      } else {
        s.classList.remove('active');
      }
    });

    // Progress bar — fill = (current+1) / total, so last slide = 100%
    const pct = ((idx + 1) / slides.length) * 100;
    progressFill.style.width = pct + '%';

    // Counter
    counter.textContent = `${idx + 1} / ${slides.length}`;

    // Chapter highlight
    const curCh = getCurrentChapter(idx);
    chapterBtns.forEach((btn, i) => btn.classList.toggle('active', i === curCh));

    // URL hash (deep-linkable, replaceState so back button still leaves the deck)
    try {
      history.replaceState(null, '', '#' + (idx + 1));
    } catch (_) { /* ignore file:// hash quirks */ }
  };

  const replayAnimations = (slide) => {
    slide.classList.remove('active');
    // eslint-disable-next-line no-unused-expressions
    void slide.offsetWidth;
    slide.classList.add('active');
  };

  // ---------------------------------------------------------------------------
  // Keyboard navigation
  //   ← / ↑ / PageUp      → previous
  //   → / ↓ / Space / PgDn → next
  //   Home / End           → first / last
  //   F                    → toggle fullscreen
  // ---------------------------------------------------------------------------
  window.addEventListener('keydown', (e) => {
    // Ignore when typing in a form field (future-proofing)
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || e.target?.isContentEditable) return;

    switch (e.key) {
      case 'ArrowRight':
      case 'ArrowDown':
      case 'PageDown':
      case ' ':
        e.preventDefault();
        show(current + 1);
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
      case 'PageUp':
        e.preventDefault();
        show(current - 1);
        break;
      case 'Home':
        e.preventDefault();
        show(0);
        break;
      case 'End':
        e.preventDefault();
        show(slides.length - 1);
        break;
      case 'f':
      case 'F':
        e.preventDefault();
        toggleFullscreen();
        break;
      default:
        break;
    }
  });

  // ---------------------------------------------------------------------------
  // Sidebar chapter click-to-jump
  // ---------------------------------------------------------------------------
  chaptersNav.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-jump]');
    if (!btn) return;
    show(parseInt(btn.dataset.jump, 10));
  });

  // ---------------------------------------------------------------------------
  // Control buttons (prev / next / fullscreen)
  // ---------------------------------------------------------------------------
  prevBtn.addEventListener('click', () => show(current - 1));
  nextBtn.addEventListener('click', () => show(current + 1));
  fsBtn.addEventListener('click', toggleFullscreen);

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      (document.documentElement.requestFullscreen
        || document.documentElement.webkitRequestFullscreen
        || (() => {})).call(document.documentElement);
    } else {
      (document.exitFullscreen
        || document.webkitExitFullscreen
        || (() => {})).call(document);
    }
  }

  // ---------------------------------------------------------------------------
  // Touch swipe (mobile / trackpad)
  // ---------------------------------------------------------------------------
  let touchStartX = 0;
  let touchStartY = 0;
  document.addEventListener('touchstart', (e) => {
    touchStartX = e.touches[0].clientX;
    touchStartY = e.touches[0].clientY;
  }, { passive: true });

  document.addEventListener('touchend', (e) => {
    const dx = e.changedTouches[0].clientX - touchStartX;
    const dy = e.changedTouches[0].clientY - touchStartY;
    // Horizontal swipe dominates, must be at least 60px
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) {
      show(current + (dx < 0 ? 1 : -1));
    }
  }, { passive: true });

  // ---------------------------------------------------------------------------
  // Hash deep link on load
  // ---------------------------------------------------------------------------
  const initial = parseInt(location.hash.slice(1), 10);
  const startIdx = isNaN(initial) ? 0 : Math.max(0, Math.min(slides.length - 1, initial - 1));

  // Listen for hashchange so external navigation still works
  window.addEventListener('hashchange', () => {
    const n = parseInt(location.hash.slice(1), 10);
    if (!isNaN(n)) show(n - 1);
  });

  // ---------------------------------------------------------------------------
  // Utility
  // ---------------------------------------------------------------------------
  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  // ---------------------------------------------------------------------------
  // Kick off
  // ---------------------------------------------------------------------------
  show(startIdx);
  deck.focus();
})();
