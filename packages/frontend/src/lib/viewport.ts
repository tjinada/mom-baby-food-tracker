/**
 * Keeps pop-up panels clear of the on-screen keyboard.
 *
 * On an iPhone the keyboard slides over the page without shrinking it, so a panel pinned to the bottom of the
 * screen ends up behind the keys. The visual viewport is the part actually visible; its size and offset are
 * published as CSS variables (--vvh, --vvt) and panels size themselves from those.
 */
export function watchViewport(): void {
  const vv = window.visualViewport;
  if (!vv) return;
  const root = document.documentElement;
  const apply = () => {
    // Pinch-zoom also changes the visual viewport; only the keyboard should move panels
    if (vv.scale > 1.01) return;
    root.style.setProperty('--vvh', `${Math.round(vv.height)}px`);
    root.style.setProperty('--vvt', `${Math.round(vv.offsetTop)}px`);
    root.toggleAttribute('data-keyboard', window.innerHeight - vv.height > 120);
  };
  vv.addEventListener('resize', apply);
  vv.addEventListener('scroll', apply);
  apply();

  // Once the keyboard has opened, bring the field being typed in into the visible part of its panel
  document.addEventListener('focusin', (e) => {
    const t = e.target as HTMLElement | null;
    if (!t || !t.matches('input, textarea, select') || !t.closest('[role="dialog"], [role="alertdialog"]')) return;
    window.setTimeout(() => {
      if (document.activeElement === t && root.hasAttribute('data-keyboard')) t.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, 350);
  });
}
