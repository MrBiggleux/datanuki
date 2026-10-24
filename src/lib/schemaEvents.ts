// Structure d'une base modifiée (fenêtres de conception) : les vues ouvertes qui la montrent
// (diagrammes) relisent ce qui a changé.

type Listener = (change: { tabId: string; schema: string; table?: string }) => void;

const listeners = new Set<Listener>();

/** Écoute les changements ; renvoie la fonction qui arrête l'écoute. */
export function onSchemaChanged(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function emitSchemaChanged(tabId: string, schema: string, table?: string) {
  for (const listener of listeners) listener({ tabId, schema, table });
}
