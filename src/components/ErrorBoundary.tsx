import { Component, type ErrorInfo, type ReactNode } from 'react';
import { appLog } from '../lib/appLog';

interface Props {
  children: ReactNode;
  /** Ce qui s'affiche à la place, avec de quoi réessayer (remonter le contenu). */
  fallback: (error: Error, retry: () => void) => ReactNode;
  /** Partie de l'interface, pour le journal (« feuille », « onglet »). */
  where: string;
}

interface State {
  error: Error | null;
}

/**
 * Limite d'erreur : une erreur levée en affichant une feuille ou un onglet (rendu, effet) ne
 * démonte plus toute l'application, seulement cette partie, remplacée par `fallback`. Sans
 * elle, React vide la fenêtre entière ; l'espace de travail étant rouvert tel quel au démarrage,
 * l'application restait inutilisable.
 *
 * Astuce React : seule une classe peut être une limite d'erreur (`getDerivedStateFromError`
 * pour afficher le remplacement, `componentDidCatch` pour noter l'erreur) ; il n'existe pas de
 * hook équivalent. Elle n'attrape pas les erreurs des gestionnaires d'événements ni du code
 * asynchrone, qui ne démontent rien.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: unknown): State {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    const stack = info.componentStack?.trim().split('\n').slice(0, 6).join(' ← ') ?? '';
    appLog.error(
      `erreur d'affichage (${this.props.where}) : ${String(error)}${stack ? ` [${stack}]` : ''}`,
    );
  }

  private retry = () => this.setState({ error: null });

  render() {
    return this.state.error
      ? this.props.fallback(this.state.error, this.retry)
      : this.props.children;
  }
}
