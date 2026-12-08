# Cadrage des ressources locales XHYBRIS Nova

## Sources consultées

- Transformers.js : https://huggingface.co/docs/transformers.js/index
  - Exécute des modèles ONNX dans le navigateur via ONNX Runtime.
  - Les tâches text-to-text, résumé et question-réponse sont prises en charge.
  - Le mode WASM CPU est le défaut ; WebGPU reste expérimental.
  - La documentation recommande les modèles quantifiés dans les environnements contraints.

- Google FLAN-T5-small : https://huggingface.co/google/flan-t5-small
  - Modèle text-to-text de 77M paramètres.
  - Licence Apache 2.0.
  - La fiche indique la prise en charge du français parmi de nombreuses langues.

- Version ONNX web-ready : https://huggingface.co/Xenova/flan-t5-small
  - Poids ONNX destinés à Transformers.js.
  - Exemple d’utilisation avec la pipeline `text2text-generation`.

- Wikimedia Data Dumps : https://meta.wikimedia.org/wiki/Data_dumps
  - Les dumps Wikimedia sont téléchargeables et réutilisables.
  - Ils sont conçus comme des données brutes et nécessitent une préparation avant un usage mobile.

## Décision de conception

L’application reste légère. Les ressources lourdes sont optionnelles et gérées par un registre local : Synthétiseur, Librairie et données utilisateur. Le plafond logique est de 500 MiB pour le Synthétiseur, 300 MiB pour la Librairie et 200 MiB pour les données utilisateur, avec un plafond total de 1 GiB. Le gestionnaire doit vérifier l’espace temporaire nécessaire avant tout téléchargement et ne doit pas stocker les gros contenus dans `localStorage`.

## Moteur de recherche local étudié

- Orama : https://docs.orama.com/docs/orama-js
  - Moteur TypeScript open source, sans dépendance, utilisable dans le navigateur.
  - Prend en charge la recherche plein texte, vectorielle et hybride.
  - Candidat intéressant pour un index local JavaScript, mais sa persistance dans IndexedDB et la taille réelle de l’index doivent être mesurées sur Android.

- MiniSearch : https://lucaong.github.io/minisearch/
  - Moteur plein texte JavaScript en mémoire, sans dépendance externe.
  - Prend en charge le classement, les champs pondérés, les préfixes, la recherche floue et les suggestions.
  - Très adapté à un petit ou moyen index chargé à la demande, mais l’index complet en mémoire est moins adapté à une Librairie proche de 300 Mo.

- SQLite FTS5 : https://www.sqlite.org/fts5.html
  - Fournit un index plein texte persistant avec classement BM25, pondération des colonnes, préfixes et recherche incrémentale.
  - Très bon choix pour un gros catalogue mobile, mais il nécessite une couche SQLite native ou WASM, donc une intégration plus lourde qu’un moteur TypeScript pur.

- Lunr : https://lunrjs.com/
  - Moteur navigateur sans serveur et sans dépendances externes.
  - Simple et extensible, mais moins intéressant qu’Orama ou MiniSearch pour la stratégie hybride locale et la recherche vectorielle future.

## Proposition de packs encyclopédiques

Pour XHYBRIS Nova, les fichiers ZIM ne doivent pas être intégrés directement dans MiniSearch. Ils sont adaptés à la lecture hors ligne avec Kiwix, tandis que le CognitiveEngine a besoin d’enregistrements textuels indexables. La chaîne recommandée est donc : source libre, préparation hors ligne, découpage en fiches courtes, index MiniSearch, puis pack téléchargé par XHYBRIS.

Le premier pack candidat est une encyclopédie générale francophone dérivée de Wikipédia en variante `mini`, qui ne conserve que l’introduction et l’infobox. Kiwix indique que cette variante économise environ 95 % d’espace par rapport à la version complète ; sa taille réelle doit toutefois être mesurée dans le catalogue au moment de figer la version. Les textes Wikimedia sont principalement réutilisables sous CC BY-SA 4.0 et GFDL, avec attribution et partage à l’identique à respecter : https://get.kiwix.org/en/faq-items/what-do-mini-nopic-and-maxi-mean-in-the-wikipedia-zim-files/ et https://dumps.wikimedia.org/legal.html.

Le deuxième pack candidat est Vikidia français. Il complète Wikipédia par des explications plus simples, adaptées à une lecture rapide et pédagogique. Le contenu de Vikidia est annoncé sous CC BY-SA 3.0 sauf mention contraire : https://fr.vikidia.org/wiki/Vikidia:Accueil. Une version sans images ou un export textuel préparé serait préférable pour rester dans le plafond mobile.

Le troisième pack recommandé n’est pas une autre copie généraliste, mais un pack spécialisé. Le choix prioritaire est un pack sciences, technologie et vie pratique préparé à partir de sources libres et attribuées. Cette séparation améliore la pertinence de MiniSearch et évite de charger trois corpus redondants. Un pack Wikivoyage ou médical pourrait être ajouté plus tard, après vérification séparée des licences et de la sécurité éditoriale.

La cible de 300 Mo doit être appliquée au contenu préparé et à son index, pas seulement au fichier téléchargé. Une marge doit rester disponible pour les fichiers temporaires, l’index MiniSearch et les mises à jour. Aucun pack définitif ne doit être choisi sans mesurer : taille compressée, taille décompressée, taille de l’index, nombre de fiches et temps d’indexation sur Android.
