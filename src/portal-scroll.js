import {useLayoutEffect, useRef} from 'react';

const storageKey = 'nexcare.portal-scroll.v1';

export function clearPortalScroll() {
  try { sessionStorage.removeItem(storageKey); } catch {}
}

function readReloadPosition(route) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey));
    if (performance.getEntriesByType('navigation')[0]?.type === 'reload' &&
        saved?.route === route && Number.isFinite(saved.y) && saved.y > 0) return saved.y;
  } catch {}
  return null;
}

export function usePortalScroll(route, ready) {
  const frame = useRef(null);
  const pending = useRef(null);
  const initialized = useRef(null);
  const canSave = useRef(false);
  useLayoutEffect(() => { canSave.current = ready; }, [ready]);

  useLayoutEffect(() => {
    const hash = location.hash;
    // Strict Mode runs setup twice. Consume the stored position only once per route.
    if (initialized.current !== route) {
      initialized.current = route;
      pending.current = readReloadPosition(route);
      clearPortalScroll();
    }

    const cancel = () => { pending.current = null; };
    const cancelOnKey = event => {
      if (['Tab','ArrowUp','ArrowDown','PageUp','PageDown','Home','End',' '].includes(event.key)) cancel();
    };
    const save = () => {
      if (!canSave.current || location.hash !== hash) return;
      const y = pending.current ?? window.scrollY;
      clearPortalScroll();
      if (y > 0) {
        try { sessionStorage.setItem(storageKey, JSON.stringify({route, y})); } catch {}
      }
    };
    window.addEventListener('pagehide', save);
    window.addEventListener('wheel', cancel, {passive:true});
    window.addEventListener('pointerdown', cancel);
    window.addEventListener('keydown', cancelOnKey);
    return () => {
      window.removeEventListener('pagehide', save);
      window.removeEventListener('wheel', cancel);
      window.removeEventListener('pointerdown', cancel);
      window.removeEventListener('keydown', cancelOnKey);
    };
  }, [route]);

  useLayoutEffect(() => {
    if (!ready || pending.current === null || !frame.current) return;
    function restore() {
      const y = pending.current;
      const scroller = document.scrollingElement;
      if (y === null || !scroller || scroller.scrollHeight - scroller.clientHeight < Math.floor(y)) return;
      pending.current = null;
      window.scrollTo({top:y, behavior:'instant'});
    }
    restore();
    if (pending.current === null) return;
    const observer = new ResizeObserver(restore);
    observer.observe(frame.current);
    window.addEventListener('resize', restore);
    const timeout = window.setTimeout(() => {
      pending.current = null;
      observer.disconnect();
      window.removeEventListener('resize', restore);
    }, 5000);
    return () => {
      window.clearTimeout(timeout);
      observer.disconnect();
      window.removeEventListener('resize', restore);
    };
  }, [route, ready]);

  return frame;
}
