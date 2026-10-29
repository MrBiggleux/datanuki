# Aides IA

Facultatives et **désactivées par défaut** : tant que l'interrupteur de Réglages › IA est
éteint, aucun bouton lié à l'IA n'apparaît et rien n'est envoyé. La couche des fournisseurs
est reprise de Makeneko et Gitsune (même code, mêmes réglages) : une correction dans l'une se
reporte dans les autres. Le fournisseur « compatible OpenAI » est repris de Kodama.

## Ce que font les aides

| Aide                      | Où                                                                  | Envoyé                                                              |
| ------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Écrire du SQL             | Bouton IA de la barre d'outils, ou Ctrl+K (⌘K) dans l'éditeur       | Demande, instruction à modifier (ou rien), schéma                   |
| Expliquer une erreur      | Onglet de résultat en erreur, « Expliquer l'erreur »                | Instruction, message d'erreur de la base, schéma                    |
| Expliquer une requête     | Menu des aides IA (instruction sous le curseur ou sélection)        | Instruction, schéma                                                 |
| Expliquer un plan         | Panneau Plan d'exécution, ou menu des aides IA                      | Instruction, plan (opérations, coûts, temps, alertes)               |
| Aider à optimiser         | Menu des aides IA, ou panneau Plan                                  | Instruction, plan estimé (lu au besoin), schéma avec index          |
| Choisir avec l'IA         | Fenêtre Entity Framework, panneau « Tables et vues » d'un diagramme | Description, noms et structure des objets proposés                  |
| Relire le modèle          | Fenêtre Entity Framework (EDMX attaché ou généré)                   | Résumé du modèle, écart avec la base, structure des tables          |
| Expliquer les changements | Fenêtre Entity Framework, après « Analyser » une mise à jour        | Résumé du modèle, changements, structure des tables                 |
| Améliorer avec l'IA       | Fenêtre Entity Framework (EDMX attaché ou généré)                   | Résumé du modèle, demande, relecture affichée, structure des tables |
| Documenter avec l'IA      | Menu d'un schéma, d'une table ou d'une vue de l'arborescence        | Structure et commentaires des objets choisis, par lots ; demande    |

- **Jamais de données** : seule la structure du schéma part (tables et vues, colonnes et
  types, clés primaires et étrangères, index des tables concernées, **commentaires** de la base
  qui en décrivent le sens, en fin de ligne ; `lib/aiContext.ts`), avec le SQL et l'erreur ou
  le plan. Ni lignes de résultat, ni valeurs par défaut.
