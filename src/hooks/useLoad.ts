import { useCallback, useEffect, useState } from 'react';
import { errorText } from '../store/toasts';

/**
 * Lecture d'une section : lancée au premier affichage, relue par `reload`. Astuce React : une
 * lecture remplacée (relancée avant la fin) est ignorée grâce au compteur `run`.
 */
export function useLoad<V>(load: () => Promise<V>) {
  const [state, setState] = useState<{ data?: V; error?: string; loading: boolean }>({
    loading: true,
  });
  const [run, setRun] = useState(0);
  useEffect(() => {
    let live = true;
    load().then(
      (data) => live && setState({ data, loading: false }),
      (error) => live && setState((s) => ({ ...s, error: errorText(error), loading: false })),
    );
    return () => {
      live = false;
    };
    // `load` change à chaque rendu : seul le compteur relance la lecture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run]);
  // Relecture : « en cours » posé ici, dans l'événement, plutôt que dans l'effet.
  const reload = useCallback(() => {
    setState((s) => ({ ...s, loading: true }));
    setRun((r) => r + 1);
  }, []);
  return { ...state, reload };
}
