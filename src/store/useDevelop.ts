import { useEffect } from 'react';
import { useEditorStore as store } from './useEditorStore';
import { develop } from '../engine/develop';

export function useDevelop() {
  const photo = store((s) => s.photoBlob);
  const meta = store((s) => s.meta);
  const original = store((s) => s.previewSource);
  const settings = store((s) => s.editState.develop);

  useEffect(() => {
    let stale = false;
    if (!photo || !original || !meta || Object.keys(settings).length === 0) {
      store.setState({ developed: null, developing: false });
      return;
    }
    store.setState({ developing: true });
    const timer = setTimeout(() => {
      develop(
        photo,
        meta.name,
        settings,
        Math.min(1024, Math.max(meta.width, meta.height)),
        false,
        meta.hasTransparency ? original : undefined,
        () => stale,
      )
        .then((canvas) => {
          if (!stale) store.setState({ developed: canvas, developing: false });
        })
        .catch((err) => {
          if (!stale) {
            store.setState({ developing: false });
            store
              .getState()
              .showToast(
                'Could not render this edit. Undo it or reset the tool. ' +
                  String(err.message).slice(0, 120),
                'error',
              );
          }
        });
    }, 55);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [photo, original, meta, settings]);
}