- **Index du schéma** (`lib/schemaIndex.ts`) : cette structure est lue en arrière-plan dès la
  connexion (deux secondes après, pour laisser passer les premières requêtes), en quelques
  requêtes groupées (l'instantané de la comparaison de schémas, `compare.rs`), relue après une
  modification de la structure et au-delà de dix minutes. Les tables citées par le SQL ou la
  demande sont détaillées d'abord, suivies de celles qu'une clé étrangère leur relie (de quoi
  écrire les jointures). Le panneau « Assistant IA » dit ce que l'IA connaît et permet de
  relire la structure.
- **Documenter avec l'IA** : l'IA propose les **commentaires** des tables, des vues et de
  leurs colonnes (COMMENT ON, `MS_Description`, COMMENT de MySQL) d'après leur structure, par
  lots de 10 objets ; ceux qui ne sont que devinés d'après le nom sont marqués « À vérifier ».
  Chacun est relu, corrigé, approuvé ou refusé ; seuls les approuvés forment le script
  (`lib/ddl/documentation.ts`), affiché puis exécuté comme celui des fenêtres de conception.
  Une base ainsi documentée se décrit ensuite d'elle-même aux autres aides IA.
- Les tables citées par l'instruction ou la demande sont décrites en premier ; les autres
  suivent tant que la place le permet (moins pour un modèle local), puis seulement leur nom.
- Une optimisation sans plan affiché lit un **plan estimé** (EXPLAIN, jamais un plan réel qui
  exécuterait l'instruction).
- Rien n'est exécuté : la requête écrite arrive dans l'éditeur au fil de l'eau, sélectionnée
  (Ctrl+Entrée l'exécute après relecture), avec « Revenir au texte précédent ». Les réponses
  arrivent dans le panneau ancrable **Assistant IA** (à droite d'origine) : leurs blocs SQL
  s'insèrent dans l'éditeur ou remplacent l'instruction d'origine. Sur Salesforce, les
  consignes passent au **SOQL** (`SOQL_RULES` de `ai.rs`, noms de relation dans la structure :
  `SchemaParts.soql`). Elles sont **gardées par
  connexion** (`ai-answers.json` du dossier de configuration, 300 au plus, `answers.rs`) :
  vue « Cette feuille » ou « Historique » (par jour, repliées, filtrables), relues sans les
  redemander ; la demande (SQL, plan, message d'erreur) y figure, jamais de données.
- **Entity Framework et diagrammes** : « Choisir avec l'IA » coche les tables et vues (et,
  pour un modèle, les fonctions et procédures) d'un sujet décrit, tables de liaison comprises,
  et propose l'espace de noms du modèle ; rien n'est généré sans « Générer ». « Relire le
  modèle » envoie le **résumé du modèle conceptuel** (`edmxSummary` : entités, tables,
  clés, propriétés et types, navigations, associations, imports de fonctions) pour un avis
  (clés, noms des navigations, types, clés étrangères manquantes) ; après « Analyser », la
  liste des changements s'y ajoute, et « Expliquer les changements » en décrit l'effet sur le
  code C# avant l'enregistrement.
- **Améliorer avec l'IA** : l'IA propose des modifications du modèle conceptuel, en JSON —
  renommer une entité, un ensemble, une propriété, une navigation ou un import de fonction,
  marquer une colonne de version comme jeton de concurrence — d'après la demande du
  développeur (sinon les conventions de C# et d'EF) et la relecture affichée. Chacune est
  **contrôlée** (`lib/edmx/refactor.ts` : identifiant C#, mot réservé, nom déjà pris, nom de
  l'entité, cible introuvable), puis **approuvée ou refusée** une à une, son nom corrigé au
  besoin ; seules les approuvées sont écrites, ensemble (EDMX et `.edmx.diagram`). Les
  tables, colonnes et correspondances ne changent pas : une mise à jour depuis la base garde
  ces noms, comme ceux choisis dans le concepteur de Visual Studio.
- Les réponses arrivent au fil de l'eau (évènement `datanuki://ai`) et s'arrêtent à tout
  moment (`ai_cancel`) ; elles restent dans le panneau pendant la session.

## Fournisseurs

| Fournisseur       | Accès                                                                                 |
| ----------------- | ------------------------------------------------------------------------------------- |
| Claude            | Clé d'API Anthropic (Messages API)                                                    |
| GitHub Copilot    | Abonnement, par la CLI `copilot` (installée et connectée depuis Réglages)             |
| Gemini            | Clé d'API Google (`streamGenerateContent`)                                            |
| ChatGPT           | Clé d'API OpenAI (Responses API, `store: false`)                                      |
| Modèle local      | Serveur compatible OpenAI : LM Studio (1234), Ollama (11434), Jan, llama.cpp          |
| Compatible OpenAI | Point d'accès « Chat Completions » choisi (Azure OpenAI, Mistral, OpenRouter…) et clé |

**Compatible OpenAI** : l'adresse de l'API (`https://api.mistral.ai/v1`,
`https://openrouter.ai/api/v1`, `https://<ressource>.openai.azure.com/openai/v1`, une passerelle
d'entreprise…) et une clé personnelle, envoyée en `Authorization: Bearer` à cette adresse
seulement, par le client HTTP ordinaire (proxy du système). « Tester » lit la liste de ses
modèles (`GET /models`) : adresse joignable et clé acceptée (401 / 403 : clé refusée) ; la
vérification des clés des autres fournisseurs (`ai_check`) refuse ce fournisseur, pour que sa
clé ne parte jamais vers l'adresse d'un autre. Les prix et la conservation des données sont
ceux du fournisseur choisi.

Connexion de GitHub Copilot (Réglages › IA › Se connecter) : `copilot login --device-code`. Le
code à usage unique affiché par la CLI est montré dans les réglages, copié dans le
presse-papiers, et la page `https://github.com/login/device` ouverte ; la CLI garde seule le
jeton obtenu. Le flux par le navigateur (`--web-flow`, retour sur un port local) aboutissait à
une erreur 500 de GitHub lancé depuis l'application ; une CLI antérieure à 1.0.77 (sans
`--device-code`) est relancée avec `copilot login` seul.

Les clés sont rangées dans le trousseau du système (service `datanuki`, comptes
`ai:anthropic`, `ai:openai`, `ai:gemini`, `ai:compatible`, à côté des mots de passe des
connexions), jamais dans un fichier ni renvoyées à l'interface.

## Poste géré

La variable d'environnement `DATANUKI_AI` l'emporte sur les réglages :

- `off` (ou `0`, `false`, `no`, `disabled`) : aides IA désactivées, rien n'apparaît ;
- `local` : seul le modèle local est permis, rien ne quitte la machine (le point d'accès
  compatible OpenAI, en ligne, est refusé).

## Code

- `src-tauri/src/ai.rs` : fournisseurs, flux SSE, consignes (`sql_prompt`, y compris
  `pick-objects`, `review-model`, `explain-changes`, `propose-model-changes`) ; `copilot.rs` :
  GitHub Copilot CLI ; `assist.rs` : commandes Tauri, règle du poste, clés au trousseau.
- Interface : `lib/assist.ts` (fournisseurs, modèles, prix), `store/assist.ts` (état, flux),
  `lib/aiContext.ts` (schéma et plan en texte), `lib/aiActions.ts` (demandes),
  `lib/aiInsert.ts` (place du SQL écrit), `lib/markdown.ts` (lecture des réponses),
  `lib/aiModel.ts` (sélection lue en JSON, changements en texte), `edmxSummary`
  (`lib/edmx/edmx.ts`), modifications contrôlées et appliquées par `lib/edmx/refactor.ts`
  (testé, validé par EF 6), `components/AiPickForm.tsx`, `designer/ModelAiAnswer.tsx`,
  `designer/ModelChangesPanel.tsx` (revue), `lib/aiComments.ts` et
  `designer/CommentsDialog.tsx` (commentaires proposés),
  `store/aiAnswers.ts`, `components/dialogs/AiSettings.tsx`,
  `components/workspace/SqlAiPanel.tsx`, `AssistantPanel.tsx`, `components/AiAnswerView.tsx` ;
  démo : `lib/backend/demoAi.ts` (réponses préparées, clé de 8 caractères ou plus).
- Erreurs `ai*` et `copilot*` de `crates/datanuki-core/src/error.rs`, traduites dans
  `i18n/locales/*/errors.ts`.
