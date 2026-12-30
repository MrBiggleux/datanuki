/** Aides IA : réglages (fournisseur, modèle, clé), écriture de requêtes, explications. */
export const assist = {
  intro:
    'Datanuki peut écrire une requête d’après votre demande, expliquer une erreur, une requête ou un plan d’exécution, et aider à optimiser une requête, avec le modèle de votre choix. Rien n’est envoyé tant que vous ne le demandez pas, et seulement la structure du schéma (tables, colonnes, clés, index), le SQL et l’erreur ou le plan ; jamais les données de vos bases, sauf l’échantillon que vous choisissez de joindre (ci-dessous).',
  enabled: 'Fonctions IA',
  enabledDesc:
    'Écriture de requêtes, explications et pistes d’optimisation. Désactivées, rien de ce qui touche à l’IA n’apparaît dans Datanuki et rien n’est envoyé (réglage par défaut).',
  policyOff:
    'Les fonctions IA sont désactivées sur ce poste par son administrateur (variable DATANUKI_AI).',
  policyLocal:
    'Sur ce poste, seul un modèle local est permis (variable DATANUKI_AI) : rien ne quitte la machine.',
  policyNoData:
    'Sur ce poste, aucune donnée n’est jamais envoyée à l’IA (variable DATANUKI_AI) : seulement la structure du schéma, sans échantillon.',
  provider: 'Fournisseur',
  providerDesc: 'Le fournisseur reçoit seulement ce que vous lui demandez de traiter.',
  providers: {
    anthropic: 'Claude',
    openai: 'ChatGPT',
    gemini: 'Gemini',
    copilot: 'GitHub Copilot',
    local: 'Modèle local',
    compatible: 'Compatible OpenAI',
  },
  providerHints: {
    anthropic: 'Anthropic, clé d’API',
    openai: 'OpenAI, clé d’API',
    gemini: 'Google, clé d’API',
    copilot: 'Votre abonnement, par sa CLI',
    local: 'LM Studio, Ollama…',
    compatible: 'Votre point d’accès et sa clé',
  },
  model: 'Modèle',
  modelDesc:
    'Prix par million de jetons (entrée / sortie), facturés par le fournisseur sur votre compte. Une demande en utilise quelques milliers (davantage pour un grand schéma).',
  modelHints: {
    fast: 'Le plus rapide et le moins cher',
    balanced: 'Rapide et plus fin',
    capable: 'Le plus capable',
  },
  key: 'Clé d’API',
  keyDesc: 'Rangée dans le trousseau du système, jamais dans un fichier.',
  keyNotes: {
    anthropic: 'Clé de l’API Claude, créée dans la console d’Anthropic et facturée à l’usage.',
    openai: 'Clé de l’API d’OpenAI, facturée à l’usage : un abonnement ChatGPT ne la fournit pas.',
    gemini:
      'Clé de l’API Gemini, créée dans Google AI Studio. Prix de lancement : Google les relève fin 2026 (Flash et Argon).',
  },
  keySaved: 'Clé enregistrée dans le trousseau',
  createKey: 'Créer une clé',
  save: 'Enregistrer',
  verify: 'Vérifier',
  remove: 'Supprimer la clé',
  verified: 'Clé valide',
  saved: 'Clé enregistrée',
  removed: 'Clé supprimée',
  checkFailed: 'Clé non vérifiée',
  saveFailed: 'Enregistrement de la clé impossible',
  local: {
    server: 'Serveur',
    serverDesc:
      'Logiciel qui fait tourner le modèle sur votre machine. Démarrez son serveur local (LM Studio : onglet Developer › Start Server ; Ollama : lancé avec l’application).',
    custom: 'Autre (adresse à saisir)',
    url: 'Adresse de l’API',
    checking: 'Connexion au serveur…',
    reachable: {
      one: 'Serveur joignable : {count} modèle disponible',
      other: 'Serveur joignable : {count} modèles disponibles',
    },
    connected: {
      one: 'Serveur local joignable : {count} modèle',
      other: 'Serveur local joignable : {count} modèles',
    },
    test: 'Tester',
    download: 'Télécharger {name}',
    modelDesc: 'Modèle téléchargé sur le serveur, à choisir dans la liste ou à saisir.',
    modelPlaceholder: 'Choisissez un modèle',
    noModels:
      'Aucun modèle sur ce serveur : téléchargez-en un (par exemple Qwen3 ou Gemma 3), puis cliquez sur « Tester ».',
    unknownModel:
      'Ce modèle n’est pas proposé par le serveur : choisissez-en un dans la liste (ou chargez-le dans le serveur).',
    note: 'Rien ne quitte votre machine et aucune clé n’est nécessaire. Un modèle local est plus lent et moins précis qu’un modèle en ligne : Datanuki lui envoie moins de contexte, et une fenêtre de contexte d’au moins 8 000 jetons (réglage du serveur) est conseillée.',
  },
  compatible: {
    urlDesc:
      'Point d’accès « Chat Completions » compatible OpenAI (Azure OpenAI, Mistral, OpenRouter, une passerelle d’entreprise…), avec votre clé personnelle.',
    examples: 'Exemples : {list}',
    modelDesc:
      'Nom du modèle chez ce fournisseur ; « Tester » liste ceux qu’il propose (et vérifie la clé).',
    note: 'La demande part vers cette adresse avec votre clé, rangée dans le trousseau du système. Les prix et la conservation des données sont ceux de ce fournisseur.',
  },
  copilot: {
    cli: 'GitHub Copilot CLI',
    detecting: 'Recherche de la CLI…',
    installed: 'Version {version} installée : Datanuki la lance pour chaque demande.',
    missing: 'Introuvable : installez-la, puis cliquez sur « Rechercher ».',
    install: 'Installer',
    detect: 'Rechercher',
    login: 'Connexion',
    loginDesc:
      'Avec votre compte GitHub et son abonnement Copilot (personnel ou d’entreprise) : Datanuki ne voit aucun jeton. Une session de GitHub CLI (gh) convient aussi.',
    loginButton: 'Se connecter',
    switchAccount: 'Changer de compte',
    connected: 'Connectée',
    disconnected: 'Non connectée',
    notConnected: 'Aucune connexion trouvée.',
    viaLogin:
      'Connectée à GitHub en tant que @{login} (copilot login) ; en cas de jeton expiré, Datanuki vous le dira à la première demande.',
    viaConfig: 'Connectée à GitHub (jeton dans la configuration de Copilot CLI).',
    viaGh: 'Connectée par la session de GitHub CLI (gh) en tant que @{login}.',
    viaEnv:
      'Identifiée par la variable d’environnement {variable}, qui passe avant tout compte connecté.',
    loggingIn: 'En attente de l’autorisation sur GitHub…',
    codeHint:
      'Saisissez ce code sur la page de GitHub ouverte dans le navigateur (il est déjà copié), puis autorisez l’accès.',
    copyCode: 'Copier le code',
    codeCopied: 'Code copié',
    openGithub: 'Ouvrir la page de GitHub',
    loggedIn: 'GitHub Copilot CLI connectée',
    loginFailed: 'Connexion impossible : lancez « copilot login » dans un terminal',
    modelDesc:
      '« auto » laisse Copilot choisir ; sinon, choisissez un modèle de votre abonnement dans la liste, ou saisissez son nom.',
    modelsLoading: 'Lecture des modèles de votre abonnement…',
    modelsFailed:
      'Liste des modèles illisible (une mise à jour de Copilot CLI peut suffire) : {error}',
    models: {
      one: '{count} modèle proposé par votre abonnement.',
      other: '{count} modèles proposés par votre abonnement.',
    },
    note: 'Chaque demande compte dans l’usage de votre abonnement Copilot. Le modèle n’a accès à aucun outil : il ne lit ni ne modifie rien sur votre machine.',
  },
  write: {
    generate: 'Rédiger',
    stop: 'Arrêter',
    close: 'Fermer l’aide IA',
    writing: 'Rédaction en cours…',
    setup: 'Les aides IA ne sont pas encore configurées (fournisseur et clé d’API).',
    openSettings: 'Ouvrir Réglages › IA',
  },
  sql: {
    open: 'Écrire avec l’IA',
    title: 'Que doit faire la requête ?',
    titleEdit: 'Que changer dans l’instruction ?',
    placeholder: 'Ex. : les 10 clients qui ont le plus commandé cette année, avec leur ville',
    placeholderEdit: 'Ex. : ajoute le nom du service et trie par salaire décroissant',
    modeNew: 'Nouvelle requête',
    modeEdit: 'Modifier l’instruction',
    modeSelection: 'Modifier la sélection',
    desc: 'La structure du schéma (tables, colonnes, clés), l’instruction à modifier et votre demande sont envoyées au modèle choisi, jamais de données. La proposition arrive dans l’éditeur : relisez-la avant de l’exécuter.',
    descSamples:
      'La structure du schéma, un échantillon des tables citées (colonnes sensibles masquées), l’instruction à modifier et votre demande sont envoyés au modèle choisi. La proposition arrive dans l’éditeur : relisez-la avant de l’exécuter.',
    proposed: 'Requête proposée par l’IA : relisez-la avant de l’exécuter.',
    undo: 'Revenir au texte précédent',
    failed: 'Rédaction de la requête impossible',
  },
  actions: {
    menu: 'Aides IA',
    write: 'Écrire du SQL…',
    explainQuery: 'Expliquer la requête',
    optimize: 'Aider à optimiser la requête',
    explainPlan: 'Expliquer le plan',
    explainError: 'Expliquer l’erreur',
    chat: 'Discuter avec l’IA…',
    noStatement: 'Placez le curseur sur une instruction, ou sélectionnez-la.',
  },
  structureFailed: 'Structure de {schema} illisible : l’IA ne connaît pas vos tables',
  noStructure:
    'Aucune table dans le schéma {schema} : choisissez celui de vos objets dans la barre d’outils pour que l’IA les connaisse',
  panel: {
    title: 'Assistant IA',
    indexing: 'Lecture de la structure de {schema}…',
    indexed: '{schema} : {tables} tables et vues, {relations} clés étrangères connues de l’IA',
    indexFailed: 'Structure de {schema} illisible : relue à la prochaine demande',
    indexHint:
      'Tables, colonnes, clés et index lus en arrière-plan pour les demandes à l’IA (jamais les données)',
    reindex: 'Relire la structure',
    empty: 'Les réponses de l’IA (erreurs, requêtes, plans, optimisations) apparaîtront ici.',
    emptyHint: 'Menu Aides IA de la barre d’outils, ou boutons des panneaux Résultats et Plan.',
    kinds: {
      'explain-error': 'Erreur expliquée',
      'explain-query': 'Requête expliquée',
      'explain-plan': 'Plan expliqué',
      optimize: 'Pistes d’optimisation',
      chat: 'Question',
      'explain-finding': 'Constat expliqué',
      'checkup-summary': 'Plan d’action du bilan',
    },
    sheetTitle: 'Proposition de l’IA',
    views: { sheet: 'Cette feuille', chat: 'Discussion', history: 'Historique' },
    historyFilter: 'Filtrer l’historique…',
    historyEmpty: 'Aucune réponse gardée pour cette connexion',
    historyHint:
      'Réponses de l’IA gardées pour cette connexion (300 au plus), à relire sans les redemander.',
    clearHistory: 'Effacer l’historique de la connexion',
    confirmClearHistory: 'Effacer l’historique de l’assistant ?',
    confirmClearHistoryBody: {
      one: 'La réponse gardée pour cette connexion sera supprimée.',
      other: 'Les {count} réponses gardées pour cette connexion seront supprimées.',
    },
    today: 'Aujourd’hui',
    yesterday: 'Hier',
    expand: 'Déplier la réponse',
    collapse: 'Replier la réponse',
    writing: 'Le modèle rédige sa réponse…',
    stop: 'Arrêter',
    again: 'Demander à nouveau',
    remove: 'Retirer cette réponse',
    clear: 'Effacer les réponses',
    insert: 'Insérer dans l’éditeur',
    replace: 'Remplacer l’instruction',
    copy: 'Copier',
    copied: 'SQL',
    replaced: 'Instruction remplacée : relisez-la avant de l’exécuter.',
    notFound: 'Instruction introuvable dans l’éditeur : le SQL est inséré au curseur.',
    note: 'Le SQL, l’erreur ou le plan, et la structure du schéma sont envoyés au modèle choisi, jamais de données. Ses réponses sont à vérifier.',
    failed: 'Demande à l’IA impossible',
    cancelled: 'Réponse interrompue.',
  },
  chat: {
    placeholder:
      'Posez une question sur les bases de données : une erreur vue dans une application, une requête, un choix de conception…',
    send: 'Envoyer',
    sendHint: 'Entrée envoie, Maj+Entrée va à la ligne',
    attach: 'Joindre l’instruction sous le curseur',
    attached: 'Instruction jointe',
    newThread: 'Nouvelle discussion',
    newThreadHint:
      'Repartir de zéro : l’IA oublie les échanges précédents (la discussion reste dans la liste)',
    empty: 'Discutez avec l’IA de vos bases de données',
    emptyHint:
      'Elle connaît la structure de {schema} (tables, colonnes, clés, index), jamais les données. Collez le message d’erreur exact pour une réponse précise.',
    examples: {
      appError:
        'Mon application renvoie « Violation of PRIMARY KEY constraint » en insérant une commande : d’où cela peut-il venir ?',
      timeout:
        'Que vérifier quand une application a des délais d’attente dépassés vers cette base ?',
      design: 'Comment historiser les changements de prix des produits ?',
    },
    note: 'Votre question, les échanges de la discussion, l’instruction jointe et la structure du schéma sont envoyés au modèle choisi, jamais de données. Ses réponses sont à vérifier.',
    you: 'Vous',
    emptyHintSamples:
      'Elle connaît la structure de {schema} (tables, colonnes, clés, index) et, échantillon coché, quelques lignes des tables citées. Collez le message d’erreur exact pour une réponse précise.',
    noteSamples:
      'Votre question, les échanges de la discussion, l’instruction jointe, la structure du schéma et un échantillon des tables citées (colonnes sensibles masquées) sont envoyés au modèle choisi. Ses réponses sont à vérifier.',
    threads: 'Discussions',
    threadsHint:
      'Discussions gardées pour cette connexion : rouvrez-en une pour la relire ou la poursuivre',
    threadsFilter: 'Chercher dans les discussions…',
    noThreads: 'Aucune discussion gardée',
    noThreadsHint: 'Vos discussions avec l’IA sont gardées ici, pour cette connexion.',
    exchanges: { one: '{count} échange', other: '{count} échanges' },
    resume: 'Rouvrir la discussion',
    removeThread: 'Supprimer la discussion',
    confirmRemoveThread: 'Supprimer la discussion ?',
    confirmRemoveThreadBody: {
      one: '« {title} » et son échange seront supprimés.',
      other: '« {title} » et ses {count} échanges seront supprimés.',
    },
    sampled: {
      one: 'Échantillon d’{count} table joint',
      other: 'Échantillon de {count} tables joint',
    },
  },
  design: {
    pickButton: 'Choisir avec l’IA',
    pickTitle: 'Choisir avec l’IA',
    pickPlaceholder:
      'Décrivez le modèle : « les commandes, leurs clients et leurs produits », « la paie sans l’historique »…',
    pickDiagramPlaceholder:
      'Décrivez le diagramme : « les commandes et leurs clients », « tout ce qui touche aux employés »…',
    pickDesc:
      'L’IA coche les objets utiles (et les tables de liaison) d’après la structure du schéma ; relisez les cases avant de continuer.',
    pick: 'Choisir',
    picking: 'Le modèle choisit les objets…',
    picked: { one: '{count} objet coché.', other: '{count} objets cochés.' },
    unknown: 'Absents des objets proposés : {names}.',
    unreadable: 'La réponse du modèle n’est pas une sélection lisible : reformulez la demande.',
    pickFailed: 'Choix par l’IA impossible',
    review: 'Relire le modèle',
    reviewHint:
      'L’IA relit le modèle conceptuel (noms, clés, navigations, types) et, après « Analyser », son écart avec la base.',
    explainChanges: 'Expliquer les changements',
    improve: 'Améliorer avec l’IA',
    improveHint:
      'L’IA propose des modifications du modèle (renommages, jetons de concurrence) : vous approuvez ou refusez chacune avant l’enregistrement.',
    improveTitle: 'Modifications du modèle proposées par l’IA',
    improvePlaceholder:
      'Ce que l’IA doit améliorer (facultatif) : « noms C# en PascalCase », « navigations explicites », « noms en français »…',
    improveDesc:
      'Renommages (entités, ensembles, propriétés, navigations, imports de fonctions) et jetons de concurrence. La base, les tables et les correspondances ne changent pas.',
    withReview: 'La relecture affichée est jointe à la demande.',
    propose: 'Proposer',
    proposing: 'Le modèle prépare ses propositions…',
    proposeFailed: 'Propositions de l’IA impossibles',
    unreadableChanges:
      'La réponse du modèle n’est pas une liste de modifications lisible : reformulez la demande.',
    noProposal: 'Aucune modification proposée : le modèle semble déjà correct.',
    approvedCount: {
      one: '{count} approuvée sur {total}',
      other: '{count} approuvées sur {total}',
    },
    approve: 'Approuver',
    refuse: 'Refuser',
    approveAll: 'Tout approuver',
    refuseAll: 'Tout refuser',
    undoDecision: 'Revenir sur la décision',
    decisions: { pending: 'En attente', approved: 'Approuvée', refused: 'Refusée' },
    newName: 'Nouveau nom de {target}',
    concurrencyLabel: 'jeton de concurrence',
    changeKinds: {
      'rename-entity': 'Entité',
      'rename-set': 'Ensemble',
      'rename-property': 'Propriété de {entity}',
      'rename-navigation': 'Navigation de {entity}',
      'rename-function': 'Import de fonction',
      concurrency: 'Propriété de {entity}',
    },
    changeErrors: {
      'not-found': 'Introuvable dans le modèle.',
      'invalid-name': 'Nom invalide : lettres, chiffres et « _ », sans commencer par un chiffre.',
      keyword: 'Mot réservé de C#.',
      taken: 'Nom déjà utilisé.',
      'same-as-type': 'Un membre ne peut pas porter le nom de son entité.',
      unchanged: 'Rien ne change.',
    },
    conflicts:
      'Certaines modifications approuvées entrent en conflit entre elles : corrigez leur nom ou refusez-les.',
    save: {
      one: 'Enregistrer {count} modification',
      other: 'Enregistrer {count} modifications',
    },
    saveHint: 'Seules les modifications approuvées sont écrites dans l’EDMX.',
    saved: {
      one: 'Modèle modifié : {count} modification enregistrée',
      other: 'Modèle modifié : {count} modifications enregistrées',
    },
    saveFailed: 'Enregistrement du modèle impossible',
    afterSave:
      'Enregistré. Dans Visual Studio, relancez les modèles T4 (« Exécuter l’outil personnalisé ») pour régénérer les classes.',
    kinds: {
      'review-model': 'Relecture du modèle par l’IA',
      'explain-changes': 'Changements expliqués par l’IA',
    },
    note: 'Le résumé du modèle (entités, propriétés, associations) et la structure des tables sont envoyés au modèle choisi, jamais de données. Ses avis sont à vérifier ; rien n’est modifié.',
  },
  comments: {
    menu: 'Documenter avec l’IA…',
    title: 'Documenter avec l’IA',
    intro:
      'L’IA propose les commentaires des tables, des vues et de leurs colonnes d’après leur structure (noms, types, clés, relations), jamais leurs données. Relisez-les, corrigez-les, approuvez ou refusez chacun : seuls les approuvés forment le script.',
    objects: 'Tables et vues : {selected} sur {total}',
    undocumented: 'À documenter',
    missing: { one: '{count} commentaire manque', other: '{count} commentaires manquent' },
    complete: 'documentée',
    placeholder:
      'Contexte ou consignes (facultatif) : « application de gestion des congés », « phrases courtes », « toutes les colonnes »…',
    overwrite: 'Revoir aussi les commentaires existants',
    propose: 'Proposer',
    proposing: 'Le modèle rédige les commentaires… (lot {batch} sur {of})',
    failed: 'Commentaires de l’IA impossibles',
    unreadable:
      'La réponse du modèle n’est pas une liste de commentaires lisible : reformulez la demande.',
    unknown: {
      one: '{count} proposition écartée (table ou colonne introuvable).',
      other: '{count} propositions écartées (tables ou colonnes introuvables).',
    },
    none: 'Aucun commentaire proposé.',
    objectItself: 'Table ou vue',
    low: 'À vérifier',
    current: 'Actuel : {comment}',
    text: 'Commentaire de {name}',
    execute: { one: 'Poser {count} commentaire', other: 'Poser {count} commentaires' },
    saved: { one: '{count} commentaire posé', other: '{count} commentaires posés' },
  },
  samples: {
    title: 'Échantillon de données',
    mode: 'Joindre un échantillon',
    modes: {
      never: 'Jamais',
      ask: 'Au choix, à chaque demande',
      always: 'Toujours (décochable)',
      neverDesc:
        'Seule la structure du schéma part, jamais de données : la case n’apparaît ni dans « Écrire avec l’IA » ni dans la discussion.',
      askDesc:
        'Une case « Joindre un échantillon de données », décochée au départ, dans « Écrire avec l’IA » et dans la discussion : quelques lignes des tables citées aident l’IA à comprendre les valeurs (codes, formats) et à écrire des filtres justes.',
      alwaysDesc:
        'La case est cochée au départ dans « Écrire avec l’IA » et dans la discussion ; décochez-la pour une demande sans données.',
    },
    rows: 'Lignes par table',
    rowsDesc:
      'Premières lignes de chaque table citée par la demande ou liée par une clé ({tables} tables au plus). Valeurs raccourcies, binaires omis, colonnes sensibles (mots de passe, jetons, IBAN…) masquées.',
    rowsCount: { one: '{count} ligne', other: '{count} lignes' },
    attach: 'Joindre un échantillon de données',
    hint: '{rows} lignes de chaque table citée ({tables} au plus) sont lues et envoyées au modèle, colonnes sensibles masquées. Réglages › IA pour changer.',
    none: 'Échantillon : aucune table citée par la demande n’a pu être lue',
  },
  demo: {
    samples:
      'Échantillon reçu ({count} table(s)) : le vrai modèle s’en sert pour comprendre les valeurs.',
    chat: 'Réponse de démonstration à « {question} » sur {database} : le vrai modèle s’appuie sur la structure du schéma et sur les {turns} échange(s) précédent(s) de la discussion.\n\nPour vérifier une hypothèse, il propose une requête à exécuter vous-même :\n\n```sql\n{sql}\n```',
    commentTable: 'Données de « {name} » (rédigé d’après le nom).',
    commentId: 'Identifiant unique de la ligne.',
    commentRef: 'Référence vers {table}.',
    commentGeneric: '{name} (deviné d’après le nom).',
    designShop:
      'Modèle de démonstration : une boutique simple. Le vrai modèle suit votre demande. À décider : faut-il garder le prix payé sur chaque ligne ?',
    designNote:
      'Changements de démonstration, déduits du nom de la table. Les vrais suivent votre demande et la structure du schéma.',
    designNext: 'Suite de démonstration. La suppression arrive décochée : elle efface des données.',
    designTable: 'Une table par sujet, avec sa clé numérotée.',
    designLink: 'Reliée par une clé étrangère, indexée pour les jointures.',
    designDate: 'Savoir quand la ligne a été créée.',
    designAuthor: 'Savoir qui a écrit la note.',
    designDrop: 'Exemple de suppression, à confirmer.',
    designCustomers: 'Clients de la boutique',
    designProducts: 'Produits vendus',
    designOrders: 'Commandes des clients',
    designLines: 'Produits d’une commande',
    designNotes: 'Notes sur {table}',
    commentsNote:
      'Commentaires de démonstration, déduits des noms et des clés. Les vrais sont rédigés par le modèle choisi.',
    proposalNote:
      'Propositions de démonstration : noms C# en PascalCase. Les vraies propositions sont faites par le modèle choisi.',
    proposalReason: 'Convention C# (PascalCase)',
    proposalSet: 'Ensemble au pluriel, en PascalCase',
    proposalConcurrency: 'Colonne de version : contrôle de concurrence optimiste',
    pickNote:
      'Choix de démonstration : les tables dont le nom rappelle la demande. Le vrai choix est fait par le modèle choisi.',
    review:
      'Réponse de démonstration : la vraie relecture est rédigée par le modèle choisi d’après le résumé du modèle ({count} entités).\n\n- **Suggestion** : vérifiez les noms des navigations en double (`Customer1`…) et renommez-les dans le concepteur de Visual Studio.\n- **Avertissement** : une vue sans clé primaire reçoit une clé déduite de ses colonnes non NULL.',
    changes:
      'Réponse de démonstration : {count} changements en attente. La vraie explication est rédigée par le modèle choisi.\n\n- Les propriétés retirées cassent le code qui les utilise : recompilez après l’enregistrement.\n- Une propriété retirée et une autre ajoutée sur la même entité peuvent être une colonne renommée.\n- Relancez les modèles T4 pour régénérer les classes.',
    sqlNote: 'Requête de démonstration : la vraie est écrite par le modèle choisi.',
    error:
      'Réponse de démonstration : la base a refusé l’instruction (`{error}`). La vraie explication est rédigée par le modèle choisi d’après l’erreur et le schéma.\n\nVoici l’instruction, à corriger :\n\n```sql\n{sql}\n```\n\n- Vérifiez les noms des tables et des colonnes dans l’arborescence.\n- Relancez l’instruction seule ({run}) pour reproduire l’erreur.',
    query:
      'Réponse de démonstration pour {database} : la vraie explication est rédigée par le modèle choisi.\n\n- `FROM` : les tables lues, et leurs jointures.\n- `WHERE` : les lignes gardées.\n- `ORDER BY` : l’ordre des résultats.',
    finding:
      'Réponse de démonstration : la vraie explication est rédigée par le modèle choisi, d’après le constat, la version de {database} et la structure des tables concernées.\n\n- **Ce que cela veut dire** : le contrôle « {check} » signale un risque à traiter.\n- **Comment corriger** : partir du script proposé, le relire, vérifier les verrous et la fenêtre de maintenance.\n- **Vérifier** : relancer le bilan, le constat doit disparaître.{script}',
    summary:
      'Réponse de démonstration : le vrai plan d’action est rédigé par le modèle choisi, d’après les {count} constats du bilan.\n\n1. **Traiter d’abord les constats critiques** (risque d’arrêt ou de perte de données).\n2. **Puis la sécurité**, ensuite les performances.\n3. **Regrouper** les constats d’une même cause (index, options des bases).\n\nCe qui peut attendre : les constats d’information.',
    plan: 'Réponse de démonstration : le plan commence par `{line}`. La vraie lecture du plan est rédigée par le modèle choisi.\n\n- Les opérations les plus coûteuses viennent en premier.\n- Un parcours complet d’une grande table mérite un index.',
    optimize:
      'Réponse de démonstration : les vraies pistes sont rédigées par le modèle choisi, plan à l’appui.\n\n- Ne lire que les colonnes utiles plutôt que `*`.\n- Indexer les colonnes des filtres et des jointures.\n\n```sql\n{sql}\n```\n\n```sql\n{index}\n```',
  },
};
